"""研究报告相关的响应模型。"""

from datetime import datetime
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# 自定义标题的长度上限。200 字够写一个认得出的名字，再长基本是误粘贴。
MAX_TITLE_LENGTH = 200


class ReportCitationV(BaseModel):
    """报告引用的一个切片。

    字段名与 ``apps/web/lib/api/sse.ts`` 的 ``ReferenceV`` **基本**对齐
    （``n`` / ``chunk_id`` / ``source_id`` / ``chunk_index`` / ``page`` /
    ``title`` / ``excerpt``），少一个 ``recall``——那是检索召回来源
    （'向量+BM25' / '向量' / 'BM25'），只在那次流里有意义，历史报告里
    没有对应的现场。前端复用角标渲染时要单独处理这个字段的缺失。

    ``title`` / ``excerpt`` 不在 ``report_sources`` 表里：那份 title 是
    资料名、excerpt 是切片前 120 字，都还在 ``document_chunks`` /
    ``sources`` 上。这里按 chunk_id 回查一次，避免落盘时抄一份——资料
    改名后历史报告会跟着变，那是对的。
    """

    n: int
    chunk_id: int
    source_id: int
    chunk_index: int
    page: int | None
    title: str
    excerpt: str
    cite_count: int = Field(description="该切片在这份报告里被引用了几次")
    url: str = Field(
        default="",
        description="来源 URL。只有联网搜到的公开来源有；用户上传的资料是空串。",
    )
    version_label: str = Field(
        default="",
        description="资料版本标记，如「第 2 版」。空串 = 无版本信息。",
    )
    """版本标记。

    同名资料的引用角标在页面上长得一模一样——两份都叫「张建鹏简历.pdf」
    时，用户点角标才发现跳到了不同的原文。带上版本标记才能分辨。

    空串 = 没有值得显示的版本信息（不参与分组，或它是该组的第 1 版）。
    理由见 ``app.services.grouping.version_label``。
    """


class ReportSummaryV(BaseModel):
    """报告摘要。列表页用——不含正文，避免长报告把列表撑爆。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    question: str
    session_id: str
    input_tokens: int
    output_tokens: int
    elapsed_ms: int
    created_at: datetime
    # 这份报告是否被截断。截断的报告正文不完整——通常是流程中途失败
    # 或撞到了轮次上限。列表页要标出来，否则读者会当成完整报告。
    truncated: bool = False
    # 写正文的模型名。NULL = 当时没存（加这一列之前的报告）。
    model: str | None = None
    # 用户自定义标题。NULL = 没改过，界面显示 question。
    #
    # **不会有空串**：后端把「去空白后为空」一律存成 NULL（见
    # ``ReportUpdateRequest`` 的校验器），所以只有「无标题」与「有标题」
    # 两种取值，界面不必单独判空串。
    title: str | None = None
    # 追问指向的父报告 id。NULL = 这是首轮，不是追问。
    parent_report_id: int | None = None
    # 所属研究空间的 id。NULL = 不在任何空间里。
    space_id: int | None = None
    # 置顶时间。NULL = 没置顶。
    pinned_at: datetime | None = None
    # 这份报告引用了多少个**切片**（不是资料数）。列表页要显示「N 条引用」。
    #
    # 不在 ORM 上：它要从 ``report_sources`` 数出来，而那个表与 reports
    # 是多对多。要么在列表查询里带子查询，要么多打一次查询——列表页
    # 一次要渲染 20 行，逐行查就是 N+1。
    citation_count: int = 0


class ReportUpdateRequest(BaseModel):
    """改报告标题 / 移到空间的请求体。只改传了的字段，至少要传一个。

    ## ``title`` 的语义

    - 去首尾空白后非空 → 存去空白后的字符串（1–200 字）
    - 去首尾空白后为空（传空串或全空白）→ **存 NULL**，即「清除自定义
      标题」，界面恢复显示原问题

    所以响应里的 ``title`` 只有 ``None`` 与非空字符串两种取值，不会有
    空串——前端不必单独判「空串 = 无标题」。

    ## 为什么空白要转成 NULL 而不是报 400

    前端行内编辑时，用户把名字全删掉再提交是**正常操作**，不是错误。
    报 400 会让「清掉名字」这个动作做不成，用户只能改成一个占位名。

    允许显式传 ``null``：语义与空串相同 = 清除标题。

    ## ``space_id`` 的语义

    数字 = 移到那个空间；``null`` = 移出空间。

    ## 「没传字段」与「传 null」必须区分开

    前者是没说要改什么，后者是明确要求清除——清除是破坏性动作，不该由一次
    字段漏传顺手触发。所以路由按 ``model_fields_set`` 判断要改哪些字段，
    两个都没传是 422，而不是静悄悄把用户的标题抹掉。
    """

    title: str | None = Field(
        default=None,
        description=(
            "新的标题。去首尾空白后 1–200 字；"
            "传空串或 null 或纯空白 = 清除自定义标题，恢复显示原问题。"
        ),
    )

    space_id: int | None = Field(
        default=None, description="移到哪个研究空间；null = 移出空间。不传 = 不动。"
    )

    @model_validator(mode="after")
    def _require_a_field(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("title 与 space_id 至少要传一个")
        return self

    @field_validator("title")
    @classmethod
    def _normalize(cls, value: str | None) -> str | None:
        """去首尾空白；空则转成 None；过长则报校验错。

        长度按**去空白后**的字数算——用户多敲了几个空格不该被判成超长。
        """
        if value is None:
            return None
        trimmed = value.strip()
        if not trimmed:
            return None
        if len(trimmed) > MAX_TITLE_LENGTH:
            raise ValueError(f"标题不能超过 {MAX_TITLE_LENGTH} 字")
        return trimmed


class UnsupportedItemV(BaseModel):
    """一处被判无原文支撑的角标。字段与 SSE ``faithfulness`` 帧的 ``unsupported`` 一致。"""

    footnote: int
    variant: int
    sentence: str
    reason: str
    channel: str = Field(default="llm", description="llm = 模型判定；numeric = 数字通道")


class FaithfulnessV(BaseModel):
    """引用校验结论。字段与 SSE ``faithfulness`` 帧一致（不含 ``revised_content``）。"""

    checked: int
    supported: int
    unsupported: list[UnsupportedItemV]
    missing: list[int]
    skipped: bool
    reason: str = ""


class ReportDetailV(ReportSummaryV):
    """报告详情。多了正文与引用表。"""

    content: str
    citations: list[ReportCitationV]
    faithfulness: FaithfulnessV | None = Field(
        default=None,
        description="引用校验结论。null = 当时没存（迁移前的报告、校验没跑完）——不等于全部有据",
    )


class DoubtFixRequest(BaseModel):
    """要修正的那一处存疑：``(脚注号, 变体序号)``，与 ``UnsupportedItemV`` 同一个 key。"""

    footnote: int = Field(ge=1)
    variant: int = Field(ge=0)


class DoubtFixResponse(BaseModel):
    """``fixed`` 为 False 时正文与结论都没变，``reason`` 说明为什么。"""

    fixed: bool
    reason: str = ""
    content: str
    faithfulness: FaithfulnessV


class ReportListResponse(BaseModel):
    """报告列表。``total`` 是全量计数，供前端算页码。"""

    items: list[ReportSummaryV]
    total: int
    limit: int
    offset: int


__all__ = [
    "DoubtFixRequest",
    "DoubtFixResponse",
    "FaithfulnessV",
    "ReportCitationV",
    "ReportDetailV",
    "ReportListResponse",
    "ReportSummaryV",
    "ReportUpdateRequest",
    "UnsupportedItemV",
]
