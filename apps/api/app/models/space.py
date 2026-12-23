"""研究空间：一个课题的研究、资料与研究要求放在一起。

    spaces
      ├ space_sources   空间 ↔ 资料（多对多）
      └ reports.space_id   一份报告至多属于一个空间

空间只记关联：删空间不删资料，也不删报告。
"""

from datetime import datetime
from typing import Self

from sqlalchemy import ForeignKey, Index, String, Text, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UtcDateTime

MAX_SPACE_NAME_LENGTH = 60


class Space(Base):
    """一个研究空间。"""

    __tablename__ = "spaces"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(MAX_SPACE_NAME_LENGTH), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    # 研究要求：在这个空间里提问时拼进写作提示。
    instructions: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime(), server_default=func.now())
    # 空间里的资料、报告变动也会更新它（见 ``services/spaces.touch``），列表按它排序。
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime(), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (Index("ix_spaces_user_id", "user_id"),)

    @classmethod
    async def find_owned(cls, session: AsyncSession, space_id: int, user_id: int) -> Self | None:
        """按 id 查空间，**并校验归属**。理由与 ``Source.find_owned`` 相同。"""
        return await session.scalar(select(cls).where(cls.id == space_id, cls.user_id == user_id))


class SpaceSource(Base):
    """空间里的一份资料。

    资料有多个版本时只绑其中一行，检索时按版本组换成当前生效版
    （见 ``services/spaces.member_clause``）。
    """

    __tablename__ = "space_sources"

    space_id: Mapped[int] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"), primary_key=True
    )
    source_id: Mapped[int] = mapped_column(
        ForeignKey("sources.id", ondelete="CASCADE"), primary_key=True
    )

    __table_args__ = (Index("ix_space_sources_source_id", "source_id"),)
