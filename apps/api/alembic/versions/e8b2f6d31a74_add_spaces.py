"""研究空间：spaces、space_sources 两张表，reports 加 space_id

Revision ID: e8b2f6d31a74
Revises: d7a1e5c20f63
Create Date: 2026-12-23

``reports.space_id`` 可空，已有报告填 NULL（= 不属于任何空间）；
``ON DELETE SET NULL``：删空间只解除关联，不删报告。

外键用 ``batch_alter_table`` 加（与 ``a7d3b8e4f102`` 同款），不用原生的
``ADD COLUMN ... REFERENCES``：那样写成的内联外键，SQLAlchemy 反射时读不到
``ON DELETE``，``alembic check`` 会一直报这个外键有差异（2026-12-23 实测）。

跟同链上的其它迁移一样要能处理「表 / 列已经在了」（``create_all`` 建出来的库）。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision: str = "e8b2f6d31a74"
down_revision: str | Sequence[str] | None = "d7a1e5c20f63"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _tables() -> set[str]:
    return set(inspect(op.get_bind()).get_table_names())


def _report_columns() -> set[str]:
    return {c["name"] for c in inspect(op.get_bind()).get_columns("reports")}


def _indexes(table: str) -> set[str | None]:
    return {i["name"] for i in inspect(op.get_bind()).get_indexes(table)}


def _create_index(name: str, table: str, column: str) -> None:
    if name not in _indexes(table):
        op.create_index(name, table, [column])


def upgrade() -> None:
    tables = _tables()
    if "spaces" not in tables:
        op.create_table(
            "spaces",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "user_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("name", sa.String(length=60), nullable=False),
            sa.Column("description", sa.Text(), server_default="", nullable=False),
            sa.Column("instructions", sa.Text(), server_default="", nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
        )
    _create_index("ix_spaces_user_id", "spaces", "user_id")

    if "space_sources" not in tables:
        op.create_table(
            "space_sources",
            sa.Column(
                "space_id",
                sa.Integer(),
                sa.ForeignKey("spaces.id", ondelete="CASCADE"),
                primary_key=True,
            ),
            sa.Column(
                "source_id",
                sa.Integer(),
                sa.ForeignKey("sources.id", ondelete="CASCADE"),
                primary_key=True,
            ),
        )
    _create_index("ix_space_sources_source_id", "space_sources", "source_id")

    if "space_id" not in _report_columns():
        with op.batch_alter_table("reports") as batch:
            batch.add_column(sa.Column("space_id", sa.Integer(), nullable=True))
            batch.create_foreign_key(
                "fk_reports_space_id", "spaces", ["space_id"], ["id"], ondelete="SET NULL"
            )
    _create_index("ix_reports_space_id", "reports", "space_id")


def downgrade() -> None:
    """空间和绑定关系会丢；报告与资料不受影响。ORM 里的字段也要一起删。"""
    if "ix_reports_space_id" in _indexes("reports"):
        op.drop_index("ix_reports_space_id", table_name="reports")
    if "space_id" in _report_columns():
        with op.batch_alter_table("reports") as batch:
            batch.drop_column("space_id")
    tables = _tables()
    for table in ("space_sources", "spaces"):
        if table in tables:
            op.drop_table(table)
