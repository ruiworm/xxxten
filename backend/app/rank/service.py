# -*- coding: utf-8 -*-
"""榜单业务逻辑：抓取入库、查询、分析、导出。

约定：

- 一个源同一时刻只允许一次抓取（进程内 ``asyncio.Lock``）；
- 默认 5 分钟内不重复抓取，``force=True`` 可跳过；
- 每次抓取无论成败都写一条快照，失败快照不参与排名对比；
- 每个源只保留最近 20 条快照，更早的连同条目一起删掉。
"""

from __future__ import annotations

import asyncio
import csv
import io
import time
from collections import Counter, defaultdict
from datetime import UTC, datetime
from typing import Any

import httpx
from loguru import logger
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col

from app.rank.fetchers import (
    RankFetchError,
    fetch_fanqie_cover,
    fetch_rank,
    is_placeholder_cover,
)
from app.rank.models import RankEntry, RankSnapshot
from app.rank.sources import SITES, RankSource, get_source, sources_for_site

REFRESH_MIN_INTERVAL = 300
KEEP_SNAPSHOTS = 20

#: 封面是一次性补齐的，补完就落库；这两项只影响「第一次打开某个榜单」的等待时间。
COVER_FETCH_SPACING = 0.35
COVER_BATCH_LIMIT = 20
#: 被 WAF 挡（HTTP 403/444/429）后暂停多久再试，避免继续硬撞。
COVER_BLOCK_COOLDOWN = 600

_cover_pause_until = 0.0

_refresh_locks: dict[str, asyncio.Lock] = {}


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _ensure_utc(value: datetime) -> datetime:
    """SQLite 读回来的 datetime 不带时区，统一按 UTC 处理。"""
    return value if value.tzinfo else value.replace(tzinfo=UTC)


async def _latest_snapshot(
    session: AsyncSession, source_key: str, *, ok_only: bool = True
) -> RankSnapshot | None:
    statement = select(RankSnapshot).where(col(RankSnapshot.source_key) == source_key)
    if ok_only:
        statement = statement.where(col(RankSnapshot.status) == "ok")
    statement = statement.order_by(col(RankSnapshot.captured_at).desc()).limit(1)
    return (await session.execute(statement)).scalar_one_or_none()


async def _previous_ok_snapshot(
    session: AsyncSession, source_key: str, current_id: str
) -> RankSnapshot | None:
    statement = (
        select(RankSnapshot)
        .where(col(RankSnapshot.source_key) == source_key)
        .where(col(RankSnapshot.status) == "ok")
        .where(col(RankSnapshot.id) != current_id)
        .order_by(col(RankSnapshot.captured_at).desc())
        .limit(1)
    )
    return (await session.execute(statement)).scalar_one_or_none()


async def _entries_of(session: AsyncSession, snapshot_id: str) -> list[RankEntry]:
    statement = (
        select(RankEntry)
        .where(col(RankEntry.snapshot_id) == snapshot_id)
        .order_by(col(RankEntry.rank_no).asc())
    )
    return list((await session.execute(statement)).scalars().all())


async def _prune_snapshots(session: AsyncSession, source_key: str) -> None:
    statement = (
        select(col(RankSnapshot.id))
        .where(col(RankSnapshot.source_key) == source_key)
        .order_by(col(RankSnapshot.captured_at).desc())
        .offset(KEEP_SNAPSHOTS)
    )
    stale_ids = list((await session.execute(statement)).scalars().all())
    if not stale_ids:
        return
    await session.execute(
        delete(RankEntry).where(col(RankEntry.snapshot_id).in_(stale_ids))
    )
    await session.execute(
        delete(RankSnapshot).where(col(RankSnapshot.id).in_(stale_ids))
    )
    await session.commit()


