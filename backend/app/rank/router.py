# -*- coding: utf-8 -*-
"""榜单 API。

全部用查询参数传 ``source_key``（形如 ``fanqie:1_2_1014``），避免冒号出现在
路径段里被不同客户端编码成别的形式。
"""

from __future__ import annotations

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.rank import scheduler, service
from app.rank.fetchers import RankFetchError
from app.rank.sources import get_source
from app.storage.database import get_session

router = APIRouter(prefix="/rank", tags=["rank"])


Session = Annotated[AsyncSession, Depends(get_session)]


def _require_source(source_key: str) -> None:
    if get_source(source_key) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"未知的榜单源：{source_key}",
        )


@router.get("/sites")
async def list_sites(session: Session) -> dict:
    """站点、分类、榜单源清单，附带每个源最近一次抓取状态。"""
    sites = await service.describe_sources(session)
    stats = await service.count_sources(session)
    return {"sites": sites, "stats": stats}


@router.get("/auto-refresh")
async def read_auto_refresh_status() -> dict:
    """每日自动抓取的进度。

    抓取由应用启动时的后台任务发起（每个源每天只抓一次），前端用它显示
    「正在补抓 12/139」，抓完后自动刷新列表。
    """
    return {"status": scheduler.STATE.payload()}


@router.get("/snapshot")
async def read_snapshot(
    session: Session,
    source_key: str = Query(..., description="榜单源标识"),
    snapshot_id: str | None = Query(default=None, description="不传取最新"),
    base_id: str | None = Query(
        default=None, description="对比基准快照，默认上一份；用于算每一行的名次变化"
    ),
) -> dict:
    _require_source(source_key)
    return await service.get_snapshot_payload(session, source_key, snapshot_id, base_id)


@router.get("/snapshots")
async def read_snapshots(
    session: Session,
    source_key: str = Query(...),
    limit: int = Query(default=20, ge=1, le=50),
) -> dict:
    _require_source(source_key)
    snapshots = await service.list_snapshots(session, source_key, limit)
    return {"snapshots": [service.snapshot_meta(item) for item in snapshots]}


@router.get("/covers")
async def read_covers(
    session: Session,
    source_key: str = Query(...),
    snapshot_id: str | None = Query(default=None, description="不传取最新"),
) -> dict:
    """按需补齐当前快照的封面（目前只有番茄需要）。

    番茄榜单页只有骨架占位图，真封面得按书号一本一请求；这个接口串行限速地补，
    补完写库，所以前端只在「列表里还有书没有封面」时调一次。
    """
    _require_source(source_key)
    covers, blocked = await service.fill_covers(session, source_key, snapshot_id)
    return {"covers": covers, "blocked": blocked}


@router.post("/refresh")
async def refresh(
    session: Session,
    source_key: str = Query(...),
    force: bool = Query(default=False, description="跳过 5 分钟缓存"),
) -> dict:
    _require_source(source_key)
    source = service.resolve_source(source_key)
    try:
        snapshot, cached = await service.refresh_source(session, source, force=force)
    except RankFetchError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    return {"snapshot": service.snapshot_meta(snapshot), "cached": cached}


@router.get("/analysis")
async def read_analysis(
    session: Session,
    source_key: str = Query(...),
    base_id: str | None = Query(default=None, description="对比基准快照，默认上一份"),
) -> dict:
    _require_source(source_key)
    result = await service.analyze(session, source_key, base_id)
    if result is None:
        return {"analysis": None}
    return {"analysis": result}


@router.get("/overview")
async def read_overview(
    session: Session,
    site: str = Query(..., description="站点代码：fanqie / qimao / qidian"),
) -> dict:
    overview = await service.site_overview(session, site)
    if not overview["sources"]:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"未知站点：{site}",
        )
    return {"overview": overview}


@router.get("/export")
async def export_csv(
    session: Session,
    source_key: str = Query(...),
    snapshot_id: str | None = Query(default=None),
    base_id: str | None = Query(default=None, description="对比基准快照，默认上一份"),
) -> Response:
    _require_source(source_key)
    try:
        content, filename = await service.export_csv(session, source_key, snapshot_id, base_id)
    except RankFetchError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    # 带 BOM，Excel 直接双击打开不乱码；文件名含中文，走 RFC 5987
    return Response(
        content="\ufeff" + content,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": (
                f"attachment; filename=\"rank.csv\"; "
                f"filename*=UTF-8''{quote(filename)}"
            )
        },
    )
