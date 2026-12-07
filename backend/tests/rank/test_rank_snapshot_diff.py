# -*- coding: utf-8 -*-
"""列表接口逐本算名次变化（当前快照 vs 基准快照，不联网）。

抓取时榜单页自带的变化值不可靠——番茄 5130 条里只有 64 条非零，起点移动站
干脆没有这一项。列表那一列必须由后端自己按两份快照对比得出。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.rank import service
from app.rank.models import RankEntry, RankSnapshot

SOURCE = "fanqie:1_1_1014"


async def _snapshot(
    session: AsyncSession,
    *,
    books: list[tuple[int, str, int]],
    captured_at: datetime,
) -> RankSnapshot:
    """``books`` 是 ``(名次, 书号, 抓取时榜单页自带的变化值)``。"""
    snapshot = RankSnapshot(
        source_key=SOURCE,
        site="fanqie",
        title="测试榜",
        rank_type="read",
        status="ok",
        item_count=len(books),
        captured_at=captured_at,
    )
    session.add(snapshot)
    await session.flush()
    session.add_all(
        [
            RankEntry(
                snapshot_id=snapshot.id,
                rank_no=rank_no,
                book_id=book_id,
                book_title=f"书{book_id}",
                book_url=f"https://example.com/{book_id}",
                rank_change=scraped,
            )
            for rank_no, book_id, scraped in books
        ]
    )
    await session.commit()
    return snapshot


@pytest.mark.asyncio
async def test_ranks_are_diffed_against_previous_snapshot(session: AsyncSession) -> None:
    now = datetime.now(UTC)
    await _snapshot(
        session,
        books=[(1, "a", 0), (2, "b", 0), (3, "c", 0)],
        captured_at=now - timedelta(days=1),
    )
    # a 从第 1 掉到第 2，b 从第 2 升到第 1，c 出榜，d 新上榜
    await _snapshot(
        session,
        books=[(1, "b", 0), (2, "a", 0), (3, "d", 7)],
        captured_at=now,
    )

    payload = await service.get_snapshot_payload(session, SOURCE)

    assert payload["base"] is not None
    by_id = {entry["book_id"]: entry for entry in payload["entries"]}
    assert by_id["b"]["rank_change"] == 1
    assert by_id["b"]["is_new"] is False
    assert by_id["a"]["rank_change"] == -1
    assert by_id["a"]["is_new"] is False
    # 基准里没有这本书：标记新上榜，变化值退回抓取值而不是硬算成 0
    assert by_id["d"]["is_new"] is True
    assert by_id["d"]["rank_change"] == 7


@pytest.mark.asyncio
async def test_first_snapshot_falls_back_to_scraped_change(session: AsyncSession) -> None:
    await _snapshot(
        session,
        books=[(1, "a", 3), (2, "b", -2)],
        captured_at=datetime.now(UTC),
    )

    payload = await service.get_snapshot_payload(session, SOURCE)

    assert payload["base"] is None
    assert [(entry["rank_change"], entry["is_new"]) for entry in payload["entries"]] == [
        (3, False),
        (-2, False),
    ]


@pytest.mark.asyncio
async def test_explicit_base_id_wins_over_previous(session: AsyncSession) -> None:
    now = datetime.now(UTC)
    oldest = await _snapshot(
        session,
        books=[(1, "a", 0), (2, "b", 0)],
        captured_at=now - timedelta(days=2),
    )
    await _snapshot(
        session,
        books=[(1, "b", 0), (2, "a", 0)],
        captured_at=now - timedelta(days=1),
    )
    await _snapshot(
        session,
        books=[(1, "a", 0), (2, "b", 0)],
        captured_at=now,
    )

    # 默认基准是「昨天那份」，用最老那份则两本书都没有名次变化
    default_payload = await service.get_snapshot_payload(session, SOURCE)
    assert {entry["rank_change"] for entry in default_payload["entries"]} == {-1, 1}

    explicit_payload = await service.get_snapshot_payload(session, SOURCE, base_id=oldest.id)
    assert {entry["rank_change"] for entry in explicit_payload["entries"]} == {0}


@pytest.mark.asyncio
async def test_export_csv_uses_computed_change(session: AsyncSession) -> None:
    now = datetime.now(UTC)
    await _snapshot(
        session,
        books=[(1, "a", 0), (2, "b", 0)],
        captured_at=now - timedelta(days=1),
    )
    await _snapshot(
        session,
        books=[(1, "b", 0), (2, "a", 0), (3, "c", 0)],
        captured_at=now,
    )

    content, _filename = await service.export_csv(session, SOURCE)
    lines = content.splitlines()

    assert "排名变化" in lines[0]
    assert "新上榜" in lines[0]
    # 第 3 名是新书 c：CSV 里变化列取抓取值 0，新上榜列标「是」
    assert lines[3].split(",")[6:] == ["0", "是", "", "https://example.com/c"]
