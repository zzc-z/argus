"""研究空间路由。

归属：空间、资料都必须是当前用户自己的，否则一律 404（不区分「不存在」与
「不是你的」，理由同 ``gateway/reports.py`` 的 ``_owned``）。
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import Row, Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.gateway.deps import CurrentUser
from app.models.report import Report
from app.models.source import Source
from app.models.space import Space
from app.schemas.space import (
    SpaceCreateRequest,
    SpaceDetailV,
    SpaceListResponse,
    SpaceUpdateRequest,
    SpaceV,
)
from app.services import spaces

router = APIRouter(prefix="/api/v1/spaces", tags=["spaces"])

DbSession = Annotated[AsyncSession, Depends(get_session)]

MAX_PAGE_SIZE = 100


@router.get("", response_model=SpaceListResponse, summary="列出我的研究空间")
async def list_spaces(
    user: CurrentUser,
    db: DbSession,
    *,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = MAX_PAGE_SIZE,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> SpaceListResponse:
    """最近有变动的在前。"""
    total = await db.scalar(select(func.count()).select_from(Space).where(Space.user_id == user.id))
    rows = await db.execute(
        _with_counts(user.id)
        .order_by(Space.updated_at.desc(), Space.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return SpaceListResponse(
        items=[_to_summary(row) for row in rows], total=total or 0, limit=limit, offset=offset
    )


@router.post(
    "", response_model=SpaceDetailV, status_code=status.HTTP_201_CREATED, summary="新建研究空间"
)
async def create_space(
    payload: SpaceCreateRequest, user: CurrentUser, db: DbSession
) -> SpaceDetailV:
    space = Space(user_id=user.id, **payload.model_dump())
    db.add(space)
    await db.commit()
    return await _detail(db, space.id, user.id)


@router.get("/{space_id}", response_model=SpaceDetailV, summary="取单个研究空间")
async def read_space(space_id: int, user: CurrentUser, db: DbSession) -> SpaceDetailV:
    return await _detail(db, space_id, user.id)


@router.patch("/{space_id}", response_model=SpaceDetailV, summary="改空间名称、说明或研究要求")
async def update_space(
    space_id: int, payload: SpaceUpdateRequest, user: CurrentUser, db: DbSession
) -> SpaceDetailV:
    space = await _owned(db, space_id, user.id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(space, field, value)
    await db.commit()
    return await _detail(db, space_id, user.id)


@router.delete("/{space_id}", status_code=status.HTTP_204_NO_CONTENT, summary="删除研究空间")
async def delete_space(space_id: int, user: CurrentUser, db: DbSession) -> None:
    """只解除关联：资料和报告都留着（报告的外键是 ``ON DELETE SET NULL``）。"""
    await db.delete(await _owned(db, space_id, user.id))
    await db.commit()


@router.put(
    "/{space_id}/sources/{source_id}", response_model=SpaceDetailV, summary="把资料放进空间"
)
async def add_source(
    space_id: int, source_id: int, user: CurrentUser, db: DbSession
) -> SpaceDetailV:
    """幂等。联网搜到的公开来源不是用户的资料，也按 404 处理。"""
    await _owned(db, space_id, user.id)
    await _owned_source(db, source_id, user.id)
    await spaces.bind_source(db, space_id, source_id)
    await spaces.touch(db, [space_id])
    await db.commit()
    return await _detail(db, space_id, user.id)


@router.delete(
    "/{space_id}/sources/{source_id}", response_model=SpaceDetailV, summary="把资料移出空间"
)
async def remove_source(
    space_id: int, source_id: int, user: CurrentUser, db: DbSession
) -> SpaceDetailV:
    """幂等。资料本身不受影响。"""
    await _owned(db, space_id, user.id)
    source = await _owned_source(db, source_id, user.id)
    await spaces.unbind_source(db, space_id, source)
    await spaces.touch(db, [space_id])
    await db.commit()
    return await _detail(db, space_id, user.id)


# ── 内部 ───────────────────────────────────────────────────
def _with_counts(user_id: int) -> Select[Space, int, int]:
    """空间 + 报告数 + 资料数，一条查询带出来。"""
    report_count = (
        select(func.count()).select_from(Report).where(Report.space_id == Space.id)
    ).scalar_subquery()
    source_count = (
        select(func.count())
        .select_from(Source)
        .where(
            Source.owned_clause(user_id),
            Source.is_active.is_(True),
            spaces.member_clause(Space.id),
        )
        .correlate(Space)
        .scalar_subquery()
    )
    return select(
        Space, report_count.label("report_count"), source_count.label("source_count")
    ).where(Space.user_id == user_id)


def _to_summary(row: Row[Space, int, int]) -> SpaceV:
    space, report_count, source_count = row
    return SpaceV.model_validate(space).model_copy(
        update={"report_count": report_count, "source_count": source_count}
    )


async def _detail(db: AsyncSession, space_id: int, user_id: int) -> SpaceDetailV:
    # populate_existing：touch 用批量 UPDATE 改 updated_at，会话里的旧对象不会自己更新。
    row = (
        await db.execute(
            _with_counts(user_id)
            .where(Space.id == space_id)
            .execution_options(populate_existing=True)
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "空间不存在")
    return SpaceDetailV(
        **_to_summary(row).model_dump(),
        source_ids=await spaces.active_source_ids(db, space_id, user_id),
    )


async def _owned(db: AsyncSession, space_id: int, user_id: int) -> Space:
    space = await Space.find_owned(db, space_id, user_id)
    if space is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "空间不存在")
    return space


async def _owned_source(db: AsyncSession, source_id: int, user_id: int) -> Source:
    source = await db.scalar(
        select(Source).where(Source.id == source_id, Source.owned_clause(user_id))
    )
    if source is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "资料不存在")
    return source
