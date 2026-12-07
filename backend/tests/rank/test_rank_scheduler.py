# -*- coding: utf-8 -*-
"""每日自动抓取的调度逻辑（不联网、不真抓）。"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession

from app.rank import scheduler
from app.rank.models import RankSnapshot

FANQIE_SOURCE = "fanqie:1_2_1014"
QIMAO_SOURCE = "qimao:male:hot"


@pytest_asyncio.fixture(autouse=True)
async def _reset_state(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(scheduler, "STATE", scheduler.RefreshState())
    monkeypatch.setattr(scheduler, "SITE_INTERVAL", {})
    yield


def _snapshot(
    source_key: str,
    *,
    status: str,
    captured_at: datetime,
    site: str = "fanqie",
) -> RankSnapshot:
    return RankSnapshot(
        source_key=source_key,
        site=site,
        title="测试榜",
        rank_type="read",
        captured_at=captured_at,
        status=status,
        item_count=10 if status == "ok" else 0,
    )


@pytest.mark.asyncio
async def test_pending_skips_source_with_ok_snapshot_today(session: AsyncSession) -> None:
    now = datetime(2026, 12, 4, 2, 0, tzinfo=UTC)
    session.add_all(
        [
            _snapshot(FANQIE_SOURCE, status="ok", captured_at=now - timedelta(hours=1)),
            _snapshot(QIMAO_SOURCE, status="ok", captured_at=now - timedelta(hours=2)),
        ]
    )
    await session.flush()

    pending = await scheduler.pending_sources(session, now=now)
    keys = {source.key for source in pending}
    assert FANQIE_SOURCE not in keys
    assert QIMAO_SOURCE not in keys
    # 其余从没抓过的源今天仍然要抓
    assert keys


@pytest.mark.asyncio
async def test_pending_retries_single_failure_but_not_repeated(session: AsyncSession) -> None:
    now = datetime(2026, 12, 4, 2, 0, tzinfo=UTC)
    session.add(_snapshot(FANQIE_SOURCE, status="failed", captured_at=now - timedelta(minutes=5)))
    session.add_all(
        [
            _snapshot(QIMAO_SOURCE, status="failed", captured_at=now - timedelta(minutes=9)),
            _snapshot(QIMAO_SOURCE, status="failed", captured_at=now - timedelta(minutes=4)),
        ]
    )
    await session.flush()

    pending = await scheduler.pending_sources(session, now=now)
    keys = {source.key for source in pending}
    assert FANQIE_SOURCE in keys
    assert QIMAO_SOURCE not in keys


@pytest.mark.asyncio
async def test_pending_refreshes_yesterdays_data(session: AsyncSession) -> None:
    now = datetime(2026, 12, 4, 2, 0, tzinfo=UTC)
    session.add(
        _snapshot(FANQIE_SOURCE, status="ok", captured_at=now - timedelta(days=1))
    )
    await session.flush()

    pending = await scheduler.pending_sources(session, now=now)
    assert FANQIE_SOURCE in {source.key for source in pending}


@pytest.mark.asyncio
async def test_refresh_sources_counts_success_and_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    async def fake_refresh(session, source, *, force: bool = False):
        calls.append(source.key)
        if source.key == QIMAO_SOURCE:
            raise scheduler.RankFetchError("目标站返回 HTTP 503")
        return object(), False

    class FakeSession:
        async def close(self) -> None:
            return None

    async def factory() -> FakeSession:
        return FakeSession()

    monkeypatch.setattr(scheduler.service, "refresh_source", fake_refresh)
    sources = [scheduler.RankSource(
        key=key,
        site=key.split(":")[0],
        title=key,
        rank_type="read",
        url="https://example.com",
        gender="male",
    ) for key in (FANQIE_SOURCE, QIMAO_SOURCE)]

    state = await scheduler.refresh_sources(sources, session_factory=factory)

    assert calls == [FANQIE_SOURCE, QIMAO_SOURCE]
    assert state.running is False
    assert state.total == 2
    assert state.done == 1
    assert state.failed == 1
    assert "503" in (state.last_error or "")
    assert state.started_at is not None
    assert state.payload()["finished_at"] is not None


@pytest.mark.asyncio
async def test_run_daily_refresh_skips_when_nothing_pending(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeSession:
        async def close(self) -> None:
            return None

    async def factory() -> FakeSession:
        return FakeSession()

    async def nothing_pending(session) -> list:
        return []

    monkeypatch.setattr(scheduler, "pending_sources", nothing_pending)

    assert await scheduler.run_daily_refresh(delay=0, session_factory=factory) is None
