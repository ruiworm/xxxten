# -*- coding: utf-8 -*-
"""榜单每日自动抓取。

用户不用再点「抓取」：应用每天第一次启动时，后台把「今天还没有成功快照」的
源补一遍。判定完全基于快照表，不额外存状态，所以：

- 今天已经有 ``ok`` 快照的源直接跳过 —— 同一天开几次应用也只抓一次；
- 今天失败达到 ``MAX_FAILURES_PER_DAY`` 次的源也跳过 —— 网络全断时不会反复打平台；
- 其余（从没抓过、只有昨天的数据、失败次数还没到上限）进入本轮队列。

中途关掉应用不丢进度：已经写进库的源今天不会再抓，剩下的下次启动补上。
抓取与手动接口共用 :func:`app.rank.service.refresh_source`，同样写快照、同样
每个源只留 20 份。

调试用环境变量：

- ``OPENFIC_RANK_AUTO_REFRESH=0`` 关闭自动抓取（跑测试或排查时用）；
- ``OPENFIC_RANK_AUTO_REFRESH_DELAY=3`` 改启动后的等待秒数。
"""

from __future__ import annotations

import asyncio
import os
from collections import defaultdict
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from loguru import logger
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col

from app.rank import service
from app.rank.fetchers import RankFetchError
from app.rank.models import RankSnapshot
from app.rank.sources import RankSource, enabled_sources
from app.storage.database import create_session

SessionFactory = Callable[[], Awaitable[AsyncSession]]

#: 启动后等一会儿再抓，先让前端与首屏请求跑完
START_DELAY_SECONDS = 12.0
#: 同时进行的抓取数。三家平台都是外部站点，别开太大
CONCURRENCY = 3
#: 同一个源一天最多尝试几次
MAX_FAILURES_PER_DAY = 2
#: 每家站点抓完一条后的间隔，避免同一站点连发被 WAF 拦
SITE_INTERVAL: dict[str, float] = {"fanqie": 0.15, "qimao": 0.2, "qidian": 0.45}


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _ensure_utc(value: datetime) -> datetime:
    """SQLite 读回来的 datetime 不带时区，统一按 UTC 处理。"""
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def auto_refresh_enabled() -> bool:
    raw = os.getenv("OPENFIC_RANK_AUTO_REFRESH", "").strip().lower()
    return raw not in {"0", "false", "off", "no"}


@dataclass
class RefreshState:
    """一轮自动抓取的进度，供 ``/rank/auto-refresh`` 查询。"""

    running: bool = False
    total: int = 0
    done: int = 0
    failed: int = 0
    started_at: datetime | None = None
    finished_at: datetime | None = None
    last_error: str | None = None

    def payload(self) -> dict[str, object]:
        return {
            "running": self.running,
            "total": self.total,
            "done": self.done,
            "failed": self.failed,
            "started_at": self.started_at.isoformat() if self.started_at else None,
            "finished_at": self.finished_at.isoformat() if self.finished_at else None,
            "last_error": self.last_error,
        }


STATE = RefreshState()


async def pending_sources(
    session: AsyncSession, *, now: datetime | None = None
) -> list[RankSource]:
    """今天还需要抓的源，按 ``sources.py`` 的定义顺序返回。"""
    rows = await session.execute(
        select(
            col(RankSnapshot.source_key),
            col(RankSnapshot.captured_at),
            col(RankSnapshot.status),
        )
    )
    today = (now or _utc_now()).astimezone().date()
    todays: dict[str, list[str]] = defaultdict(list)
    for source_key, captured_at, status in rows:
        if _ensure_utc(captured_at).astimezone().date() == today:
            todays[source_key].append(status)

    pending: list[RankSource] = []
    for source in enabled_sources():
        statuses = todays.get(source.key, [])
        if "ok" in statuses:
            continue
        if len(statuses) >= MAX_FAILURES_PER_DAY:
            continue
        pending.append(source)
    return pending


async def _refresh_one(source: RankSource, session_factory: SessionFactory) -> None:
    session = await session_factory()
    try:
        await service.refresh_source(session, source, force=True)
        STATE.done += 1
    except asyncio.CancelledError:
        raise
    except RankFetchError as exc:
        # refresh_source 内部已经记了失败快照与日志，这里只计数
        STATE.failed += 1
        STATE.last_error = f"{source.title}：{exc}"
    except Exception as exc:  # 单个源炸掉不能拖断整批
        STATE.failed += 1
        STATE.last_error = f"{source.title}：{exc}"
        logger.exception("榜单自动抓取异常 {}", source.key)
    finally:
        await session.close()

    interval = SITE_INTERVAL.get(source.site, 0.2)
    if interval:
        await asyncio.sleep(interval)


async def refresh_sources(
    sources: Sequence[RankSource],
    *,
    session_factory: SessionFactory | None = None,
) -> RefreshState:
    """抓取给定的一批源（并发 ``CONCURRENCY``），进度写进 ``STATE``。"""
    factory = session_factory or create_session
    if not sources:
        return STATE

    STATE.running = True
    STATE.total = len(sources)
    STATE.done = 0
    STATE.failed = 0
    STATE.last_error = None
    STATE.started_at = _utc_now()
    STATE.finished_at = None

    semaphore = asyncio.Semaphore(CONCURRENCY)

    async def worker(source: RankSource) -> None:
        async with semaphore:
            await _refresh_one(source, factory)

    logger.info("榜单自动抓取开始：{} 个源", len(sources))
    try:
        await asyncio.gather(*(worker(source) for source in sources))
    finally:
        STATE.running = False
        STATE.finished_at = _utc_now()
        logger.info("榜单自动抓取结束：成功 {}，失败 {}", STATE.done, STATE.failed)
    return STATE


async def run_daily_refresh(
    *,
    delay: float | None = None,
    session_factory: SessionFactory | None = None,
) -> RefreshState | None:
    """应用启动后调用：等 ``delay`` 秒，把今天缺的源补一遍。"""
    await asyncio.sleep(START_DELAY_SECONDS if delay is None else delay)

    factory = session_factory or create_session
    session = await factory()
    try:
        pending = await pending_sources(session)
    finally:
        await session.close()

    if not pending:
        logger.info("榜单：今天的快照已经齐了，跳过自动抓取")
        return None
    return await refresh_sources(pending, session_factory=factory)
