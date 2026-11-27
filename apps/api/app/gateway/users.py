"""当前用户相关路由。

只放「跟登录用户自己」有关的端点，不做用户列表、不做用户搜索——
那些属于 W2 的协作场景。
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.gateway.deps import CurrentUser
from app.schemas.user import MeResponse, MeUpdate

router = APIRouter(prefix="/api/v1", tags=["users"])

DbSession = Annotated[AsyncSession, Depends(get_session)]


@router.get("/me", response_model=MeResponse, summary="取当前登录用户")
async def read_me(user: CurrentUser) -> MeResponse:
    """返回当前用户资料。

    这个端点同时充当「登录状态探针」：能拿到 200 就说明 cookie 有效，
    前端不必在刷新页面后再单独调一个校验接口。
    """
    return MeResponse(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
    )


@router.patch("/me", response_model=MeResponse, summary="改自己的资料")
async def update_me(
    user: CurrentUser,
    db: DbSession,
    payload: MeUpdate,
) -> MeResponse:
    """改当前用户的展示名与头像地址。

    只改**自己**——`CurrentUser` 已经鉴权，这里不需要再查归属。

    没传的字段不动（`MeUpdate` 的字段都是 `None` 默认值，所以要区分
    「没传」与「传了 null」：用 `exclude_unset=True` 拿到实际传了哪些）。
    """
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        # 什么都没传：原样返回，别白跑一趟 UPDATE。
        return MeResponse(
            id=user.id,
            email=user.email,
            display_name=user.display_name,
            avatar_url=user.avatar_url,
        )

    # 空串 = 清空（前端清空按钮发空串）；其余照写。
    for field, value in changes.items():
        setattr(user, field, value or None)

    await db.commit()
    await db.refresh(user)

    return MeResponse(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
    )
