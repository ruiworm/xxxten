# -*- coding: utf-8 -*-
"""榜单源清单。

站点、分类与榜单都是**静态配置**，不入库：平台改版时改这里，不动数据库。
快照与条目按 ``source.key`` 关联。

当前开放三家：

- 番茄小说：HTML 榜单页，书名/作者用私用区字体混淆，靠静态码点表还原。
  每个分类有阅读榜、新书榜两个源。
- 七猫小说：公开 JSON 接口，按页合并。
- 起点中文网：**PC 站（www.qidian.com）整站有 probe.js 反爬**，普通 HTTP 请求只会
  拿到 209 字节的拦截页（HTTP 202）。但**移动站 m.qidian.com 的榜单页是服务端渲染的
  明文 HTML**，书名/作者/简介都没有字体混淆，可以直接抓。女频站 m.qdmm.com 仍在
  拦截名单里，所以当前只开放男频。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Final

FANQIE_BASE: Final = "https://fanqienovel.com"
QIMAO_BASE: Final = "https://www.qimao.com"
QIDIAN_BASE: Final = "https://m.qidian.com"


@dataclass(frozen=True)
class RankSite:
    code: str
    name: str
    base_url: str
    enabled: bool = True
    note: str | None = None


@dataclass(frozen=True)
class RankSource:
    key: str
    site: str
    title: str
    rank_type: str
    url: str
    gender: str
    category: str | None = None
    max_pages: int = 1
    enabled: bool = True
    note: str | None = None
    extra: dict[str, str] = field(default_factory=dict)


SITES: Final[tuple[RankSite, ...]] = (
    RankSite(code="fanqie", name="番茄小说", base_url=FANQIE_BASE),
    RankSite(code="qimao", name="七猫小说", base_url=QIMAO_BASE),
    RankSite(
        code="qidian",
        name="起点中文网",
        base_url=QIDIAN_BASE,
        note="走移动站榜单页（服务端渲染，无字体混淆）；女频站仍有 probe.js 反爬，暂未开放",
    ),
)

#: 番茄分类：(性别, 分类名, 分类 ID)。每个分类派生阅读榜与新书榜两个源。
_FANQIE_CATEGORIES: Final[tuple[tuple[str, str, str], ...]] = (
    ("male", "都市高武", "1014"),
    ("male", "男频衍生", "1016"),
    ("male", "东方仙侠", "1140"),
    ("male", "西方奇幻", "1141"),
    ("male", "都市修真", "124"),
    ("male", "玄幻脑洞", "257"),
    ("male", "传统玄幻", "258"),
    ("male", "都市日常", "261"),
    ("male", "都市脑洞", "262"),
    ("male", "都市种田", "263"),
    ("male", "战神赘婿", "27"),
    ("male", "历史脑洞", "272"),
    ("male", "历史古代", "273"),
    ("male", "抗战谍战", "504"),
    ("male", "悬疑脑洞", "539"),
    ("male", "动漫衍生", "718"),
    ("male", "游戏体育", "746"),
    ("male", "悬疑灵异", "751"),
    ("male", "科幻末世", "8"),
    ("female", "女频衍生", "1015"),
    ("female", "民国言情", "1017"),
    ("female", "古风世情", "1139"),
    ("female", "种田", "23"),
    ("female", "快穿", "24"),
    ("female", "宫斗宅斗", "246"),
    ("female", "玄幻言情", "248"),
    ("female", "古言脑洞", "253"),
    ("female", "现言脑洞", "267"),
    ("female", "悬疑脑洞", "539"),
    ("female", "星光璀璨", "745"),
    ("female", "游戏体育", "746"),
    ("female", "女频悬疑", "747"),
    ("female", "豪门总裁", "748"),
    ("female", "青春甜宠", "749"),
    ("female", "职场婚恋", "750"),
    ("female", "年代", "79"),
    ("female", "科幻末世", "8"),
)

_GENDER_PREFIX: Final[dict[str, str]] = {"male": "1", "female": "0"}

#: 番茄榜单类型：URL 第二段 1 = 阅读榜、2 = 新书榜。
_FANQIE_RANK_TYPES: Final[tuple[tuple[str, str, str], ...]] = (
    ("read", "阅读榜", "1"),
    ("new", "新书榜", "2"),
)

_QIMAO_SOURCES: Final[tuple[tuple[str, str, str, str], ...]] = (
    # (gender, rank_type, 标题, 接口 rank_type 值)
    ("male", "hot", "大热榜", "1"),
    ("male", "new", "新书榜", "2"),
    ("male", "collect", "收藏榜", "4"),
    ("female", "hot", "大热榜", "1"),
    ("female", "new", "新书榜", "2"),
)

_QIMAO_GENDER_FLAG: Final[dict[str, str]] = {"male": "0", "female": "1"}

#: 起点分类：(分类名, catid)。``-1`` 是全站。取自移动站榜单页顶部的分类筛选条。
_QIDIAN_CATEGORIES: Final[tuple[tuple[str, str], ...]] = (
    ("全站", "-1"),
    ("玄幻", "21"),
    ("奇幻", "1"),
    ("武侠", "2"),
    ("仙侠", "22"),
    ("都市", "4"),
    ("现实", "15"),
    ("军事", "6"),
    ("历史", "5"),
    ("游戏", "7"),
    ("体育", "8"),
    ("科幻", "9"),
    ("悬疑灵异", "10"),
    ("诸天无限", "20109"),
    ("轻小说", "12"),
)

#: 起点榜单类型：(rank_type, 标题, URL 段)。
_QIDIAN_RANK_TYPES: Final[tuple[tuple[str, str, str], ...]] = (
    ("yuepiao", "月票榜", "yuepiao"),
    ("hotsales", "畅销榜", "hotsales"),
    ("newbook", "新书榜", "newbook"),
    ("readindex", "阅读指数榜", "readindex"),
)


def _fanqie_sources() -> tuple[RankSource, ...]:
    sources: list[RankSource] = []
    for gender, name, category_id in _FANQIE_CATEGORIES:
        prefix = _GENDER_PREFIX[gender]
        for rank_type, type_name, type_segment in _FANQIE_RANK_TYPES:
            code = f"{prefix}_{type_segment}_{category_id}"
            sources.append(
                RankSource(
                    key=f"fanqie:{code}",
                    site="fanqie",
                    title=f"{name}·{type_name}",
                    rank_type=rank_type,
                    url=f"{FANQIE_BASE}/rank/{code}",
                    gender=gender,
                    category=name,
                    extra={"code": code, "category_id": category_id},
                )
            )
    return tuple(sources)


def _qimao_sources() -> tuple[RankSource, ...]:
    sources: list[RankSource] = []
    for gender, rank_type, title, api_type in _QIMAO_SOURCES:
        url = (
            f"{QIMAO_BASE}/qimaoapi/api/rank/book-list"
            f"?is_girl={_QIMAO_GENDER_FLAG[gender]}&rank_type={api_type}"
            f"&date_type=1&date=&page=1"
        )
        sources.append(
            RankSource(
                key=f"qimao:{gender}:{rank_type}",
                site="qimao",
                title=f"{'男频' if gender == 'male' else '女频'}·{title}",
                rank_type=rank_type,
                url=url,
                gender=gender,
                max_pages=5,
                extra={"api_rank_type": api_type},
            )
        )
    return tuple(sources)


def _qidian_sources() -> tuple[RankSource, ...]:
    """起点源：15 个分类（含全站）× 4 个榜单类型，共 60 个。

    外层按分类、内层按榜单类型，这样左栏里「玄幻」下面连着就是月票/畅销/新书/
    阅读指数四个榜，找起来不用来回滚。榜单页一次只渲染 20 条且没有分页，
    所以 ``max_pages`` 固定 1。
    """
    sources: list[RankSource] = []
    for category_name, cat_id in _QIDIAN_CATEGORIES:
        for rank_type, type_name, segment in _QIDIAN_RANK_TYPES:
            label = "" if category_name == "全站" else f"{category_name}·"
            sources.append(
                RankSource(
                    key=f"qidian:{rank_type}:{cat_id}",
                    site="qidian",
                    title=f"{label}{type_name}",
                    rank_type=rank_type,
                    url=f"{QIDIAN_BASE}/rank/{segment}/catid{cat_id}/",
                    gender="male",
                    category=category_name,
                    extra={"cat_id": cat_id, "rank_segment": segment},
                )
            )
    return tuple(sources)


SOURCES: Final[tuple[RankSource, ...]] = (
    _fanqie_sources() + _qimao_sources() + _qidian_sources()
)

_SOURCE_INDEX: Final[dict[str, RankSource]] = {source.key: source for source in SOURCES}

_SITE_INDEX: Final[dict[str, RankSite]] = {site.code: site for site in SITES}


def get_source(key: str) -> RankSource | None:
    return _SOURCE_INDEX.get(key)


def get_site(code: str) -> RankSite | None:
    return _SITE_INDEX.get(code)


def sources_for_site(site: str, *, include_disabled: bool = False) -> tuple[RankSource, ...]:
    return tuple(
        source
        for source in SOURCES
        if source.site == site and (include_disabled or source.enabled)
    )


def enabled_sources() -> tuple[RankSource, ...]:
    """当前真正能抓的源：源本身开放，且所属站点也开放。"""
    return tuple(
        source
        for source in SOURCES
        if source.enabled and (site := _SITE_INDEX.get(source.site)) is not None and site.enabled
    )
