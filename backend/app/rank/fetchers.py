# -*- coding: utf-8 -*-
"""榜单抓取适配器。

只做「取页面 / 接口 → 解析成条目」，不碰数据库。所有对外抛出的错误都是
可读中文，前端直接展示。

两家平台的差异：

- 番茄：服务端渲染的 HTML，书名/作者/简介被私用区字体混淆，用静态码点表
  还原；只取首屏（10~30 条）。
- 七猫：公开 JSON 接口，按 ``page`` 翻页；``date_type=1`` 的日榜带固定日期，
  会把快照写旧，所以请求时清空 ``date`` 用实时榜。
"""

from __future__ import annotations

import asyncio
import html as html_lib
import json
import re
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.rank.fanqie_font import count_pua_chars, decode_fanqie_text
from app.rank.sources import RankSource

REQUEST_TIMEOUT = 30.0
BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
)


class RankFetchError(Exception):
    """抓取失败，消息面向用户。"""


@dataclass
class RankItem:
    rank_no: int
    book_title: str
    book_url: str
    book_id: str | None = None
    author_name: str | None = None
    cover_url: str | None = None
    category_name: str | None = None
    status_text: str | None = None
    intro: str | None = None
    metric_name: str | None = None
    metric_text: str | None = None
    metric_value: int = 0
    rank_change: int = 0
    last_chapter_title: str | None = None
    last_update_text: str | None = None


@dataclass
class FetchedRank:
    items: list[RankItem] = field(default_factory=list)
    page_title: str | None = None
    cutoff_text: str | None = None


# ---------------------------------------------------------------------------
# 通用小工具
# ---------------------------------------------------------------------------

_TAG_RE = re.compile(r"<[^>]+>")
_COMMENT_RE = re.compile(r"<!--.*?-->")
_SPACE_RE = re.compile(r"\s+")


def _clean_text(raw: str | None) -> str:
    """去标签、去注释、压缩空白。"""
    if not raw:
        return ""
    text = _COMMENT_RE.sub("", raw)
    text = _TAG_RE.sub("", text)
    text = html_lib.unescape(text)
    return _SPACE_RE.sub(" ", text).strip()


def parse_chinese_number(raw: str | None) -> int:
    """把「170.6万」「1.2亿」这类文本转成整数。"""
    text = _clean_text(raw)
    match = re.search(r"([\d.]+)\s*([万亿]?)", text)
    if not match:
        return 0
    try:
        value = float(match.group(1))
    except ValueError:
        return 0
    factor = {"亿": 100_000_000, "万": 10_000}.get(match.group(2), 1)
    return int(round(value * factor))


def _absolute(base: str, path: str | None) -> str:
    raw = (path or "").strip()
    if not raw:
        return ""
    raw = html_lib.unescape(raw)
    if raw.startswith("http://") or raw.startswith("https://"):
        return raw
    if raw.startswith("//"):
        return f"https:{raw}"
    if raw.startswith("/"):
        return f"{base}{raw}"
    return f"{base}/{raw}"


# ---------------------------------------------------------------------------
# 番茄：HTML
# ---------------------------------------------------------------------------

_FANQIE_TITLE_RE = re.compile(
    r'class="title"><a href="(/page/\d+)"[^>]*>(.*?)</a>', re.S
)
_FANQIE_AUTHOR_RE = re.compile(
    r'<div class="author"><a[^>]*>\s*<span[^>]*>(.*?)</span>', re.S
)
_FANQIE_DESC_RE = re.compile(r'class="desc[^"]*">(.*?)</div>', re.S)
_FANQIE_STATUS_RE = re.compile(r'class="book-item-footer-status">(.*?)</span>', re.S)
_FANQIE_COUNT_RE = re.compile(r'class="book-item-count">(.*?)</span>', re.S)
_FANQIE_CHAPTER_RE = re.compile(
    r'<a class="chapter" href="([^"]*)">(.*?)</a>', re.S
)
_FANQIE_TIME_RE = re.compile(r'class="book-item-footer-time">(.*?)</span>', re.S)
_FANQIE_RANK_RE = re.compile(r'class="book-item-index"><h1>(.*?)</h1>', re.S)
_FANQIE_CHANGE_RE = re.compile(
    r'class="book-item-index"><h1>.*?</h1>\s*<p([^>]*)>(.*?)</p>', re.S
)
_FANQIE_COVER_RE = re.compile(
    r'class="book-cover-img[^"]*"\s+src="([^"]+)"', re.S
)
_FANQIE_HEADER_TITLE_RE = re.compile(
    r'<header class="muye-rank-wrap-header">.*?<h1>(.*?)</h1>', re.S
)
_FANQIE_CUTOFF_RE = re.compile(
    r'<header class="muye-rank-wrap-header">.*?<p>(.*?)</p>', re.S
)


