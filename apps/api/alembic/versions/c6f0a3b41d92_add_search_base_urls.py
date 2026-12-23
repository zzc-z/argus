"""给 provider_credentials 补两个联网搜索服务的接口地址

Revision ID: c6f0a3b41d92
Revises: b8e1c4d7a920
Create Date: 2026-12-22

两列都可空、没有默认值，已有行填 NULL（= 用官方地址）。

跟同链上的其它迁移一样要能处理「列已经在了」：用 ``Base.metadata.create_all``
建出来的库从一开始就有这两列。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision: str = "c6f0a3b41d92"
down_revision: str | Sequence[str] | None = "b8e1c4d7a920"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "provider_credentials"
_COLUMNS = ("tavily_base_url", "firecrawl_base_url")


def _existing_columns() -> set[str] | None:
    """表现有的列名。表不存在时返回 None。"""
    inspector = inspect(op.get_bind())
    if _TABLE not in inspector.get_table_names():
        return None
    return {c["name"] for c in inspector.get_columns(_TABLE)}


def upgrade() -> None:
    existing = _existing_columns()
    if existing is None:
        return
    for name in _COLUMNS:
        if name not in existing:
            op.add_column(_TABLE, sa.Column(name, sa.String(length=512), nullable=True))


def downgrade() -> None:
    """删列。用户填过的地址会丢；ORM 里的字段也要一起删，否则读写凭据会报 no such column。"""
    existing = _existing_columns() or set()
    present = [name for name in _COLUMNS if name in existing]
    if not present:
        return
    with op.batch_alter_table(_TABLE) as batch:
        for name in present:
            batch.drop_column(name)