async def refresh_source(
    session: AsyncSession, source: RankSource, *, force: bool = False
) -> tuple[RankSnapshot, bool]:
    """抓取一个榜单源。返回 ``(快照, 是否命中缓存)``。"""
    lock = _refresh_locks.setdefault(source.key, asyncio.Lock())
    async with lock:
        latest = await _latest_snapshot(session, source.key)
        if latest and not force:
            age = (_utc_now() - _ensure_utc(latest.captured_at)).total_seconds()
            if age < REFRESH_MIN_INTERVAL:
                return latest, True

        started = time.perf_counter()
        try:
            fetched = await fetch_rank(source)
        except RankFetchError as exc:
            duration_ms = int((time.perf_counter() - started) * 1000)
            failed = RankSnapshot(
                source_key=source.key,
                site=source.site,
                title=source.title,
                category=source.category,
                rank_type=source.rank_type,
                gender=source.gender,
                status="failed",
                error=str(exc)[:500],
                item_count=0,
                duration_ms=duration_ms,
            )
            session.add(failed)
            await session.commit()
            await _prune_snapshots(session, source.key)
            logger.warning("榜单抓取失败 {}: {}", source.key, exc)
            raise

        duration_ms = int((time.perf_counter() - started) * 1000)
        page_title = fetched.page_title if (fetched.page_title or "").strip("· ") else None
        snapshot = RankSnapshot(
            source_key=source.key,
            site=source.site,
            title=source.title,
            category=source.category,
            rank_type=source.rank_type,
            gender=source.gender,
            page_title=page_title,
            cutoff_text=fetched.cutoff_text,
            status="ok",
            item_count=len(fetched.items),
            duration_ms=duration_ms,
        )
        session.add(snapshot)
        await session.flush()

        session.add_all(
            [
                RankEntry(
                    snapshot_id=snapshot.id,
                    rank_no=item.rank_no,
                    book_id=item.book_id,
                    book_title=item.book_title,
                    book_url=item.book_url,
                    author_name=item.author_name,
                    cover_url=item.cover_url,
                    category_name=item.category_name,
                    status_text=item.status_text,
                    intro=item.intro,
                    metric_name=item.metric_name,
                    metric_text=item.metric_text,
                    metric_value=item.metric_value,
                    rank_change=item.rank_change,
                    last_chapter_title=item.last_chapter_title,
                    last_update_text=item.last_update_text,
                )
                for item in fetched.items
            ]
        )
        await session.commit()
        await _prune_snapshots(session, source.key)
        logger.info(
            "榜单抓取成功 {}：{} 条，{} ms", source.key, len(fetched.items), duration_ms
        )
        return snapshot, False


def _entry_key(entry: RankEntry) -> str:
    return entry.book_id or entry.book_title


async def _resolve_base_snapshot(
    session: AsyncSession,
    source_key: str,
    current: RankSnapshot,
    base_id: str | None = None,
) -> RankSnapshot | None:
    """确定对比基准：显式指定的快照，否则同源上一份成功快照。"""
    if base_id:
        base = await session.get(RankSnapshot, base_id)
        if base is None or base.source_key != source_key or base.status != "ok":
            return None
        return base
    return await _previous_ok_snapshot(session, source_key, current.id)


def _diff_ranks(
    base_entries: list[RankEntry], current_entries: list[RankEntry]
) -> tuple[dict[str, int], set[str]]:
    """逐本对比两份快照，返回 ``(key -> 名次增量[正=上升], 新上榜 key 集合)``。

    抓取时榜单页自带的变化值只有番茄偶尔给出（实库 5130 条里非零 64 条），
    起点的移动站根本没有这一项，所以列表里那一列长期是死数据。真正可靠的
    变化只能自己算：同一榜单源、当前快照 vs 基准快照。
    """
    base_by_key = {_entry_key(entry): entry for entry in base_entries}
    deltas: dict[str, int] = {}
    new_keys: set[str] = set()
    for entry in current_entries:
        key = _entry_key(entry)
        previous = base_by_key.get(key)
        if previous is None:
            new_keys.add(key)
            continue
        deltas[key] = previous.rank_no - entry.rank_no
    return deltas, new_keys


