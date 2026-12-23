"""报告记下写正文的模型名

Revision ID: d7a1e5c20f63
Revises: c6f0a3b41d92
Create Date: 2026-12-22

可空、没有默认值，已有行填 NULL（= 当时没存，不知道是哪个模型）。

跟同链上的其它迁移一样要能处理「列已经在了」：用 ``Base.metadata.create_all``
建出来的库从一开始就有这一列。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision: str = "d7a1e5c20f63"
down_revision: str | Sequence[str] | None = "c6f0a3b41d92"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "reports"
_COLUMN = "model"


def _existing_columns() -> set[str] | None:
    """表现有的列名。表不存在时返回 None。"""
    inspector = inspect(op.get_bind())
    if _TABLE not in inspector.get_table_names():
        return None
    return {c["name"] for c in inspector.get_columns(_TABLE)}


def upgrade() -> None:
    existing = _existing_columns()
    if existing is not None and _COLUMN not in existing:
        op.add_column(_TABLE, sa.Column(_COLUMN, sa.String(length=128), nullable=True))


def downgrade() -> None:
    """删列。ORM 里的字段也要一起删，否则读写报告会报 no such column。"""
    if _COLUMN in (_existing_columns() or set()):
        with op.batch_alter_table(_TABLE) as batch:
            batch.drop_column(_COLUMN)
