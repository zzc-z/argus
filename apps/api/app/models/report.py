"""研究报告及其引用到的资料。

一张研究跑完后落盘，便于「历史报告」列表与「这份报告引用了哪些私有资料」
的反查。关系存在 ``report_sources`` 而不是 ``Report.sources``：

    reports
      └ report_sources   报告 ↔ 被引用的切片
             └ sources

## 为什么引用要落到 chunk 而不是只记 source

**为了让 ``n`` 有地方存。** 报告正文里写死了 ``[1]``、``[2]`` 这样的角标，
读者点角标要能落到具体切片；只存 ``(report_id, source_id)`` 的话，
角标 1 和角标 2 会指向同一份资料、无法区分。

**不是为了 sources 页那个「关联报告 N 篇」计数**——那个数按**报告去重**，
存 chunk 级和存 source 级算出来完全一样（一份报告引同一资料的 5 个切片，
两种存法都是 1 篇）。所以那条列并不构成「必须存 chunk」的理由。

``cite_count`` 是这个 chunk 上的角标在正文里出现的次数（由
``citation.count_citation_markers`` 数 `[n]` 得到）。详情页当前按 ``n``
排序展示，不按它排；它是给「这条引用有多重要」留的口子，不参与上面那个
「N 篇」的去重。

向量与切片正文都不在这里——见 ``app/models/source.py`` 顶部的说明。
"""

from datetime import datetime
from typing import Self

from sqlalchemy import JSON, Boolean, ForeignKey, Index, Integer, String, Text, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, UtcDateTime