def _parse_rank_change(attrs: str, text: str) -> int:
    """番茄的排名变化：``<p class="up">3</p>`` / ``<p class="down">2</p>`` / ``<p>-</p>``。"""
    value = parse_chinese_number(text)
    lowered = attrs.lower()
    if "up" in lowered or "↑" in text:
        return value
    if "down" in lowered or "↓" in text:
        return -value
    return 0


def parse_fanqie_html(html: str, source: RankSource) -> FetchedRank:
    """解析番茄榜单页，返回解码后的条目。"""
    parts = html.split('class="rank-book-item"')[1:]
    items: list[RankItem] = []

    for index, block in enumerate(parts):
        title_match = _FANQIE_TITLE_RE.search(block)
        if not title_match:
            continue
        book_path, raw_title = title_match.group(1), title_match.group(2)
        book_title = _clean_text(decode_fanqie_text(raw_title))
        book_url = _absolute("https://fanqienovel.com", book_path)
        if not book_title or not book_url:
            continue

        rank_match = _FANQIE_RANK_RE.search(block)
        rank_no = parse_chinese_number(rank_match.group(1)) if rank_match else 0
        if rank_no <= 0:
            rank_no = index + 1

        change_match = _FANQIE_CHANGE_RE.search(block)
        rank_change = (
            _parse_rank_change(change_match.group(1), change_match.group(2))
            if change_match
            else 0
        )

        author_match = _FANQIE_AUTHOR_RE.search(block)
        author_name = (
            _clean_text(decode_fanqie_text(author_match.group(1)))
            if author_match
            else ""
        )

        desc_match = _FANQIE_DESC_RE.search(block)
        intro = _clean_text(decode_fanqie_text(desc_match.group(1))) if desc_match else ""

        status_match = _FANQIE_STATUS_RE.search(block)
        status_text = _clean_text(status_match.group(1)) if status_match else ""

        count_match = _FANQIE_COUNT_RE.search(block)
        reading_text = _clean_text(count_match.group(1)) if count_match else ""
        reading_text = reading_text.removeprefix("在读：").strip()

        chapter_match = _FANQIE_CHAPTER_RE.search(block)
        last_chapter_title = ""
        if chapter_match:
            last_chapter_title = _clean_text(chapter_match.group(2)).removeprefix(
                "最近更新："
            )

        time_match = _FANQIE_TIME_RE.search(block)
        last_update_text = _clean_text(time_match.group(1)) if time_match else ""

        # 榜单页里的 <img> 是骨架占位图（``/novel-static/`` 路径，每本书都是同一张），
        # 真封面在 ``/novel-pic/`` 下，且要按书号现取，见 ``_fill_fanqie_covers``。
        cover_match = _FANQIE_COVER_RE.search(block)
        cover_url = ""
        if cover_match:
            candidate = _absolute("https://fanqienovel.com", cover_match.group(1))
            if "/novel-pic/" in candidate:
                cover_url = candidate

        metric_value = parse_chinese_number(reading_text)
        items.append(
            RankItem(
                rank_no=rank_no,
                book_id=book_path.rsplit("/", 1)[-1] or None,
                book_title=book_title,
                book_url=book_url,
                author_name=author_name or None,
                cover_url=cover_url or None,
                category_name=source.category,
                status_text=status_text or None,
                intro=intro or None,
                metric_name="在读",
                metric_text=reading_text or None,
                metric_value=metric_value,
                rank_change=rank_change,
                last_chapter_title=last_chapter_title or None,
                last_update_text=last_update_text or None,
            )
        )

    if not items:
        raise RankFetchError("没有解析到榜单条目，页面结构可能已变更")

    # 字体表失效熔断：书名单里过半还残留私用区字符，说明番茄换了字体版本。
    # 此时入库只会把乱码写进快照，宁可报错保留上一份好数据。
    garbled = sum(1 for item in items if count_pua_chars(item.book_title) >= 2)
    if len(items) >= 3 and garbled / len(items) > 0.5:
        raise RankFetchError("番茄字体解码失败（疑似更换字体），本次不入库")

    header_title = _FANQIE_HEADER_TITLE_RE.search(html)
    cutoff = _FANQIE_CUTOFF_RE.search(html)
    return FetchedRank(
        items=items,
        page_title=_clean_text(decode_fanqie_text(header_title.group(1)))
        if header_title
        else None,
        cutoff_text=_clean_text(cutoff.group(1)) if cutoff else None,
    )