def snapshot_meta(snapshot: RankSnapshot) -> dict[str, Any]:
    return {
        "id": snapshot.id,
        "source_key": snapshot.source_key,
        "site": snapshot.site,
        "title": snapshot.title,
        "category": snapshot.category,
        "rank_type": snapshot.rank_type,
        "gender": snapshot.gender,
        "page_title": snapshot.page_title,
        "cutoff_text": snapshot.cutoff_text,
        "captured_at": _ensure_utc(snapshot.captured_at).isoformat(),
        "status": snapshot.status,
        "error": snapshot.error,
        "item_count": snapshot.item_count,
        "duration_ms": snapshot.duration_ms,
    }


def entry_payload(
    entry: RankEntry,
    *,
    rank_change: int | None = None,
    is_new: bool = False,
) -> dict[str, Any]:
    """条目序列化。

    ``rank_change`` 传了就用它（相对基准快照算出来的名次增量），不传则退回
    抓取时榜单页自带的值——只有首份快照没有基准时才走这条路。
    """
    return {
        "id": entry.id,
        "rank_no": entry.rank_no,
        "book_id": entry.book_id,
        "book_title": entry.book_title,
        "book_url": entry.book_url,
        "author_name": entry.author_name,
        "cover_url": None if is_placeholder_cover(entry.cover_url) else entry.cover_url,
        "category_name": entry.category_name,
        "status_text": entry.status_text,
        "intro": entry.intro,
        "metric_name": entry.metric_name,
        "metric_text": entry.metric_text,
        "metric_value": entry.metric_value,
        "rank_change": entry.rank_change if rank_change is None else rank_change,
        "is_new": is_new,
        "last_chapter_title": entry.last_chapter_title,
        "last_update_text": entry.last_update_text,
    }


async def describe_sources(session: AsyncSession) -> list[dict[str, Any]]:
    """所有源 + 各自最新一次抓取的状态（含失败）。"""
    statement = select(RankSnapshot).order_by(col(RankSnapshot.captured_at).desc())
    snapshots = list((await session.execute(statement)).scalars().all())
    latest: dict[str, RankSnapshot] = {}
    for snapshot in snapshots:
        latest.setdefault(snapshot.source_key, snapshot)

    result: list[dict[str, Any]] = []
    for site in SITES:
        # 直接沿用 sources.py 里的定义顺序：那里是人工排的（全站在前、按热门分类往下），
        # 比按中文码点排序更符合直觉。曾经在这里 sorted() 过，结果「仙侠」跑到
        # 「玄幻」前面、起点的「全站」沉到中间。
        site_sources = sources_for_site(site.code, include_disabled=True)
        result.append(
            {
                "code": site.code,
                "name": site.name,
                "base_url": site.base_url,
                "enabled": site.enabled,
                "note": site.note,
                "sources": [
                    {
                        "key": source.key,
                        "title": source.title,
                        "site": source.site,
                        "category": source.category,
                        "rank_type": source.rank_type,
                        "gender": source.gender,
                        "enabled": source.enabled,
                        "note": source.note,
                        "url": source.url,
                        "latest": snapshot_meta(latest[source.key])
                        if source.key in latest
                        else None,
                    }
                    for source in site_sources
                ],
            }
        )
    return result


async def get_snapshot(
    session: AsyncSession, source_key: str, snapshot_id: str | None = None
) -> tuple[RankSnapshot | None, list[RankEntry]]:
    if snapshot_id:
        snapshot = await session.get(RankSnapshot, snapshot_id)
        if snapshot and snapshot.source_key != source_key:
            snapshot = None
    else:
        snapshot = await _latest_snapshot(session, source_key)
    if not snapshot:
        return None, []
    return snapshot, await _entries_of(session, snapshot.id)


