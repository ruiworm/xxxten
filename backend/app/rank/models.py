# -*- coding: utf-8 -*-
"""榜单快照与条目数据模型。

一次抓取 = 一条 ``RankSnapshot`` + 若干 ``RankEntry``。失败的抓取也记快照
（``status="failed"``），前端能看到「上次抓取失败及原因」，同时不会污染
两次成功快照之间的排名对比。
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlmodel import Field, SQLModel

from app.core.ids import generate_id


def _utc_now() -> datetime:
    return datetime.now(UTC)


class RankSnapshot(SQLModel, table=True):
    """一个榜单源的一次抓取结果（成功或失败）。"""

    __tablename__ = "rank_snapshots"

    id: str = Field(default_factory=generate_id, primary_key=True)
    source_key: str = Field(index=True, max_length=120)
    site: str = Field(index=True, max_length=30)
    title: str = Field(default="", max_length=200)
    category: str | None = Field(default=None, max_length=100)
    rank_type: str = Field(default="", max_length=30)
    gender: str = Field(default="", max_length=20)
    page_title: str | None = Field(default=None, max_length=200)
    cutoff_text: str | None = Field(default=None, max_length=200)

    captured_at: datetime = Field(default_factory=_utc_now, index=True)
    status: str = Field(default="ok", max_length=20)
    error: str | None = Field(default=None, max_length=500)
    item_count: int = Field(default=0)
    duration_ms: int = Field(default=0)


class RankEntry(SQLModel, table=True):
    """快照里的一条榜单记录。"""

    __tablename__ = "rank_entries"

    id: str = Field(default_factory=generate_id, primary_key=True)
    snapshot_id: str = Field(index=True, max_length=40)
    rank_no: int = Field(default=0)
    book_id: str | None = Field(default=None, index=True, max_length=64)
    book_title: str = Field(default="", max_length=300)
    book_url: str = Field(default="", max_length=600)
    author_name: str | None = Field(default=None, index=True, max_length=200)
    cover_url: str | None = Field(default=None, max_length=600)
    category_name: str | None = Field(default=None, max_length=100)
    status_text: str | None = Field(default=None, max_length=50)
    intro: str | None = Field(default=None, max_length=2000)
    metric_name: str | None = Field(default=None, max_length=30)
    metric_text: str | None = Field(default=None, max_length=50)
    metric_value: int = Field(default=0)
    rank_change: int = Field(default=0)
    last_chapter_title: str | None = Field(default=None, max_length=300)
    last_update_text: str | None = Field(default=None, max_length=100)
