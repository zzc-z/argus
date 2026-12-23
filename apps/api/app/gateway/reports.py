"""研究报告路由。

**正文不能手动改**：报告由 ``run_agent`` 在跑完时落盘（那时正文、引用、
token 用量都在手上）。这一层不提供「手动保存」或「编辑正文」，那属于
W3 的协作场景。唯一的例外是存疑句「修正」（``POST /{id}/doubts/fix``）：
用户点名一句，模型改写、复核通过才替换那一句（``services/doubt_fix.py``）。

**元数据可以改**：改名、置顶都是对**已落盘**的报告打标记，不碰正文。
"""

from datetime import UTC, datetime
from typing import Annotated, Any, cast

from anthropic import APIError
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import CursorResult, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.gateway.deps import CurrentUser
from app.models.report import Report, ReportSource
from app.models.source import DocumentChunk, Source
from app.models.space import Space
from app.schemas.report import (
    DoubtFixRequest,
    DoubtFixResponse,
    FaithfulnessV,
    ReportCitationV,
    ReportDetailV,
    ReportListResponse,
    ReportSummaryV,
    ReportUpdateRequest,
)
from app.services import spaces
from app.services.citation import EXCERPT_CHARS
from app.services.credentials import resolve_credentials
from app.services.doubt_fix import DoubtNotFixableError, DoubtNotFoundError, fix_doubt
from app.services.errors import classify_llm_error
from app.services.grouping import version_label
from app.services.llm import LLMNotConfiguredError, get_anthropic_client

router = APIRouter(prefix="/api/v1/reports", tags=["reports"])

# 与 research.py / sources.py 同款：局部声明而非放 deps。
DbSession = Annotated[AsyncSession, Depends(get_session)]

# 上限 100 是给「一次性拿完」的常见用法留的余地。真要翻更多页，
# 前端该用 limit/offset 逐页取，而不是把这个上限往上调。
MAX_PAGE_SIZE = 100

# 搜索关键词的长度上限。100 字足够定位一份报告，再长基本是误粘贴。
MAX_SEARCH_LENGTH = 100