async def get_snapshot_payload(
    session: AsyncSession,
    source_key: str,
    snapshot_id: str | None = None,
    base_id: str | None = None,
) -> dict[str, Any]:
    """列表接口的完整响应：快照元信息 + 每条按基准算好的名次变化。

    有基准时 ``rank_change`` 是「基准名次 − 当前名次」，正值代表上升；基准里
    查不到的书 ``is_new`` 为真、变化退回抓取值。没有基准（首份快照）就整列退回
    抓取值，前端靠 ``base`` 为空来判断该不该显示「暂无对比」。
    """
    snapshot, entries = await get_snapshot(session, source_key, snapshot_id)
    if snapshot is None:
        return {"snapshot": None, "base": None, "entries": []}

    base = await _resolve_base_snapshot(session, source_key, snapshot, base_id)
    if base is None:
        return {
            "snapshot": snapshot_meta(snapshot),
            "base": None,
            "entries": [entry_payload(entry) for entry in entries],
        }

    deltas, new_keys = _diff_ranks(await _entries_of(session, base.id), entries)
    return {
        "snapshot": snapshot_meta(snapshot),
        "base": snapshot_meta(base),
        "entries": [
            entry_payload(
                entry,
                rank_change=deltas.get(_entry_key(entry)),
                is_new=_entry_key(entry) in new_keys,
            )
            for entry in entries
        ],
    }


async def list_snapshots(
    session: AsyncSession, source_key: str, limit: int = 20
) -> list[RankSnapshot]:
    statement = (
        select(RankSnapshot)
        .where(col(RankSnapshot.source_key) == source_key)
        .where(col(RankSnapshot.status) == "ok")
        .order_by(col(RankSnapshot.captured_at).desc())
        .limit(limit)
    )
    return list((await session.execute(statement)).scalars().all())


