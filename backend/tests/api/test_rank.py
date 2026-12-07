# -*- coding: utf-8 -*-
"""榜单 API 测试（抓取全部打桩，不联网）。"""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from app.rank.fetchers import FetchedRank, RankFetchError, RankItem

SAMPLE_ITEMS = [
    RankItem(
        rank_no=1,
        book_id="1001",
        book_title="我不是戏神",
        book_url="https://fanqienovel.com/page/1001",
        author_name="三九音域",
        metric_name="在读",
        metric_text="170.6万",
        metric_value=1_706_000,
        category_name="都市高武",
        status_text="连载中",
    ),
    RankItem(
        rank_no=2,
        book_id="1002",
        book_title="序列：吃神者",
        book_url="https://fanqienovel.com/page/1002",
        author_name="不要大脑要小脑",
        metric_name="在读",
        metric_text="101.1万",
        metric_value=1_011_000,
        category_name="都市高武",
        status_text="连载中",
    ),
]


async def _fake_fetch(source):
    return FetchedRank(items=list(SAMPLE_ITEMS), page_title=None, cutoff_text="统计时间截止至12-03 24:00")


@pytest.mark.asyncio
async def test_list_sites(client: AsyncClient):
    response = await client.get("/api/v1/rank/sites")
    assert response.status_code == 200
    payload = response.json()
    codes = [site["code"] for site in payload["sites"]]
    assert codes == ["fanqie", "qimao", "qidian"]
    fanqie = next(site for site in payload["sites"] if site["code"] == "fanqie")
    assert len(fanqie["sources"]) == 74
    qidian = next(site for site in payload["sites"] if site["code"] == "qidian")
    assert qidian["enabled"] is True
    assert len(qidian["sources"]) == 60
    assert qidian["note"]


@pytest.mark.asyncio
async def test_refresh_then_read_and_export(client: AsyncClient, monkeypatch):
    monkeypatch.setattr("app.rank.service.fetch_rank", _fake_fetch)

    refreshed = await client.post(
        "/api/v1/rank/refresh",
        params={"source_key": "fanqie:1_2_1014", "force": "true"},
    )
    assert refreshed.status_code == 200
    body = refreshed.json()
    assert body["cached"] is False
    assert body["snapshot"]["item_count"] == 2

    snapshot = await client.get(
        "/api/v1/rank/snapshot", params={"source_key": "fanqie:1_2_1014"}
    )
    assert snapshot.status_code == 200
    entries = snapshot.json()["entries"]
    assert [entry["book_title"] for entry in entries] == ["我不是戏神", "序列：吃神者"]

    analysis = await client.get(
        "/api/v1/rank/analysis", params={"source_key": "fanqie:1_2_1014"}
    )
    assert analysis.status_code == 200
    stats = analysis.json()["analysis"]["stats"]
    assert stats["count"] == 2
    assert stats["compared"] is False
    assert stats["author_count"] == 2

    exported = await client.get(
        "/api/v1/rank/export", params={"source_key": "fanqie:1_2_1014"}
    )
    assert exported.status_code == 200
    assert exported.text.startswith("\ufeff")
    assert "我不是戏神" in exported.text
    assert "attachment" in exported.headers["content-disposition"]


@pytest.mark.asyncio
async def test_refresh_hits_cache_on_second_call(client: AsyncClient, monkeypatch):
    calls = {"count": 0}

    async def counting_fetch(source):
        calls["count"] += 1
        return FetchedRank(items=list(SAMPLE_ITEMS))

    monkeypatch.setattr("app.rank.service.fetch_rank", counting_fetch)

    first = await client.post(
        "/api/v1/rank/refresh", params={"source_key": "fanqie:1_2_1014"}
    )
    second = await client.post(
        "/api/v1/rank/refresh", params={"source_key": "fanqie:1_2_1014"}
    )
    assert first.json()["cached"] is False
    assert second.json()["cached"] is True
    assert calls["count"] == 1


@pytest.mark.asyncio
async def test_refresh_failure_returns_502(client: AsyncClient, monkeypatch):
    async def broken_fetch(source):
        raise RankFetchError("目标站返回 HTTP 503")

    monkeypatch.setattr("app.rank.service.fetch_rank", broken_fetch)

    response = await client.post(
        "/api/v1/rank/refresh",
        params={"source_key": "qimao:male:hot", "force": "true"},
    )
    assert response.status_code == 502
    assert "503" in response.json()["detail"]


@pytest.mark.asyncio
async def test_unknown_source_returns_404(client: AsyncClient):
    response = await client.get("/api/v1/rank/snapshot", params={"source_key": "nope"})
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_overview_aggregates_categories(client: AsyncClient, monkeypatch):
    monkeypatch.setattr("app.rank.service.fetch_rank", _fake_fetch)

    await client.post(
        "/api/v1/rank/refresh",
        params={"source_key": "fanqie:1_2_1014", "force": "true"},
    )
    overview = await client.get("/api/v1/rank/overview", params={"site": "fanqie"})
    assert overview.status_code == 200
    payload = overview.json()["overview"]
    assert payload["captured_sources"] == 1
    assert payload["categories"][0]["name"] == "都市高武"
    assert payload["categories"][0]["count"] == 2
