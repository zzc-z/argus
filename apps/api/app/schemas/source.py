"""资料源相关的请求/响应模型。"""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.source import SourceStatus, SourceType


class SourceCreate(BaseModel):
    """通过 URL 建源（网页）。文件上传走 multipart，不走这个模型。"""

    title: str = Field(min_length=1, max_length=500)
    url: str = Field(min_length=1, max_length=2048)
    source_type: SourceType = Field(default=SourceType.HTML)

    @field_validator("title")
    @classmethod
    def _reject_blank(cls, value: str) -> str:
        """纯空白标题要拒。

        ``min_length=1`` 只看长度，「   」过得去——列表页会显示成空条目，
        用户点进去也不知道是哪份资料。
        """
        if not value.strip():
            raise ValueError("标题不能为空白")
        return value


class SourceResponse(BaseModel):
    """资料源状态。前端队列监视器靠它显示进度。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    source_type: str
    status: str
    url: str | None = None
    size_bytes: int | None = None
    credibility_score: float
    chunk_count: int
    char_count: int
    error_message: str | None = None
    created_at: datetime
    # 有多少份**报告**引用过这份资料（同一份报告引 10 个切片仍算 1 篇）。
    # **不由 ORM relationship 提供**：那会让列表页对每行发一条 SELECT
    # （N+1），而 ``Source.chunks`` 已经因为 selectin 拖正文吃过一次亏。
    # 列表端点走 ``_citation_counts``：一条 join 把匹配行拉进 Python 去重。
    # 单用户量下这个行数没有上界（见 sources.py 的同函数注释）。
    citation_count: int = 0
    # ── 版本分组 ────────────────────────────────────────────
    #
    # 前端要区分「同一份资料的多个版本」：引用角标与资料列表都只显示
    # title，而 title 取自上传时的原名——两份同名简历的角标长得一模一样，
    # 用户点进去才发现跳到了不同的原文。
    group_id: int | None = None
    """逻辑文档组 id。None = 不参与分组（公开来源、未归组资料）。"""
    version_no: int = 1
    """组内版本号，从 1 起。"""
    is_active: bool = True
    """是否是组内生效版本。False = 归档的旧版（留档但不进默认检索）。"""
    version_label: str = ""
    """给人看的版本标记，如「第 2 版」。

    **空串 = 没有值得显示的版本信息**——两种情况：不参与分组
    （公开来源、未归组的老资料），以及它是该组的**第 1 版**。

    第 1 版不标是因为每份上传的资料都自建一个组，「组里只有自己」是
    最常见的状态。标「第 1 版」会让表格每一行都挂着一个不携带信息的
    徽章。理由见 ``app.services.grouping.version_label``。

    **由后端算好，不让前端拼**——拼法要跟「什么算一组」保持一致，
    两处各拼一次必然漂移。
    """
    auto_activate: bool = True
    """摄取成功后是否自动接管生效位。

    False = 用户手动上传的新版本，**不会**自动接管——前端要提示用户
    「要不要设为生效版」，而不是等它悄悄换掉检索内容。
    """


class SourceListResponse(BaseModel):
    """列表端点。带 total 供前端分页。"""

    items: list[SourceResponse]
    total: int


class ChunkResponse(BaseModel):
    """切片详情。只在用户点开某片时返回，避免列表页拉全文。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    chunk_index: int
    content: str
    page: int | None = None
    start_offset: int
    end_offset: int


class SourceVersionResponse(BaseModel):
    """一个版本。资料库行展开时列出的版本清单。"""

    id: int
    title: str
    source_type: str
    status: str
    version_no: int
    version_label: str
    """展示用的版本标记（如「第 2 版」）。空串 = 不标。"""
    is_active: bool
    """是否是组内生效版本。"""
    auto_activate: bool
    """摄取成功后是否自动接管生效位。

    False = 用户手动上传的新版本，**不会**自动接管——前端要提示用户
    「要不要设为生效版」，而不是等它悄悄换掉检索内容。
    """
    chunk_count: int
    created_at: datetime


class SourceVersionListResponse(BaseModel):
    """一个资料的全部版本。"""

    items: list[SourceVersionResponse]
    """按版本号升序。"""


class SourceCitationResponse(BaseModel):
    """引用了这份资料的某一篇研究。"""

    report_id: int
    question: str
    """报告的**原始提问**。

    不是「显示用的标题」——用户改过标题的报告，这里给的是提问原文。
    显示用哪个由前端决定（``title ?? question``）。
    """
    title: str | None = None
    """用户给这份报告起的名字。NULL = 没改过。

    **为什么与 ``question`` 并存**：改标题之后，别处（侧边栏、研究记录页）
    显示的是新名字，而这个列表若还只给提问原文，同一份报告在两个页面
    显示的名字就不一样了。
    """
    pages: list[int]
    """被引用的页码（PDF 页码）。空列表 = 引用来自非 PDF（网页/文本），没有页码。"""
    cite_count: int
    """这份资料在这篇报告里被引了几次。

    取 ``ReportSource.cite_count``（切片在正文里被引的次数）求和——
    与报告详情页 ``_load_citations`` 同一口径。一份报告把同一个切片
    引 5 次，这里是 5，不是 1。
    """


class SourceCitationListResponse(BaseModel):
    """引用了这份资料的全部研究。"""

    items: list[SourceCitationResponse]


__all__ = [
    "ChunkResponse",
    "SourceCitationListResponse",
    "SourceCitationResponse",
    "SourceCreate",
    "SourceListResponse",
    "SourceResponse",
    "SourceStatus",
    "SourceType",
    "SourceVersionListResponse",
    "SourceVersionResponse",
]
