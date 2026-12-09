"""给 reports 补 faithfulness 列（引用校验结论）

Revision ID: b8e1c4d7a920
Revises: a7d3b8e4f102
Create Date: 2026-12-09

## 为什么需要这条迁移

引用校验结论原来只活在 SSE 帧和 run 注册表的内存缓冲里（30 分钟 TTL）。
过期或服务重启后再打开报告，存疑标记全部消失（2026-12-09 用户反馈）。

## 兼容性

可空列、无 server_default：已有行是 NULL，表示「当时没存」，前端不会把它
当成「全部有据」。SQLite 加可空列不需要重建表，但仍用 ``batch_alter_table``
与项目里其它迁移保持一致。

与 ``e5f2a8c41b09`` 一样先判断列在不在——从 ORM ``create_all`` 建的库
列已经在了。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import inspect

from alembic import op

revision: str = "b8e1c4d7a920"
down_revision: str | Sequence[str] | None = "a7d3b8e4f102"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _has_faithfulness_column() -> bool:
    inspector = inspect(op.get_bind())
    if "reports" not in inspector.get_table_names():
        return False
    return "faithfulness" in {c["name"] for c in inspector.get_columns("reports")}


def upgrade() -> None:
    """加一列 ``faithfulness``，已有行为 NULL。"""
    if _has_faithfulness_column():
        return
    with op.batch_alter_table("reports") as batch:
        batch.add_column(sa.Column("faithfulness", sa.JSON(), nullable=True))


def downgrade() -> None:
    """删列。真要回退得连 ``app/models/report.py`` 的字段一起删。"""
    if not _has_faithfulness_column():
        return
    with op.batch_alter_table("reports") as batch:
        batch.drop_column("faithfulness")
