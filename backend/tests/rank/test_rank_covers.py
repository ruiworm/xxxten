# -*- coding: utf-8 -*-
"""按需补封面（不联网）。"""

from __future__ import annotations

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.rank import service
from app.rank.fetchers import CoverResult
from app.rank.models import RankEntry, RankSnapshot

FANQIE_SOURCE = "fanqie:1_1_1014"


@pytest.fixture(autouse=True)
def _reset_state(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(service, "COVER_FETCH_SPACING", 0)
    monkeypatch.setattr(service, "_cover_pause_until", 0.0)


async def _seed(session: AsyncSession, *, site: str = "fanqie") -> list[RankEntry]:
    snapshot = RankSnapshot(
        source_key=FANQIE_SOURCE,
        site=site,
        title="测试榜",
        rank_type="read",
        status="ok",
        item_count=2,
    )
    session.add(snapshot)
    await session.flush()
    entries = [
        RankEntry(
            snapshot_id=snapshot.id,
            rank_no=index,
            book_id=f"book{index}",
            book_title=f"书{index}",
            book_url=f"https://example.com/page/{index}",
        )
        for index in (1, 2)
    ]
    session.add_all(entries)
    await session.commit()
    return entries


@pytest.mark.asyncio
async def test_fill_covers_writes_back(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _seed(session)
    calls: list[str] = []

    async def fake_cover(_client: object, book_id: str) -> CoverResult:
        calls.append(book_id)
        return CoverResult(url=f"https://img.example.com/{book_id}.jpg")

    monkeypatch.setattr(service, "fetch_fanqie_cover", fake_cover)

    covers, blocked = await service.fill_covers(session, FANQIE_SOURCE)

    assert blocked is False
    assert calls == ["book1", "book2"]
    assert covers == {
        "book1": "https://img.example.com/book1.jpg",
        "book2": "https://img.example.com/book2.jpg",
    }

    # 补到的封面要落库，第二次进来就不该再请求
    _snapshot, entries = await service.get_snapshot(session, FANQIE_SOURCE)
    assert [entry.cover_url for entry in entries] == [
        "https://img.example.com/book1.jpg",
        "https://img.example.com/book2.jpg",
    ]
    covers_again, _ = await service.fill_covers(session, FANQIE_SOURCE)
    assert covers_again == {}


@pytest.mark.asyncio
async def test_fill_covers_stops_when_blocked(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _seed(session)
    calls: list[str] = []

    async def fake_cover(_client: object, book_id: str) -> CoverResult:
        calls.append(book_id)
        return CoverResult(status="blocked")

    monkeypatch.setattr(service, "fetch_fanqie_cover", fake_cover)

    covers, blocked = await service.fill_covers(session, FANQIE_SOURCE)

    assert blocked is True
    assert covers == {}
    # 第一次被挡就停手，后面的书不再打
    assert calls == ["book1"]
    assert service._cover_pause_until > 0


@pytest.mark.asyncio
async def test_fill_covers_replaces_skeleton_placeholder(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """早期快照里存的是骨架占位图，要当成「没封面」重新补。"""
    entries = await _seed(session)
    for entry in entries:
        entry.cover_url = "https://p1-tt.byteimg.com/origin/novel-static/abc"
    session.add_all(entries)
    await session.commit()

    async def fake_cover(_client: object, book_id: str) -> CoverResult:
        return CoverResult(url=f"https://img.example.com/{book_id}.jpg")

    monkeypatch.setattr(service, "fetch_fanqie_cover", fake_cover)

    covers, blocked = await service.fill_covers(session, FANQIE_SOURCE)
    assert blocked is False
    assert set(covers) == {"book1", "book2"}

    # 读接口不能把占位图当封面吐给前端
    _snapshot, refreshed = await service.get_snapshot(session, FANQIE_SOURCE)
    assert service.entry_payload(refreshed[0])["cover_url"] == "https://img.example.com/book1.jpg"


@pytest.mark.asyncio
async def test_entry_payload_hides_placeholder() -> None:
    entry = RankEntry(
        snapshot_id="x",
        rank_no=1,
        book_title="书",
        book_url="https://example.com/1",
        cover_url="https://p3-tt.byteimg.com/origin/novel-static/abc",
    )
    assert service.entry_payload(entry)["cover_url"] is None


@pytest.mark.asyncio
async def test_fill_covers_skips_other_sites(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _seed(session, site="qidian")

    async def fake_cover(_client: object, _book_id: str) -> CoverResult:  # pragma: no cover
        raise AssertionError("非番茄站点不该请求封面接口")

    monkeypatch.setattr(service, "fetch_fanqie_cover", fake_cover)

    covers, blocked = await service.fill_covers(session, FANQIE_SOURCE)
    assert (covers, blocked) == ({}, False)
