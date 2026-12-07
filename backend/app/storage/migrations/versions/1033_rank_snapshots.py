"""Add rank snapshots and entries tables.

Revision ID: 1033
Revises: 1032
Create Date: 2026-12-04 09:00:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "1033"
down_revision: Union[str, Sequence[str], None] = "1032"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "rank_snapshots",
        sa.Column("id", sa.String(40), nullable=False),
        sa.Column("source_key", sa.String(120), nullable=False),
        sa.Column("site", sa.String(30), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("category", sa.String(100), nullable=True),
        sa.Column("rank_type", sa.String(30), nullable=False),
        sa.Column("gender", sa.String(20), nullable=False),
        sa.Column("page_title", sa.String(200), nullable=True),
        sa.Column("cutoff_text", sa.String(200), nullable=True),
        sa.Column("captured_at", sa.DateTime(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("error", sa.String(500), nullable=True),
        sa.Column("item_count", sa.Integer(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_rank_snapshots_source_key", "rank_snapshots", ["source_key"])
    op.create_index("ix_rank_snapshots_site", "rank_snapshots", ["site"])
    op.create_index("ix_rank_snapshots_captured_at", "rank_snapshots", ["captured_at"])

    op.create_table(
        "rank_entries",
        sa.Column("id", sa.String(40), nullable=False),
        sa.Column("snapshot_id", sa.String(40), nullable=False),
        sa.Column("rank_no", sa.Integer(), nullable=False),
        sa.Column("book_id", sa.String(64), nullable=True),
        sa.Column("book_title", sa.String(300), nullable=False),
        sa.Column("book_url", sa.String(600), nullable=False),
        sa.Column("author_name", sa.String(200), nullable=True),
        sa.Column("cover_url", sa.String(600), nullable=True),
        sa.Column("category_name", sa.String(100), nullable=True),
        sa.Column("status_text", sa.String(50), nullable=True),
        sa.Column("intro", sa.String(2000), nullable=True),
        sa.Column("metric_name", sa.String(30), nullable=True),
        sa.Column("metric_text", sa.String(50), nullable=True),
        sa.Column("metric_value", sa.Integer(), nullable=False),
        sa.Column("rank_change", sa.Integer(), nullable=False),
        sa.Column("last_chapter_title", sa.String(300), nullable=True),
        sa.Column("last_update_text", sa.String(100), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_rank_entries_snapshot_id", "rank_entries", ["snapshot_id"])
    op.create_index("ix_rank_entries_book_id", "rank_entries", ["book_id"])
    op.create_index("ix_rank_entries_author_name", "rank_entries", ["author_name"])


def downgrade() -> None:
    op.drop_table("rank_entries")
    op.drop_table("rank_snapshots")
