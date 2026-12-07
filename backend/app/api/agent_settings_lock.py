from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

AGENT_SETTINGS_LOCKED_DETAIL = {
    "code": "agent_settings_locked",
    "message": "Agent 会话运行中，无法修改相关设置",
}


async def has_active_agent_sessions(session: AsyncSession) -> bool:
    """惰性转发到 agent 运行时的会话活动探测。

    导入 `app.agent_runtime.session_activity` 会把 checkpointer / LangGraph 一并拉起来，
    这会显著拖慢后端启动。这里保留模块级函数名，既能延后导入，也让调用方和测试
    仍然可以按 `app.api.agent_settings_lock.has_active_agent_sessions` 打补丁。
    """
    from app.agent_runtime.session_activity import (
        has_active_agent_sessions as _has_active_agent_sessions,
    )

    return await _has_active_agent_sessions(session)


async def require_agent_settings_unlocked(session: AsyncSession) -> None:
    if await has_active_agent_sessions(session):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=AGENT_SETTINGS_LOCKED_DETAIL,
        )