FANQIE_BOOK_INFO_URL = "https://fanqienovel.com/api/book/info"

#: 番茄榜单页里 ``<img>`` 的骨架占位图路径。早期版本把它当封面存过库，
#: 所以读的时候要当作「没封面」，让按需补封面能覆盖掉。
PLACEHOLDER_COVER_MARK = "/novel-static/"


def is_placeholder_cover(url: str | None) -> bool:
    return bool(url) and PLACEHOLDER_COVER_MARK in (url or "")


@dataclass
class CoverResult:
    """单本书的封面查询结果。``status`` 为 ``ok`` / ``missing`` / ``blocked``。"""

    url: str = ""
    status: str = "ok"


async def fetch_fanqie_cover(client: httpx.AsyncClient, book_id: str) -> CoverResult:
    """按书号取番茄封面直链。

    番茄榜单页是客户端渲染的，服务端 HTML 里只有骨架占位图（所有书同一张），
    真封面只能走 ``/api/book/info``。**这个接口比榜单页敏感得多**：实测连着
    打三十来次就会被 WAF 挡成 HTTP 444 好几分钟，所以它只在用户真正翻某个
    榜单时按需补，且由调用方限速。
    """
    try:
        response = await client.get(
            FANQIE_BOOK_INFO_URL,
            params={"bookId": book_id},
            headers={
                "User-Agent": BROWSER_UA,
                "Accept": "application/json, text/plain, */*",
                "Referer": f"https://fanqienovel.com/page/{book_id}",
            },
            timeout=12.0,
        )
    except httpx.HTTPError:
        return CoverResult(status="missing")
    if response.status_code in (403, 444, 429):
        return CoverResult(status="blocked")
    if response.status_code != 200:
        return CoverResult(status="missing")
    try:
        payload = response.json()
    except (json.JSONDecodeError, ValueError):
        return CoverResult(status="missing")
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return CoverResult(status="missing")
    # thumbUri 是带签名的直链（约一天过期），每次请求都会换成新的。
    thumb = str(data.get("thumbUri") or data.get("thumbUrl") or "").strip()
    if thumb.startswith("http://"):
        thumb = "https:" + thumb[len("http://") :]
    if not thumb:
        return CoverResult(status="missing")
    return CoverResult(url=thumb)


async def fetch_fanqie(client: httpx.AsyncClient, source: RankSource) -> FetchedRank:
    try:
        response = await client.get(
            source.url,
            headers={
                "User-Agent": BROWSER_UA,
                "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Referer": "https://fanqienovel.com/",
            },
        )
    except httpx.HTTPError as exc:
        raise RankFetchError(f"请求番茄失败：{exc.__class__.__name__}") from exc
    if response.status_code != 200:
        raise RankFetchError(f"番茄返回 HTTP {response.status_code}")
    return parse_fanqie_html(response.text, source)


# ---------------------------------------------------------------------------
# 七猫：JSON
# ---------------------------------------------------------------------------

_QIMAO_UNIT = {"亿": 100_000_000, "万": 10_000}


def _qimao_metric(row: dict[str, Any]) -> tuple[str | None, int]:
    raw_number = str(row.get("number") or "").strip()
    unit = str(row.get("unit") or "").strip()
    try:
        value = float(raw_number)
    except ValueError:
        return (f"{raw_number}{unit}".strip() or None, 0)
    factor = _QIMAO_UNIT.get(unit, 1)
    return (f"{raw_number}{unit}", int(round(value * factor)))


