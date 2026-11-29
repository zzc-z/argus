"""给 provider_credentials 补 firecrawl_api_key 列（第二个联网搜索 provider）

Revision ID: d5e9f2a30b81
Revises: b2c3d4e5f6a7
Create Date: 2026-11-29

## 为什么需要这条迁移

联网搜索原先只有 Tavily 一个 provider。现在有三条路：

1. Tavily（原有，行为不变）
2. Firecrawl（新增）—— 能顺带抓全文，news 结果带发布日期
3. 模型自带搜索（Anthropic 服务端 web_search）—— 兜底，不需要 key

Firecrawl 的 key 与 Tavily 同级：存在 ``provider_credentials`` 表里，
按 ``user_id`` 分行。

## 加列的兼容性

``firecrawl_api_key`` 在 ORM 里是**可空**的（``Mapped[str | None]``），
没有 ``default`` 也没有 ``server_default``。

可空列在 SQLite 上可以直接 ``ALTER TABLE ... ADD COLUMN``——不涉及
NOT NULL 的默认值问题，所以**不需要** ``batch_alter_table``。

## 两种起点都能跑

跟同链上的其它迁移一样：必须能处理「表已经有这一列」的情况
（建库时用 ``Base.metadata.create_all`` 从 ORM 建表的库，列已经在了）。
列存在性只能运行时判断。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision: str = "d5e9f2a30b81"
down_revision: str | Sequence[str] | None = "b2c3d4e5f6a7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _has_firecrawl_column() -> bool:
    """``provider_credentials`` 表当前有没有 ``firecrawl_api_key`` 列。

    两种起点：

    - 全新库：从 ORM 建表（``create_all``）→ 列已存在 → 不该再加一次
    - 迁移链上的库：建表时没这列 → 得补上
    """
    inspector = inspect(op.get_bind())
    if "provider_credentials" not in inspector.get_table_names():
        return False
    return "firecrawl_api_key" in {
        c["name"] for c in inspector.get_columns("provider_credentials")
    }


def upgrade() -> None:
    """加一列 ``firecrawl_api_key``（可空，已有行填 NULL）。"""
    if _has_firecrawl_column():
        return

    op.add_column(
        "provider_credentials",
        sa.Column("firecrawl_api_key", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    """删列。

    降级后 ORM 里仍有 ``firecrawl_api_key`` 字段——模型与 schema 会不一致，
    读写凭据时报 ``no such column``。所以真要回退，得连
    ``app/models/credentials.py`` 的字段一起删（那是代码改动，不是迁移能
    做的）。
    """
    if not _has_firecrawl_column():
        return

    with op.batch_alter_table("provider_credentials") as batch:
        batch.drop_column("firecrawl_api_key")
