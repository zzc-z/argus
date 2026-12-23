"""研究空间的请求 / 响应模型。"""

from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models.space import MAX_SPACE_NAME_LENGTH

MAX_DESCRIPTION_LENGTH = 500
MAX_INSTRUCTIONS_LENGTH = 2000

# 长度都按去首尾空白之后算，与报告标题一致。
SpaceName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_SPACE_NAME_LENGTH),
]
SpaceDescription = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=MAX_DESCRIPTION_LENGTH)
]
SpaceInstructions = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=MAX_INSTRUCTIONS_LENGTH)
]


class SpaceCreateRequest(BaseModel):
    """新建空间。"""

    name: SpaceName
    description: SpaceDescription = ""
    instructions: SpaceInstructions = Field(
        default="", description="研究要求：在这个空间里提问时，写报告要遵守的写法"
    )


class SpaceUpdateRequest(BaseModel):
    """改空间。只改传了的字段，没传的不动。

    默认值只表示「没传」，不会写进库（路由用 ``exclude_unset`` 取值）；
    类型不含 None，所以传 ``null`` 是 422 而不是清空。
    """

    name: SpaceName = ""
    description: SpaceDescription = ""
    instructions: SpaceInstructions = ""


class SpaceV(BaseModel):
    """空间摘要。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    instructions: str
    created_at: datetime
    updated_at: datetime
    report_count: int = 0
    source_count: int = Field(default=0, description="资料份数，同一份资料的多个版本算一份")


class SpaceDetailV(SpaceV):
    """空间详情。报告另走 ``GET /api/v1/reports?space_id=``（要分页）。"""

    source_ids: list[int] = Field(description="空间里的资料，取每份的当前生效版")


class SpaceListResponse(BaseModel):
    items: list[SpaceV]
    total: int
    limit: int
    offset: int