def parse_qimao_json(payload: Any, source: RankSource) -> list[RankItem]:
    rows = []
    if isinstance(payload, dict):
        data = payload.get("data")
        if isinstance(data, dict) and isinstance(data.get("table_data"), list):
            rows = data["table_data"]

    items: list[RankItem] = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            continue
        book_id = str(row.get("book_id") or "").strip() or None
        book_title = _clean_text(str(row.get("title") or ""))
        if not book_title:
            continue
        book_url = str(row.get("book_url") or "").strip() or (
            f"https://www.qimao.com/shuku/{book_id}/" if book_id else ""
        )
        if not book_url:
            continue

        metric_text, metric_value = _qimao_metric(row)

        try:
            direction = int(str(row.get("index_change") or "0"))
        except ValueError:
            direction = 0
        try:
            magnitude = int(str(row.get("surge_rank") or "0"))
        except ValueError:
            magnitude = 0
        rank_change = direction * magnitude if direction in (1, -1) and magnitude > 0 else 0

        category = _clean_text(str(row.get("category1_name") or ""))
        sub_category = _clean_text(str(row.get("category2_name") or ""))
        category_name = "/".join(part for part in (category, sub_category) if part)

        items.append(
            RankItem(
                rank_no=index + 1,
                book_id=book_id,
                book_title=book_title,
                book_url=book_url,
                author_name=_clean_text(str(row.get("author") or "")) or None,
                cover_url=str(row.get("image_link") or "").strip() or None,
                category_name=category_name or None,
                status_text="已完结" if str(row.get("is_over") or "").strip() == "1" else "连载中",
                intro=_clean_text(str(row.get("intro") or "")) or None,
                metric_name="热度",
                metric_text=metric_text,
                metric_value=metric_value,
                rank_change=rank_change,
                last_chapter_title=_clean_text(str(row.get("latest_chapter_title") or ""))
                or None,
                last_update_text=_clean_text(str(row.get("update_time") or "")) or None,
            )
        )
    return items


async def fetch_qimao(client: httpx.AsyncClient, source: RankSource) -> FetchedRank:
    merged: list[RankItem] = []
    seen: set[str] = set()
    pages = max(1, min(source.max_pages, 5))

    for page in range(1, pages + 1):
        url = source.url.replace("page=1", f"page={page}")
        try:
            response = await client.get(
                url,
                headers={
                    "User-Agent": BROWSER_UA,
                    "Accept": "application/json, text/plain, */*",
                    "Referer": "https://www.qimao.com/",
                },
            )
        except httpx.HTTPError as exc:
            if page == 1:
                raise RankFetchError(f"请求七猫失败：{exc.__class__.__name__}") from exc
            break
        if response.status_code != 200:
            if page == 1:
                raise RankFetchError(f"七猫返回 HTTP {response.status_code}")
            break
        try:
            payload = response.json()
        except (json.JSONDecodeError, ValueError) as exc:
            if page == 1:
                raise RankFetchError("七猫接口返回的不是合法 JSON") from exc
            break

        page_items = parse_qimao_json(payload, source)
        if not page_items:
            break
        for item in page_items:
            dedup_key = item.book_id or item.book_url
            if dedup_key in seen:
                continue
            seen.add(dedup_key)
            item.rank_no = len(merged) + 1
            merged.append(item)
        if page < pages:
            await asyncio.sleep(0.4)

    if not merged:
        raise RankFetchError("七猫接口没有返回榜单条目，接口可能已变更")
    return FetchedRank(items=merged)


# ---------------------------------------------------------------------------
# 起点：HTML（移动站服务端渲染，无字体混淆）
# ---------------------------------------------------------------------------

# 起点用的是 CSS Modules，类名带构建哈希（``_title_1i1u2_355``），
# 因此一律只锚定 ``_xxx_`` 前缀，后面用 ``[^"]*`` 吃掉，改版时不容易一起失效。
_QIDIAN_ITEM_SPLIT = 'class="y-list__item"'
_QIDIAN_LINK_RE = re.compile(r'href="(//m\.qidian\.com/book/(\d+)/)"')
_QIDIAN_COVER_RE = re.compile(r'data-src="([^"]+)"')
_QIDIAN_RANK_RE = re.compile(r'class="_ranking_[^"]*"[^>]*>(\d+)<')
_QIDIAN_TITLE_RE = re.compile(r'class="_title_[^"]*"[^>]*>([^<]+)</h2>')
_QIDIAN_METRIC_RE = re.compile(r'class="_bookTitleR_[^"]*">([^<]+)<')
_QIDIAN_SUBTITLE_RE = re.compile(r'class="_subTitle_[^"]*">(.*?)</p>', re.S)
_QIDIAN_DESC_RE = re.compile(r'class="_bookDesc_[^"]*">(.*?)</p>', re.S)
_QIDIAN_METRIC_SPLIT_RE = re.compile(r"^([\d.]+)\s*([万亿]?)(.*)$")


def _qidian_metric(raw: str | None) -> tuple[str | None, str | None, int]:
    """``2.29万月票`` → (``月票``, ``2.29万月票``, 22900)。"""
    text = _clean_text(raw)
    if not text:
        return (None, None, 0)
    match = _QIDIAN_METRIC_SPLIT_RE.match(text)
    name = (match.group(3).strip() if match else "") or None
    return (name, text, parse_chinese_number(text))


