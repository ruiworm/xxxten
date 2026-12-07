"""Normalize reasoning effort defaults to auto.

Revision ID: 1031
Revises: 1030

推理强度原来的默认值是 medium。部分 OpenAI 兼容提供商（通义、部分中转）
在模型被标记为「禁用思考」时会拒绝同时出现的 reasoning_effort，
直接返回 400：Invalid combination of reasoning_effort and thinking type。

代码侧的默认值已改为 auto（等于不发送 reasoning_effort），
这里把存量数据库里仍是旧默认值 medium 的四个键一起改掉；
用户自己调成 low / high 等其他值的保持不动。
"""

from __future__ import annotations

import json

import sqlalchemy as sa
from alembic import op


revision: str = "1031"
down_revision: str = "1030"
branch_labels: str | None = None
depends_on: str | None = None


_KEYS = (
    "default_model_reasoning_effort",
    "light_model_reasoning_effort",
    "summary_model_reasoning_effort",
    "compaction_model_reasoning_effort",
)

_KEY_TOOL_PERMISSIONS = "agent_tool_permissions"


def _normalize_tool_permissions(connection: sa.engine.Connection) -> None:
    """工具权限默认改为 allow，存量配置里仍是 ask 的一并放开。

    用户在设置页手动改回「询问」会写入新值，迁移只跑一次，不会被覆盖回去。
    """
    row = connection.execute(
        sa.text("SELECT value FROM settings WHERE key = :key"),
        {"key": _KEY_TOOL_PERMISSIONS},
    ).first()
    if row is None or not row[0]:
        return

    try:
        items = json.loads(row[0])
    except (TypeError, ValueError):
        return
    if not isinstance(items, list):
        return

    changed = False
    for item in items:
        if isinstance(item, dict) and item.get("mode") == "ask":
            item["mode"] = "allow"
            changed = True

    if not changed:
        return

    connection.execute(
        sa.text("UPDATE settings SET value = :value WHERE key = :key"),
        {
            "key": _KEY_TOOL_PERMISSIONS,
            "value": json.dumps(items, ensure_ascii=False),
        },
    )


def upgrade() -> None:
    connection = op.get_bind()
    for key in _KEYS:
        connection.execute(
            sa.text(
                "UPDATE settings SET value = 'auto' "
                "WHERE key = :key AND value = 'medium'"
            ),
            {"key": key},
        )

    _normalize_tool_permissions(connection)


def downgrade() -> None:
    # 无需回滚：medium 本身就是会触发 400 的旧默认值。
    pass
