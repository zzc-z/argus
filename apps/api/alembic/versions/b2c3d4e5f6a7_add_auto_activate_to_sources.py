"""给 sources 补 auto_activate 列（摄取成功后是否自动接管生效位）

Revision ID: b2c3d4e5f6a7
Revises: c3e8f1a92b47
Create Date: 2026-11-28

## 为什么需要这条迁移

用户在资料库里**手动上传某个资料的新版本**（``POST /sources/{id}/versions``）
时，新版本不该自动接管生效位——用户上传的可能是「还没改完的一版」，
静默把检索池切过去等于换掉他正在依赖的内容。

但摄取路径（``app/services/ingest.py`` 的 ``activate_if_newest``）会在
索引成功后**无条件**把最新版本设为生效版。要挡住它，得有一个列说
「这一份不自动接管」。

## 加列的兼容性

``auto_activate`` 在 ORM 里是 ``nullable=False``、``default=True``。
**Python 层的 default 不是 server_default**——``ALTER TABLE ... ADD
COLUMN ... NOT NULL`` 在 SQLite 上要求列有 server_default 或表为空。

所以显式给 ``server_default=sa.true()``：已有行被填成 True，即
「迁移前上传的资料都按原来的行为自动生效」。这是对的——这条列只
影响手动上传新版本这条路径。

用 ``batch_alter_table`` 是为了 SQLite——它走「重建表」而不是
``ALTER TABLE``，能把 NOT NULL + default 一次做对。

## 两种起点都能跑

跟 ``e5f2a8c41b09`` 一样：迁移必须能处理「表已经有这一列」的情况
（建库时用 ``Base.metadata.create_all`` 从 ORM 建表的库，列已经在了）。
列存在性只能运行时判断。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision: str = "b2c3d4e5f6a7"
down_revision: str | Sequence[str] | None = "c3e8f1a92b47"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _has_auto_activate_column() -> bool:
    """``sources`` 表当前有没有 ``auto_activate`` 列。

    两种起点：

    - 全新库：从 ORM 建表（``create_all``）→ 列已存在 → 不该再加一次
    - 迁移链上的库：建表时没这列 → 得补上
    """
    inspector = inspect(op.get_bind())
    if "sources" not in inspector.get_table_names():
        return False
    return "auto_activate" in {c["name"] for c in inspector.get_columns("sources")}


def upgrade() -> None:
    """加一列 ``auto_activate``，已有行填 True。"""
    if _has_auto_activate_column():
        return

    with op.batch_alter_table("sources") as batch:
        batch.add_column(
            sa.Column(
                "auto_activate",
                sa.Boolean(),
                nullable=False,
                server_default=sa.true(),
            )
        )


def downgrade() -> None:
    """删列。

    降级后 ORM 里仍有 ``auto_activate`` 字段——模型与 schema 会不一致，
    读写资料时报 ``no such column``。所以真要回退，得连
    ``app/models/source.py`` 的字段一起删（那是代码改动，不是迁移能
    做的）。
    """
    if not _has_auto_activate_column():
        return

    with op.batch_alter_table("sources") as batch:
        batch.drop_column("auto_activate")