def parse_qidian_html(html: str, source: RankSource) -> FetchedRank:
    """解析起点移动站榜单页。书名/作者是明文，不需要字体还原。"""
    blocks = html.split(_QIDIAN_ITEM_SPLIT)[1:]
    items: list[RankItem] = []

    for index, block in enumerate(blocks):
        link_match = _QIDIAN_LINK_RE.search(block)
        title_match = _QIDIAN_TITLE_RE.search(block)
        if not link_match or not title_match:
            continue
        book_title = _clean_text(title_match.group(1))
        if not book_title:
            continue
        book_url = _absolute("https://m.qidian.com", link_match.group(1))
        if not book_url:
            continue

        rank_match = _QIDIAN_RANK_RE.search(block)
        rank_no = parse_chinese_number(rank_match.group(1)) if rank_match else 0
        if rank_no <= 0:
            rank_no = index + 1

        author_name = category_name = word_count_text = ""
        subtitle_match = _QIDIAN_SUBTITLE_RE.search(block)
        if subtitle_match:
            parts = [
                part.strip()
                for part in _clean_text(subtitle_match.group(1)).split("·")
                if part.strip()
            ]
            if parts:
                author_name = parts[0]
            if len(parts) > 1:
                category_name = parts[1]
            if len(parts) > 2:
                word_count_text = parts[2]

        metric_match = _QIDIAN_METRIC_RE.search(block)
        metric_name: str | None = None
        metric_text: str | None = None
        metric_value = 0
        if metric_match:
            metric_name, metric_text, metric_value = _qidian_metric(metric_match.group(1))
        elif word_count_text:
            # 新书榜不显示票数，用字数兜底，至少还能比体量。
            metric_name = "字数"
            metric_text = word_count_text
            metric_value = parse_chinese_number(word_count_text)

        cover_match = _QIDIAN_COVER_RE.search(block)
        desc_match = _QIDIAN_DESC_RE.search(block)

        items.append(
            RankItem(
                rank_no=rank_no,
                book_id=link_match.group(2),
                book_title=book_title,
                book_url=book_url,
                author_name=author_name or None,
                cover_url=_absolute("https://m.qidian.com", cover_match.group(1))
                if cover_match
                else None,
                category_name=category_name or source.category,
                intro=_clean_text(desc_match.group(1)) or None,
                metric_name=metric_name,
                metric_text=metric_text,
                metric_value=metric_value,
            )
        )

    if not items:
        raise RankFetchError("没有解析到起点榜单条目，页面结构可能已变更")
    return FetchedRank(items=items, page_title=source.title)


async def fetch_qidian(client: httpx.AsyncClient, source: RankSource) -> FetchedRank:
    # 注意：**不能带 Referer**。实测带上 ``Referer: https://m.qidian.com/rank/``
    # 会被 WAF 判成爬虫，返回 793 字节的 captcha 跳转脚本站（HTTP 200，但正文里没有
    # ``y-list__item``）；不带 Referer 时稳定返回 53KB 的完整榜单页。
    try:
        response = await client.get(
            source.url,
            headers={
                "User-Agent": BROWSER_UA,
                "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            },
        )
    except httpx.HTTPError as exc:
        raise RankFetchError(f"请求起点失败：{exc.__class__.__name__}") from exc
    if response.status_code == 202:
        raise RankFetchError("起点返回反爬拦截页（HTTP 202），换个时间再试")
    if response.status_code != 200:
        raise RankFetchError(f"起点返回 HTTP {response.status_code}")
    return parse_qidian_html(response.text, source)


# ---------------------------------------------------------------------------
# 统一入口
# ---------------------------------------------------------------------------


async def fetch_rank(source: RankSource) -> FetchedRank:
    """按站点分派适配器。"""
    if not source.enabled:
        raise RankFetchError(source.note or "该榜单源暂未开放")

    async with httpx.AsyncClient(
        timeout=REQUEST_TIMEOUT, follow_redirects=True
    ) as client:
        if source.site == "fanqie":
            return await fetch_fanqie(client, source)
        if source.site == "qimao":
            return await fetch_qimao(client, source)
        if source.site == "qidian":
            return await fetch_qidian(client, source)

    raise RankFetchError(f"站点 {source.site} 的抓取适配器尚未接入")