class Report(Base):
    """一次研究跑完产出的报告。"""

    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    # 提问原文。正文只是答案，问句往往才是这份报告的标题。
    question: Mapped[str] = mapped_column(Text, nullable=False)
    # 模型产出的最终正文。
    content: Mapped[str] = mapped_column(Text, nullable=False)
    # 与 DoneEvent.session_id 同源——一次 SSE 流对应一条 reports 记录。
    session_id: Mapped[str] = mapped_column(String(64), nullable=False)

    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    elapsed_ms: Mapped[int] = mapped_column(Integer, default=0)

    # 这份报告的**正文**是不是被截断了。
    #
    # **为什么要有这一列**：``DoneEvent`` 带 ``truncated``，但它只活在
    # SSE 帧里。崩溃落盘的报告（正文已生成但流程中途失败）在历史列表里
    # 和完整报告长得一模一样——读者会以为这份报告是完整的。
    #
    # 只表示「正文少了」：响应被 max_tokens 切断、研究被取消。
    # **轮数用尽不算**——那种情况下模型被强制收尾，写出的是完整答案，
    # 只是没有继续检索（2026-12-08 实测：10 份报告里 4 份被误标）。
    #
    # 默认 False：迁移前落盘的旧报告都当完整报告处理（它们确实是正常
    # 跑完的）。
    truncated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # 写正文的模型名（请求里发的那个）。NULL = 当时没存（迁移前的报告）。
    model: Mapped[str | None] = mapped_column(String(128))

    # 引用校验结论（``FaithfulnessEvent`` 的字段：checked / supported /
    # unsupported / missing / skipped / reason）。
    #
    # **为什么要落库**：结论原来只活在 SSE 帧和 run 注册表的内存缓冲里
    # （30 分钟 TTL）。过期或服务重启后再打开这份报告，存疑标记全部消失——
    # 正文里的问题句还在，只是没人告诉用户了（2026-12-09 用户反馈）。
    #
    # NULL = 当时没存（迁移前的报告、校验还没跑完就被取消）。前端要把它和
    # 「全部有据」区分开。校验在 done 之后才跑，所以是落盘后**回写**这一列。
    faithfulness: Mapped[dict[str, object] | None] = mapped_column(JSON)

    # 用户自定义的标题。NULL = 没改过，界面显示 question。
    #
    # 为什么单独一列而不是复用 question：question 是提问原文，是**事实**；
    # 标题是用户起的别名。改标题不该改掉用户当初问的是什么。
    title: Mapped[str | None] = mapped_column(String(200))

    # 追问指向的父报告。NULL = 这是首轮。
    #
    # ON DELETE SET NULL：父报告被删了，追问**不跟着删**——它是独立的一份
    # 研究记录，删掉父报告不该连带删掉用户已经读过的那份答案。退回成
    # 「独立报告」比消失掉好。
    parent_report_id: Mapped[int | None] = mapped_column(
        ForeignKey("reports.id", ondelete="SET NULL")
    )

    # 置顶时间。NULL = 没置顶。
    #
    # 用「时间」而不是布尔位：重复置顶时保留**首次**置顶的时间，侧边栏
    # 才有一个稳定的排序依据（布尔位做不到「保持原值」）。
    pinned_at: Mapped[datetime | None] = mapped_column(UtcDateTime())

    # 所属的研究空间。NULL = 不在任何空间里。删空间只解除关联，报告留着。
    space_id: Mapped[int | None] = mapped_column(ForeignKey("spaces.id", ondelete="SET NULL"))

    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime(),
        server_default=func.now(),
    )

    # 父侧一律 lazy="raise"：列表页只读 question/content，不需要连带拉出
    # 引用关系（那是 sources 页要的，且要走 ReportSource 的显式查询）。
    # 理由同 app/models/source.py 里 Source.chunks 的注释。
    sources: Mapped[list["ReportSource"]] = relationship(
        back_populates="report",
        cascade="all, delete-orphan",
        lazy="raise",
    )

    __table_args__ = (
        Index("ix_reports_user_id", "user_id"),
        # 同一 session 只能有一份报告。真正的约束是「一次研究一条」，
        # 而 session_id 由 run_agent 内部现生成 uuid4，重放请求必然拿到
        # 新 id——所以这条索引当前拦不住任何真实场景。它保留是因为
        # 「同一 session 只落一条」本来就是不变式，写进 schema 比留给
        # 代码里的自觉可靠；真要改成「重放复用同一个 session」时它立刻生效。
        Index("ux_reports_session_id", "session_id", unique=True),
        # 追问链要按父报告取子报告（侧边栏折组），不能每次全表扫。
        Index("ix_reports_parent_report_id", "parent_report_id"),
        # 空间页按空间取报告、数报告。
        Index("ix_reports_space_id", "space_id"),
        # 置顶列表要按置顶时间倒序取前 N 条。
        Index("ix_reports_pinned_at", "pinned_at"),
    )

    @classmethod
    async def find_owned(cls, session: AsyncSession, report_id: int, user_id: int) -> Self | None:
        """按 id 查报告，**并校验归属**。

        user_id 不可省，理由与 ``Source.find_owned`` 相同：只按 id 查等于
        没有鉴权，别人的 report_id 照样能读。
        """
        stmt = select(cls).where(cls.id == report_id, cls.user_id == user_id)
        return await session.scalar(stmt)


class ReportSource(Base):
    """报告引用到的一个切片。"""

    __tablename__ = "report_sources"

    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"),
        primary_key=True,
    )
    chunk_id: Mapped[int] = mapped_column(
        ForeignKey("document_chunks.id", ondelete="CASCADE"),
        primary_key=True,
    )
    # 角标编号。正文里写死了 `[n]`，不存它就没法把角标还原成切片——
    # 报告详情页会拿到一串点不开的编号。
    #
    # 可由 chunk_id 唯一确定：`ReferenceTable.register` 对同一个 chunk
    # 复用原号（见 citation.py 的 register docstring），所以一个 chunk
    # 在一次研究里只会分到一个 n。
    n: Mapped[int] = mapped_column(Integer, nullable=False)
    # 该切片在这份报告里被引用了几次。同一 chunk 被多句引用时计数 > 1——
    # 所以复合主键是 (report_id, chunk_id) 而不是再加 source_id。
    cite_count: Mapped[int] = mapped_column(Integer, default=1)

    report: Mapped[Report] = relationship(back_populates="sources", lazy="raise")

    __table_args__ = (Index("ix_report_sources_chunk_id", "chunk_id"),)