@router.get("", response_model=ReportListResponse, summary="列出我的报告")
async def list_reports(
    user: CurrentUser,
    db: DbSession,
    *,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    q: Annotated[str | None, Query(max_length=MAX_SEARCH_LENGTH)] = None,
    pinned: bool | None = None,
    space_id: int | None = None,
) -> ReportListResponse:
    """按创建时间倒序返回报告摘要，不含正文。

    ``total`` 单独 count：``items`` 是分页后的那一段，拿 ``len(items)``
    当总数会让最后一页的页码算错。**count 与 items 用同一个 where 条件**——
    带上搜索词时，全量 count 会让页码算错（搜出 2 条却显示「共 40 条」）。

    引用数用**标量子查询**带出来，不逐行查——列表页一次渲染 20 行，
    逐行查就是 N+1 次往返。

    ## 搜索（``q``）

    对 ``title`` 与 ``question`` 做大小写不敏感的包含匹配。``title`` 为
    NULL 的行靠 ``question`` 命中——用户没改过名的那份报告照样能被搜到。

    ## 置顶（``pinned``）

    ``true`` 时只列置顶的，并按 ``pinned_at`` 倒序。``false`` 与不传同义：
    都列全部，按创建时间倒序。

    ## 空间（``space_id``）

    只列这个空间里的报告。空间不存在或不是自己的，结果就是空列表。
    """
    conditions = [Report.user_id == user.id]
    term = (q or "").strip()
    if term:
        # autoescape=True：把 % 与 _ 转义成字面量。用户搜「50%」时不该
        # 命中所有行——那是通配符，不是关键词。
        conditions.append(
            or_(
                Report.title.icontains(term, autoescape=True),
                Report.question.icontains(term, autoescape=True),
            )
        )
    if pinned:
        conditions.append(Report.pinned_at.is_not(None))

    if space_id is not None:
        conditions.append(Report.space_id == space_id)

    total = await db.scalar(select(func.count()).select_from(Report).where(*conditions))
    citation_count = (
        select(func.count())
        .select_from(ReportSource)
        .where(ReportSource.report_id == Report.id)
        .scalar_subquery()
    )
    # 置顶列表按置顶时间倒序（置顶时间相同时用创建时间兜底，保证顺序稳定）；
    # 常规列表保持创建时间倒序。
    order = (
        (Report.pinned_at.desc(), Report.created_at.desc())
        if pinned
        else (Report.created_at.desc(), Report.id.desc())
    )
    rows = (
        await db.execute(
            select(Report, citation_count.label("citation_count"))
            .where(*conditions)
            .order_by(*order)
            .limit(limit)
            .offset(offset)
        )
    ).all()
    return ReportListResponse(
        items=[
            ReportSummaryV(
                **ReportSummaryV.model_validate(report).model_dump(exclude={"citation_count"}),
                citation_count=count,
            )
            for report, count in rows
        ],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.get("/{report_id}", response_model=ReportDetailV, summary="取单份报告")
async def read_report(report_id: int, user: CurrentUser, db: DbSession) -> ReportDetailV:
    """返回报告正文与引用表。仅限报告所有者。"""
    report = await _owned(db, report_id, user.id)
    citations = await _load_citations(db, report.id)
    return ReportDetailV(
        **ReportSummaryV.model_validate(report).model_dump(exclude={"citation_count"}),
        content=report.content,
        citations=citations,
        citation_count=len(citations),
        faithfulness=(
            FaithfulnessV.model_validate(report.faithfulness)
            if report.faithfulness is not None
            else None
        ),
    )


@router.patch("/{report_id}", response_model=ReportSummaryV, summary="改报告标题或移到空间")
async def update_report(
    report_id: int,
    payload: ReportUpdateRequest,
    user: CurrentUser,
    db: DbSession,
) -> ReportSummaryV:
    """改自定义标题（传空串 = 清除，恢复显示原问题），或移到 / 移出研究空间。

    只改传了的字段。目标空间不是自己的 → 404，标题也不改。

    归属校验与 ``DELETE`` 相同：不是自己的 → 404（不区分「不存在」与
    「不是你的」，那会泄露 id 的存在性）。
    """
    report = await _owned(db, report_id, user.id)
    if "space_id" in payload.model_fields_set and payload.space_id != report.space_id:
        target = payload.space_id
        if target is not None and await Space.find_owned(db, target, user.id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "空间不存在")
        await spaces.touch(db, [sid for sid in (report.space_id, target) if sid is not None])
        report.space_id = target
    if "title" in payload.model_fields_set:
        report.title = payload.title
    await db.commit()
    return await _summary(db, report)


@router.put("/{report_id}/pin", response_model=ReportSummaryV, summary="置顶报告")
async def pin_report(report_id: int, user: CurrentUser, db: DbSession) -> ReportSummaryV:
    """置顶。幂等——已置顶时**不改**置顶时间。

    保持首次置顶时间：侧边栏按它排序，用户看到「哪份先置顶的」是稳定的。
    """
    report = await _owned(db, report_id, user.id)
    if report.pinned_at is None:
        report.pinned_at = datetime.now(UTC)
        await db.commit()
    return await _summary(db, report)


@router.delete("/{report_id}/pin", response_model=ReportSummaryV, summary="取消置顶")
async def unpin_report(report_id: int, user: CurrentUser, db: DbSession) -> ReportSummaryV:
    """取消置顶。幂等——未置顶时什么都不做，也不报错。"""
    report = await _owned(db, report_id, user.id)
    if report.pinned_at is not None:
        report.pinned_at = None
        await db.commit()
    return await _summary(db, report)


@router.delete("/{report_id}", status_code=status.HTTP_204_NO_CONTENT, summary="删除报告")
async def delete_report(report_id: int, user: CurrentUser, db: DbSession) -> None:
    """删报告。引用记录靠 CASCADE 跟着走。

    删了不影响私有资料——``report_sources`` 是从报告指向切片，
    不是切片指向报告。

    追问（``parent_report_id`` 指向这份的）**不跟着删**——外键是
    ``ON DELETE SET NULL``，它们退回成独立报告。
    """
    await db.delete(await _owned(db, report_id, user.id))
    await db.commit()


@router.post("/{report_id}/doubts/fix", response_model=DoubtFixResponse, summary="修正一句存疑")
async def fix_report_doubt(
    report_id: int, payload: DoubtFixRequest, user: CurrentUser, db: DbSession
) -> DoubtFixResponse:
    """把一处存疑所在的句子收窄到原文支撑的程度，复核通过才替换并落库。

    - 没存校验结论（旧报告）→ 409：无从知道哪句存疑
    - 结论里没有这一处 / 已对不上正文 → 404
    - 数字通道 / 表格行的 → 422：不提供修正
    - 改写期间报告被别的修正改过 → 409：不拿旧快照覆盖，用户再点一次即可（页面已是新正文）
    - 复核没过 → 200 + ``fixed=false``，正文不变
    - 模型调用失败 → 502，``detail`` 是分类后的文案（``classify_llm_error``）
    """
    report = await _owned(db, report_id, user.id)
    if report.faithfulness is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "这份报告没有保存引用校验结论")
    sources = await _load_source_texts(db, report.id)
    original_content = report.content
    try:
        credentials = await resolve_credentials(db, user.id)
        outcome = await fix_doubt(
            get_anthropic_client(credentials),
            credentials,
            content=report.content,
            faithfulness=report.faithfulness,
            sources=sources,
            footnote=payload.footnote,
            variant=payload.variant,
        )
    except DoubtNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "这一处存疑已不存在") from exc
    except DoubtNotFixableError as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "数字不一致或表格里的存疑不提供自动修正"
        ) from exc
    except (APIError, LLMNotConfiguredError) as exc:
        classified = classify_llm_error(exc)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, classified.message) from exc

    if outcome.fixed:
        # 改写要等几秒，这期间另一处修正可能已经提交：只在正文还是读到的那份时才写，
        # 否则会拿旧快照把别人的修正盖掉（每次修正都会改正文，比对正文就够）。
        # 角标编号不变（doubt_fix 校验过），report_sources.cite_count 不用重算。
        written = await db.execute(
            update(Report)
            .where(Report.id == report.id, Report.content == original_content)
            .values(content=outcome.content, faithfulness=outcome.faithfulness)
        )
        if cast("CursorResult[Any]", written).rowcount == 0:
            await db.rollback()
            raise HTTPException(status.HTTP_409_CONFLICT, "报告刚被另一处修正改过，请再点一次")
        await db.commit()
    return DoubtFixResponse(
        fixed=outcome.fixed,
        reason=outcome.reason,
        content=outcome.content,
        faithfulness=FaithfulnessV.model_validate(outcome.faithfulness),
    )


