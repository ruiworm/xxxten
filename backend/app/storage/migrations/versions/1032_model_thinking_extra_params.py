"""Add thinking mode and extra request params to models.

Revision ID: 1032
Revises: 1031

「添加模型」补两项能力：

1. ``thinking`` —— 思考模式三态（跟随模型默认 / 强制开启 / 强制关闭）。
   国内不少模型默认开思考，写作任务会白烧 token 且明显变慢；
   各家开关字段名不同，由 ``app.models.clients.provider_tuning`` 翻译。
2. ``extra_params`` —— 额外请求参数（JSON 对象文本），原样并入请求体。
   用于覆盖翻译表没覆盖到的供应商，或临时调服务端独有字段。

两列都给了默认值，存量模型行为不变（跟随模型默认、无额外参数）。
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision: str = "1032"
down_revision: str = "1031"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("models")}

    if "thinking" not in columns:
        op.add_column(
            "models",
            sa.Column(
                "thinking",
                sa.String(length=10),
                nullable=False,
                server_default="",
            ),
        )
    if "extra_params" not in columns:
        op.add_column(
            "models",
            sa.Column(
                "extra_params",
                sa.String(length=4000),
                nullable=False,
                server_default="",
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("models")}

    if "extra_params" in columns:
        op.drop_column("models", "extra_params")
    if "thinking" in columns:
        op.drop_column("models", "thinking")