async def analyze(
    session: AsyncSession, source_key: str, base_id: str | None = None
) -> dict[str, Any] | None:
    """对比当前快照与上一份（或指定）快照，给出排名变化与作者/分类分布。"""
    current = await _latest_snapshot(session, source_key)
    if not current:
        return None

    base = await _resolve_base_snapshot(session, source_key, current, base_id)

    current_entries = await _entries_of(session, current.id)
    base_entries = await _entries_of(session, base.id) if base else []

    base_by_key = {_entry_key(entry): entry for entry in base_entries}
    current_keys = {_entry_key(entry) for entry in current_entries}
    deltas, new_keys = _diff_ranks(base_entries, current_entries)

    movers: list[dict[str, Any]] = [
        {
            "book_title": entry.book_title,
            "author_name": entry.author_name,
            "from_rank": previous.rank_no,
            "to_rank": entry.rank_no,
            "delta": deltas[_entry_key(entry)],
        }
        for entry in current_entries
        if (previous := base_by_key.get(_entry_key(entry))) is not None
        and deltas.get(_entry_key(entry), 0) != 0
    ]
    movers.sort(key=lambda item: item["delta"], reverse=True)

    new_entries = [
        {
            "book_title": entry.book_title,
            "author_name": entry.author_name,
            "rank_no": entry.rank_no,
            "metric_text": entry.metric_text,
            "metric_value": entry.metric_value,
        }
        for entry in current_entries
        if base and _entry_key(entry) in new_keys
    ]
    dropped = [
        {
            "book_title": entry.book_title,
            "author_name": entry.author_name,
            "rank_no": entry.rank_no,
            "metric_text": entry.metric_text,
        }
        for entry in base_entries
        if _entry_key(entry) not in current_keys
    ]

    author_rows: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"count": 0, "best_rank": 10**6, "metric_total": 0, "books": []}
    )
    for entry in current_entries:
        name = (entry.author_name or "").strip() or "（未署名）"
        row = author_rows[name]
        row["count"] += 1
        row["best_rank"] = min(row["best_rank"], entry.rank_no)
        row["metric_total"] += entry.metric_value
        row["books"].append(entry.book_title)
    authors = sorted(
        (
            {
                "author_name": name,
                "count": row["count"],
                "best_rank": row["best_rank"],
                "metric_total": row["metric_total"],
                "books": row["books"][:5],
            }
            for name, row in author_rows.items()
        ),
        key=lambda item: (-item["count"], item["best_rank"]),
    )

    category_counter: Counter[str] = Counter()
    category_metric: dict[str, int] = defaultdict(int)
    for entry in current_entries:
        name = (entry.category_name or current.category or "未分类").strip()
        category_counter[name] += 1
        category_metric[name] += entry.metric_value
    total = sum(category_counter.values()) or 1
    categories = [
        {
            "name": name,
            "count": count,
            "share": round(count / total, 4),
            "metric_total": category_metric[name],
        }
        for name, count in category_counter.most_common()
    ]

    metric_values = [entry.metric_value for entry in current_entries if entry.metric_value > 0]
    stats = {
        "count": len(current_entries),
        "new_count": len(new_entries),
        "dropped_count": len(dropped),
        "rise_count": sum(1 for item in movers if item["delta"] > 0),
        "fall_count": sum(1 for item in movers if item["delta"] < 0),
        "metric_total": sum(metric_values),
        "metric_median": sorted(metric_values)[len(metric_values) // 2] if metric_values else 0,
        "author_count": len(authors),
        "compared": base is not None,
    }

    return {
        "source_key": source_key,
        "current": snapshot_meta(current),
        "base": snapshot_meta(base) if base else None,
        "stats": stats,
        "movers": movers[:20],
        "movers_down": sorted(movers, key=lambda item: item["delta"])[:10],
        "new_entries": new_entries,
        "dropped": dropped,
        "categories": categories,
        "authors": authors[:15],
    }


async def site_overview(session: AsyncSession, site_code: str) -> dict[str, Any]:
    """站点总览：各源最新快照的横向对比 + 分类占比 + 上榜作者。"""
    site_sources = sources_for_site(site_code, include_disabled=True)
    rows: list[dict[str, Any]] = []
    category_counter: Counter[str] = Counter()
    category_metric: dict[str, int] = defaultdict(int)
    author_rows: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"books": 0, "best_rank": 10**6, "metric_total": 0, "sources": set()}
    )

    for source in site_sources:
        snapshot = await _latest_snapshot(session, source.key)
        row = {
            "key": source.key,
            "title": source.title,
            "enabled": source.enabled,
            "note": source.note,
            "snapshot": snapshot_meta(snapshot) if snapshot else None,
        }
        rows.append(row)
        if not snapshot:
            continue
        entries = await _entries_of(session, snapshot.id)
        category_name = (source.category or f"{source.gender}-{source.rank_type}").strip()
        if site_code == "fanqie":
            category_counter[category_name] += len(entries)
            category_metric[category_name] += sum(entry.metric_value for entry in entries)
        for entry in entries:
            if site_code != "fanqie":
                name = (entry.category_name or "未分类").strip()
                category_counter[name] += 1
                category_metric[name] += entry.metric_value
            author = (entry.author_name or "").strip() or "（未署名）"
            row_a = author_rows[author]
            row_a["books"] += 1
            row_a["best_rank"] = min(row_a["best_rank"], entry.rank_no)
            row_a["metric_total"] += entry.metric_value
            row_a["sources"].add(source.key)

    total = sum(category_counter.values()) or 1
    categories = [
        {
            "name": name,
            "count": count,
            "share": round(count / total, 4),
            "metric_total": category_metric[name],
        }
        for name, count in category_counter.most_common()
    ]
    authors = sorted(
        (
            {
                "author_name": name,
                "books": row["books"],
                "best_rank": row["best_rank"],
                "metric_total": row["metric_total"],
                "source_count": len(row["sources"]),
            }
            for name, row in author_rows.items()
        ),
        key=lambda item: (-item["books"], item["best_rank"]),
    )

    return {
        "site": site_code,
        "sources": rows,
        "categories": categories,
        "authors": authors[:20],
        "captured_sources": sum(1 for row in rows if row["snapshot"]),
        "total_sources": len(rows),
    }