# ── 内部 ───────────────────────────────────────────────────
async def _load_source_texts(db: AsyncSession, report_id: int) -> dict[int, str]:
    """``角标号 -> 切片全文``。切片已被删的编号不在结果里。"""
    rows = await db.execute(
        select(ReportSource.n, DocumentChunk.content)
        .join(DocumentChunk, DocumentChunk.id == ReportSource.chunk_id)
        .where(ReportSource.report_id == report_id)
    )
    return dict(rows.all())


async def _summary(db: AsyncSession, report: Report) -> ReportSummaryV:
    """把一份报告转成摘要响应（含引用数）。

    引用数用**标量子查询**带出来——与列表端点同一套口径。
    """
    count = await db.scalar(
        select(func.count()).select_from(ReportSource).where(ReportSource.report_id == report.id)
    )
    return ReportSummaryV(
        **ReportSummaryV.model_validate(report).model_dump(exclude={"citation_count"}),
        citation_count=count or 0,
    )


async def _owned(db: AsyncSession, report_id: int, user_id: int) -> Report:
    """取报告并校验归属。找不到或不是本人的，一律 404。

    不区分「不存在」和「不是你的」——报 403 等于确认了这个 id 存在，
    是信息泄露。理由与 ``app/gateway/sources.py`` 的同名内部函数一致。
    """
    report = await Report.find_owned(db, report_id, user_id)
    if report is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "报告不存在")
    return report


async def _load_citations(db: AsyncSession, report_id: int) -> list[ReportCitationV]:
    """回查引用表：编号从 ``report_sources`` 取，正文与标题从切片/资料取。

    **只按 chunk_id 查，不按 report_id 连带关系取**——``Report.sources``
    是 ``lazy="raise"``，碰它就报错。批量的那条走显式查询，与
    ``app/models/source.py`` 里 Source.chunks 的处理方式一致。
    """
    rows = (
        await db.execute(
            select(
                ReportSource.n.label("n"),
                ReportSource.cite_count.label("cite_count"),
                DocumentChunk.id.label("chunk_id"),
                DocumentChunk.chunk_index.label("chunk_index"),
                DocumentChunk.page.label("page"),
                DocumentChunk.content.label("content"),
                DocumentChunk.source_id.label("source_id"),
                Source.title.label("title"),
                Source.url.label("url"),
                Source.group_id.label("group_id"),
                Source.version_no.label("version_no"),
            )
            .join(DocumentChunk, DocumentChunk.id == ReportSource.chunk_id)
            .join(Source, Source.id == DocumentChunk.source_id)
            .where(ReportSource.report_id == report_id)
            .order_by(ReportSource.n)
        )
    ).mappings()

    # 切片可能已被删（资料被删 → CASCADE 掉了 chunk → 这里就没有行）。
    # 那种情况这条引用自然不出现在列表里，而不是拿半条数据糊出去。
    #
    # **用 mappings() 按列名取**：``.all()`` 返回的 Row 是**位置**访问的
    # （row[0]），按属性名访问只有列名能对上标签时才行——而这里的 select
    # 有两个叫 ``id`` 的候选列，SQLAlchemy 会把标签去重成 ``id`` /
    # ``id_1``，属性名访问会抛 ``AttributeError: chunk_id``。
    #
    # 改成显式给每列取标签（``DocumentChunk.id.label("chunk_id")``），
    # 再用 mappings() 取——列名与业务字段名一一对应，不用解包 tuple
    # （mypy 不允许对变长 tuple 做定长解包），也不受标签去重影响。
    return [
        ReportCitationV(
            n=row["n"],
            chunk_id=row["chunk_id"],
            source_id=row["source_id"],
            chunk_index=row["chunk_index"],
            page=row["page"],
            title=row["title"],
            excerpt=_excerpt(row["content"]),
            cite_count=row["cite_count"],
            url=row["url"] or "",
            version_label=version_label(row["group_id"], row["version_no"]),
        )
        for row in rows
    ]


def _excerpt(content: str) -> str:
    """角标 tooltip 用的 120 字前缀。

    与 ``app/services/citation.py`` 的私有 ``_excerpt`` 同一套规则——
    包括末尾那个 ``…``。这里重新写一份而不是 import 私有名，是为了
    避免跨模块依赖下划线前缀的内部函数；两条规则若要改，得一起改。
    """
    if len(content) <= EXCERPT_CHARS:
        return content
    return content[:EXCERPT_CHARS] + "…"
