"""给 reports 加三列：title（自定义标题）/ parent_report_id（追问关联）/ pinned_at（置顶）

Revision ID: a7d3b8e4f102
Revises: d5e9f2a30b81
Create Date: 2026-11-29

## 为什么需要这条迁移

「研究记录」页与侧边栏要能管理会话（docs/TODO-backend.md 的 BE-1 / BE-2 /
BE-3 / BE-8）。四件事都落在 ``reports`` 表上：

- **BE-1 改名**：用户自定义标题。问题原文往往很长，或是「原问题 + 追问：…」
  的拼接，用户需要一个自己认得出的名字。
- **BE-2 搜索**：按标题与原问题做包含匹配——搜索的前提是标题存在。
- **BE-3 追问关联**：多轮追问折成一组。现在前端只能靠问题文本里的「\n\n追问：」
  推测归组，用户改了问题文本或从别处复制问题，推测就会错。
- **BE-8 置顶**：常用的会话固定在最上面。

## 三列的语义

- ``title`` —— String(200)，可空。NULL = 没改过，界面显示 question。
  迁移**不回填**：历史报告的「标题」就是它的原问题，回填成 question 的
  副本只会多占空间，语义上没有新信息。
- ``parent_report_id`` —— 自引用外键指向 ``reports.id``，可空。
  NULL = 这是首轮，不是追问。``ON DELETE SET NULL``：父报告被删了，追问
  **不跟着删**——它是独立的一份研究记录，删掉父报告不该连带删掉用户
  已经读过的那份答案，退回成独立报告比消失掉好。
- ``pinned_at`` —— DateTime(timezone=True)，可空。NULL = 没置顶。
  用「时间」而不是布尔位：重复置顶时保留**首次**置顶的时间，侧边栏才有
  一个稳定的排序依据（布尔位做不到「保持原值」）。

## 为什么用 batch_alter_table 加外键

SQLite 不支持 ``ALTER TABLE ... ADD CONSTRAINT``，加外键只能走
「建新表 + 拷数据 + 换名」，也就是 ``batch_alter_table`` 的
``create_foreign_key``。与 ``a1b2c3d4e5f6`` 里 ``fk_sources_group_id``
同款写法。

自引用外键在 batch 模式下有个特殊处理：alembic 会让外键指向**原表名**
而不是临时表名（见 alembic 的 ``batch.py`` 里 ``_fk_is_self_referential``
分支），所以重建过程不会自相矛盾。

## 时区语义

``pinned_at`` 在 ORM 侧是 ``UtcDateTime``（impl 是 ``DateTime(timezone=True)``），
迁移与 ORM 的时区语义必须一致——写裸 DateTime 会让 Postgres 建出
``timestamp without time zone``，而 ORM 读它时按会话 TimeZone GUC 解释，
静默差一个时区偏移。理由与 ``a1b2c3d4e5f6`` 里 ``source_groups.created_at``
的注释相同。

## 两种起点都能跑

跟同链上的其它迁移一样：必须能处理「列/索引已经存在」的情况（建库时用
``Base.metadata.create_all`` 从 ORM 建表的库，列已经在了）。列存在性只能
运行时判断。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision: str = "a7d3b8e4f102"
down_revision: str | Sequence[str] | None = "d5e9f2a30b81"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# 三列与两个索引。外键约束单独处理（SQLite 上要 batch 模式）。
_COLUMNS = ("title", "parent_report_id", "pinned_at")
_INDEXES = ("ix_reports_parent_report_id", "ix_reports_pinned_at")

_FK_NAME = "fk_reports_parent_report_id"


def _existing_columns(table: str) -> set[str]:
    inspector = inspect(op.get_bind())
    if table not in inspector.get_table_names():
        return set()
    return {c["name"] for c in inspector.get_columns(table)}


def _existing_indexes(table: str) -> set[str]:
    inspector = inspect(op.get_bind())
    if table not in inspector.get_table_names():
        return set()
    return {idx["name"] for idx in inspector.get_indexes(table)}


def _has_columns() -> bool:
    """三列是否都已存在。

    全新库：从 ORM 建表（``create_all``）→ 列已存在 → 不该再加一次。
    迁移链上的库：``c3d9e1f27a04`` 建表时没这三列 → 得补上。
    """
    existing = _existing_columns("reports")
    return all(col in existing for col in _COLUMNS)


def _parent_fk_name() -> str | None:
    """指向 ``reports.id`` 的自引用外键的约束名，没有则 None。

    漂移库可能已经有列（从 ORM 建表），但外键名与本迁移声明的名字不同
    ——ORM 侧的外键是**匿名**的（SQLAlchemy 不给 ``ForeignKey`` 命名，
    建出来的约束名由 SQLite 自己生成，可能是 None）。所以这里按
    「有没有指向 reports.id 的外键」判断，而不是按名字。
    """
    inspector = inspect(op.get_bind())
    if "reports" not in inspector.get_table_names():
        return None
    for fk in inspector.get_foreign_keys("reports"):
        if fk.get("referred_table") == "reports" and fk.get("constrained_columns") == [
            "parent_report_id"
        ]:
            name = fk.get("name")
            return str(name) if name else None
    return None


def _has_foreign_key() -> bool:
    """自引用外键是否已存在。"""
    inspector = inspect(op.get_bind())
    if "reports" not in inspector.get_table_names():
        return False
    return any(
        fk.get("referred_table") == "reports" and fk.get("constrained_columns") == [
            "parent_report_id"
        ]
        for fk in inspector.get_foreign_keys("reports")
    )


def upgrade() -> None:
    """给 reports 加三列、两个索引与自引用外键。"""
    if not _has_columns():
        existing = _existing_columns("reports")
        with op.batch_alter_table("reports") as batch:
            if "title" not in existing:
                batch.add_column(sa.Column("title", sa.String(length=200), nullable=True))
            if "parent_report_id" not in existing:
                batch.add_column(sa.Column("parent_report_id", sa.Integer(), nullable=True))
            if "pinned_at" not in existing:
                batch.add_column(
                    sa.Column(
                        "pinned_at",
                        sa.DateTime(timezone=True),
                        nullable=True,
                    )
                )

    # 外键单独加：batch_alter_table 重建表时加外键会让 SQLite 走
    # 「建新表 + 拷数据 + 换名」。
    if not _has_foreign_key():
        with op.batch_alter_table("reports") as batch:
            batch.create_foreign_key(
                _FK_NAME,
                "reports",
                ["parent_report_id"],
                ["id"],
                ondelete="SET NULL",
            )

    indexes = _existing_indexes("reports")
    if "ix_reports_parent_report_id" not in indexes:
        op.create_index("ix_reports_parent_report_id", "reports", ["parent_report_id"])
    if "ix_reports_pinned_at" not in indexes:
        op.create_index("ix_reports_pinned_at", "reports", ["pinned_at"])


def downgrade() -> None:
    """删索引、外键与三列。

    降级后 ORM 里仍有这些字段——模型与 schema 会不一致，读写报告时报
    ``no such column``。所以真要回退，得连 ``app/models/report.py`` 的
    字段一起删（那是代码改动，不是迁移能做的）。
    """
    indexes = _existing_indexes("reports")
    for name in _INDEXES:
        if name in indexes:
            op.drop_index(name, table_name="reports")

    fk_name = _parent_fk_name()
    if fk_name is not None:
        with op.batch_alter_table("reports") as batch:
            batch.drop_constraint(fk_name, type_="foreignkey")

    if _has_columns():
        with op.batch_alter_table("reports") as batch:
            for col in ("pinned_at", "parent_report_id", "title"):
                batch.drop_column(col)