async def export_csv(
    session: AsyncSession,
    source_key: str,
    snapshot_id: str | None = None,
    base_id: str | None = None,
) -> tuple[str, str]:
    snapshot, entries = await get_snapshot(session, source_key, snapshot_id)
    if not snapshot:
        raise RankFetchError("该榜单还没有抓取数据")

    # 导出的「排名变化」与页面列表同源：当前快照 vs 基准快照自己算。
    base = await _resolve_base_snapshot(session, source_key, snapshot, base_id)
    deltas: dict[str, int] = {}
    new_keys: set[str] = set()
    if base:
        deltas, new_keys = _diff_ranks(await _entries_of(session, base.id), entries)

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "排名",
            "书名",
            "作者",
            "分类",
            "状态",
            (entries[0].metric_name if entries else "指标") or "指标",
            "排名变化",
            "新上榜",
            "最近更新",
            "链接",
        ]
    )
    for entry in entries:
        key = _entry_key(entry)
        writer.writerow(
            [
                entry.rank_no,
                entry.book_title,
                entry.author_name or "",
                entry.category_name or "",
                entry.status_text or "",
                entry.metric_text or "",
                deltas.get(key, entry.rank_change),
                "是" if key in new_keys else "",
                entry.last_update_text or "",
                entry.book_url,
            ]
        )
    local_time = _ensure_utc(snapshot.captured_at).astimezone()
    filename = f"{snapshot.site}-{snapshot.title}-{local_time:%Y%m%d-%H%M}.csv"
    return buffer.getvalue(), filename


async def count_sources(session: AsyncSession) -> dict[str, int]:
    """给前端展示「已抓取/总源数」用的轻量统计。"""
    statement = select(col(RankSnapshot.source_key)).where(col(RankSnapshot.status) == "ok")
    keys = set((await session.execute(statement)).scalars().all())
    total = await session.scalar(select(func.count()).select_from(RankSnapshot))
    return {"captured_sources": len(keys), "snapshot_count": int(total or 0)}


def resolve_source(source_key: str) -> RankSource:
    source = get_source(source_key)
    if source is None:
        raise RankFetchError(f"未知的榜单源：{source_key}")
    return source


async def fill_covers(
    session: AsyncSession, source_key: str, snapshot_id: str | None = None
) -> tuple[dict[str, str], bool]:
    """给「当前正在看的这份快照」补封面，返回 ``(书号→封面, 是否被限流)``。

    只在用户真正打开某个榜单时调用，并且串行 + 间隔发请求：番茄的书详情接口
    比榜单页敏感得多，连着打几十次就会把整站封成 HTTP 444。补到的封面直接写进
    ``rank_entries``，所以同一份快照只会补一次。
    """
    global _cover_pause_until

    snapshot, entries = await get_snapshot(session, source_key, snapshot_id)
    if snapshot is None or snapshot.site != "fanqie":
        return {}, False
    missing = [
        entry
        for entry in entries
        if entry.book_id and (not entry.cover_url or is_placeholder_cover(entry.cover_url))
    ]
    if not missing or time.time() < _cover_pause_until:
        return {}, False

    covers: dict[str, str] = {}
    blocked = False
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        for entry in missing[:COVER_BATCH_LIMIT]:
            result = await fetch_fanqie_cover(client, str(entry.book_id))
            if result.status == "blocked":
                blocked = True
                break
            if result.url:
                entry.cover_url = result.url
                covers[str(entry.book_id)] = result.url
            await asyncio.sleep(COVER_FETCH_SPACING)

    if covers:
        session.add_all(missing)
        await session.commit()
    if blocked:
        _cover_pause_until = time.time() + COVER_BLOCK_COOLDOWN
        logger.warning("番茄封面接口触发限流，{} 秒内不再补封面", COVER_BLOCK_COOLDOWN)
    return covers, blocked
