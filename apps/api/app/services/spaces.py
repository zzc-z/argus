"""研究空间的查询与绑定规则。

## 绑定跟着版本组走

``space_sources`` 只记一行资料，而一份资料可以有多个版本、同时只有一个生效。
若按绑定的那一行直接过滤，用户上传新版后空间里就搜不到这份资料了——旧版已归档，
新版没绑过。所以「在不在空间里」按版本组判断：组里任一版本绑过，整组都算在内，
再由 ``is_active`` 挑出生效的那一版。
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import ColumnElement, delete, insert, literal, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute, aliased

from app.models.source import Source, SourceStatus
from app.models.space import Space, SpaceSource


@dataclass(frozen=True, slots=True)
class ResearchScope:
    """一次研究的范围。默认 = 全部资料 + 公开网络。"""

    space_id: int | None = None
    instructions: str = ""
    """空间的研究要求。提问那一刻的快照，研究途中改了空间不影响这一轮。"""
    web: bool = True


def member_clause(space_id: int | InstrumentedAttribute[int]) -> ColumnElement[bool]:
    """「这行 ``Source`` 属于该空间」的条件。只管成员关系，归属和生效版由调用方另加。"""
    bound = aliased(Source)
    return (
        select(SpaceSource.source_id)
        .join(bound, bound.id == SpaceSource.source_id)
        .where(
            SpaceSource.space_id == space_id,
            # group_id 为 NULL 时第二个条件不成立，未归组的资料只按 id 匹配。
            or_(bound.id == Source.id, bound.group_id == Source.group_id),
        )
        .correlate(Source, Space)
        .exists()
    )


async def active_source_ids(db: AsyncSession, space_id: int, user_id: int) -> list[int]:
    """空间里可检索的资料：成员里的生效版本。"""
    stmt = (
        select(Source.id)
        .where(Source.owned_clause(user_id), Source.is_active.is_(True), member_clause(space_id))
        .order_by(Source.created_at.desc(), Source.id.desc())
    )
    return list(await db.scalars(stmt))


async def bind_source(db: AsyncSession, space_id: int, source_id: int) -> None:
    """把资料放进空间。已在里面（含同组的别的版本）则不动。

    判断与写入在同一条语句里：先查后插的话，连点两次会撞主键报 500。
    """
    await db.execute(
        insert(SpaceSource).from_select(
            ["space_id", "source_id"],
            select(literal(space_id), Source.id).where(
                Source.id == source_id, ~member_clause(space_id)
            ),
        )
    )


async def unbind_source(db: AsyncSession, space_id: int, source: Source) -> None:
    """把资料移出空间，连同组的其它版本——只解掉一版的话，整组仍算在空间里。"""
    versions = [source.id]
    if source.group_id is not None:
        versions = list(
            await db.scalars(select(Source.id).where(Source.group_id == source.group_id))
        )
    await db.execute(
        delete(SpaceSource).where(
            SpaceSource.space_id == space_id, SpaceSource.source_id.in_(versions)
        )
    )


async def hand_over_bindings(db: AsyncSession, source: Source) -> None:
    """删除一个版本**之前**调用：把它的空间绑定交给同组的另一个版本。

    绑定行会随资料级联删除。不交接的话，删掉当初绑的那个旧版后，仍在用的新版
    也跟着从空间里消失。
    """
    if source.group_id is None:
        return
    heir = await db.scalar(
        select(Source.id)
        .where(
            Source.group_id == source.group_id,
            Source.id != source.id,
            Source.status != SourceStatus.SUPERSEDED,
        )
        .order_by(Source.version_no.desc())
        .limit(1)
    )
    if heir is None:
        return
    already = select(SpaceSource.space_id).where(SpaceSource.source_id == heir)
    await db.execute(
        update(SpaceSource)
        .where(SpaceSource.source_id == source.id, SpaceSource.space_id.not_in(already))
        .values(source_id=heir)
    )


async def copy_bindings(db: AsyncSession, from_ids: list[int], to_id: int) -> None:
    """重传顶掉了没处理成功的旧行时调用：让新行进入旧行所在的空间。

    ``to_id`` 必须是刚建的行（还没有任何绑定）。旧行的绑定留着不删：它可能和
    仍在用的版本同组，删掉会让那一版从空间里消失。
    """
    if not from_ids:
        return
    await db.execute(
        insert(SpaceSource).from_select(
            ["space_id", "source_id"],
            select(SpaceSource.space_id, literal(to_id))
            .where(SpaceSource.source_id.in_(from_ids))
            .distinct(),
        )
    )


async def touch(db: AsyncSession, space_ids: Iterable[int]) -> None:
    """空间的内容变了，更新它们的 ``updated_at``。"""
    await db.execute(
        update(Space).where(Space.id.in_(list(space_ids))).values(updated_at=datetime.now(UTC))
    )
