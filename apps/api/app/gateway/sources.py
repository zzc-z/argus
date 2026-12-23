"""资料源路由：上传、建源、查状态。

## 摄取是异步的，不阻塞 HTTP 响应

摄取一份 50 页 PDF 要 30-60 秒（切片 → 嵌入 → 向量入库），其中嵌入是
网络往返。同步跑完再返回，用户会盯着转圈几十秒，且中途断线就白跑。

所以：端点**只建源**（毫秒级）然后立刻返回 201，前端拿 source_id 轮询
状态端点。这与 research 的 SSE 是两套机制——摄取不需要逐 token 反馈，
「正在切片 142/180」这种阶段进度轮询足够。

代价是进程重启会丢正在跑的摄取（status 停在中间态）。当前没有任务队列，
YAGNI：先这样，真需要时接 Redis + worker。

## URL 建源走同一条路

``POST /url`` 同样只建源、抓取放后台——抓一个站可能耗满 20 秒超时，
同步做等于让前端转圈 20 秒才拿到一个必然失败的 4xx。

抓取失败（超时 / 404 / 非公网地址）与摄取失败对用户是**同一种事**，
所以都写进 ``sources.error_message`` + ``status=failed``，
轮询端点不需要区分。URL 合法性也故意不在请求里校验：
放在后台让它落到 error_message，前端处理「建源失败」和「摄取失败」用同一套逻辑。
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Coroutine
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal, get_session
from app.gateway.deps import CurrentUser
from app.models import DocumentChunk, Source, SourceGroup, SourceStatus, SourceType
from app.models.report import Report, ReportSource
from app.schemas.source import (
    ChunkResponse,
    SourceCitationListResponse,
    SourceCitationResponse,
    SourceCreate,
    SourceListResponse,
    SourceResponse,
    SourceVersionListResponse,
    SourceVersionResponse,
)
from app.services import grouping, source_versions, spaces, storage
from app.services.fetcher import FetchError, fetch_for_ingest
from app.services.ingest import IngestError, ingest, mark_failed
from app.services.vectorstore import get_vector_engine

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/sources", tags=["sources"])

DbSession = Annotated[AsyncSession, Depends(get_session)]

# 扩展名 → 资料类型。映射不到就拒——猜类型会解析出乱码。
# 扩展名 → 资料类型。映射不到就拒——猜类型会解析出乱码。
#
# **`.doc` 不在表里**：那是 Word 97-2003 的二进制格式（Compound File
# Binary），与 .docx 的 OOXML 是两种东西，python-docx 读不了。给它硬塞
# 一个 parser 的结果是解析出乱码且不报错。要支持得另找方案，不在这里
# 半吊子兜住。
_EXT_TO_TYPE: dict[str, SourceType] = {
    ".pdf": SourceType.PDF,
    ".html": SourceType.HTML,
    ".htm": SourceType.HTML,
    ".txt": SourceType.TEXT,
    ".md": SourceType.TEXT,
    ".markdown": SourceType.TEXT,
    ".docx": SourceType.DOCX,
}


@router.post("", response_model=SourceResponse, status_code=status.HTTP_201_CREATED)
async def upload_source(
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File(description="PDF / DOCX / HTML / TXT / Markdown")],
) -> SourceResponse:
    """上传文件建源。立刻返回，摄取在后台跑。

    202而不是 201？不——201 准确，资源已创建且有 id。区别只在语义。
    """
    source_type = _EXT_TO_TYPE.get(_suffix(file.filename))
    if source_type is None:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            "只支持 PDF / DOCX / HTML / TXT / Markdown 文件",
        )

    payload = await file.read()
    if not payload:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "文件内容为空")

    try:
        source = await source_versions.create_source_from_upload(
            db,
            user_id=user.id,
            title=file.filename or "未命名资料",
            source_type=source_type,
            filename=file.filename or "upload",
            payload=payload,
        )
    except source_versions.DuplicateSourceError as exc:
        # 409 而不是 400：内容完全相同的文件不是「请求格式不对」，
        # 而是「这个资源已经存在」。查重只按 content_hash 且带 user_id
        # 约束——别人的同内容文件不会因此暴露（查不到就是查不到）。
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    except storage.UploadTooLarge as exc:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, str(exc)) from exc

    _schedule_ingest(source.id, payload)
    return _to_response(source)


@router.post("/url", response_model=SourceResponse, status_code=status.HTTP_201_CREATED)
async def create_from_url(
    payload: SourceCreate,
    user: CurrentUser,
    db: DbSession,
) -> SourceResponse:
    """用 URL 建源。立刻返回，抓取在后台跑。

    与 upload_source 同构：抓一个站可能要 20 秒（超时上限），不能占着 HTTP
    连接让前端转圈。URL 合法性也留给后台——让它落到 error_message 而不是
    HTTP 状态码，前端轮询时两种失败的处理动作是同一个。
    """
    source = Source(
        user_id=user.id,
        title=payload.title,
        source_type=payload.source_type,
        url=payload.url,
        status=SourceStatus.PENDING,
    )
    db.add(source)
    await db.commit()
    await db.refresh(source)
    _schedule_url_ingest(source.id, payload.url, payload.source_type)
    return _to_response(source)


@router.patch(
    "/{source_id}/activate",
    response_model=SourceResponse,
    summary="把某个版本设为生效版",
)
async def activate_source(source_id: int, user: CurrentUser, db: DbSession) -> SourceResponse:
    """把这份资料设为其所在组的**生效版本**，同组其他版本自动转归档。

    组内旧版留档但不进默认检索；用户想拿旧版当准时可以在这里切回来。
    """
    source = await _owned(db, source_id, user.id)
    try:
        await source_versions.activate(db, source)
    except source_versions.NotIndexableError as exc:
        # 409 而不是 400：不是请求格式不对，是「这个资源当前不能这么用」。
        # 资料还在，只是它没建成索引——用户重传或等摄取成功后再来。
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    await db.commit()
    await db.refresh(source)
    return _to_response(source)


@router.get("", response_model=SourceListResponse, summary="列出我的资料")
async def list_sources(user: CurrentUser, db: DbSession) -> SourceListResponse:
    sources = await Source.list_owned(db, user.id)
    # 一条 group_by 算全部资料的被引次数，而不是每行发一条 SELECT。
    # 计数口径是「引用了几份报告」而非「被引用了几次」——sources 页那一列
    # 问的是「有几篇报告用过我」，不是「出现了几次」。
    cited = await _citation_counts(db, [s.id for s in sources])
    return SourceListResponse(
        items=[
            _to_response(s).model_copy(update={"citation_count": cited.get(s.id, 0)})
            for s in sources
        ],
        total=len(sources),
    )


@router.get("/{source_id}", response_model=SourceResponse, summary="查单个资料状态")
async def read_source(source_id: int, user: CurrentUser, db: DbSession) -> SourceResponse:
    """轮询端点。前端拿它显示「正在切片 142/180」。"""
    source = await _owned(db, source_id, user.id)
    # citation_count 在这里也要算：否则同一个字段在列表端点有值、详情
    # 端点恒为 0（落到 schema 默认值），前端轮询时会看到数字自己掉回 0。
    counts = await _citation_counts(db, [source.id])
    return _to_response(source).model_copy(update={"citation_count": counts.get(source.id, 0)})


@router.get("/{source_id}/chunks", response_model=list[ChunkResponse], summary="列出切片")
async def list_chunks(
    source_id: int,
    user: CurrentUser,
    db: DbSession,
) -> list[ChunkResponse]:
    """返回切片全文。仅限资料所有者。"""
    await _owned(db, source_id, user.id)
    chunks = await DocumentChunk.list_for_source(db, source_id)
    return [ChunkResponse.model_validate(c) for c in chunks]


@router.get(
    "/{source_id}/versions",
    response_model=SourceVersionListResponse,
    summary="列出这份资料的全部版本",
)
async def list_versions(
    source_id: int,
    user: CurrentUser,
    db: DbSession,
) -> SourceVersionListResponse:
    """返回与这份资料同组的全部版本，按版本号升序。

    **未归组的资料只返回它自己**——它没有「别的版本」可列。

    组内生效版本不是自动定的：用户可以手动把旧版切回来（``activate``
    端点），所以这里如实列出每一版的 ``is_active``，前端标出来即可。

    ## 口径：列出**未建成索引**的版本

    ``pending`` / ``failed`` 的版本也在清单里——用户需要知道「我传的
    新版本还在处理中」或「上次那个失败了」。所以**不按 status 过滤**，
    只过滤 ``superseded``（那是重复上传路径作废的行，用户从没 knowingly
    上传过它）。

    但**未建成索引的版本不能设为生效版**——``activate`` 端点会返回
    409（``NotIndexableError``）。这不是清单与生效语义「不一致」，
    是两件事：清单说「有哪些版本」，激活说「哪些能生效」。

    每条都带 ``status`` 与 ``is_active``，前端据此决定显示：
    可生效的给「设为生效版」，其余显示状态（处理中 / 失败）。
    """
    source = await _owned(db, source_id, user.id)

    if source.group_id is None:
        return SourceVersionListResponse(items=[_to_version_response(source)])

    versions = (
        (
            await db.execute(
                select(Source)
                .where(
                    Source.group_id == source.group_id,
                    Source.user_id == user.id,
                    # **过滤 superseded**：那是被重复上传路径作废的行，
                    # 用户从没 knowingly 上传过它。列表页（``list_owned``）
                    # 也过滤了——两处口径必须一致，否则版本清单里会冒出
                    # 用户不认识的「幽灵版本」。
                    Source.status != SourceStatus.SUPERSEDED,
                )
                .order_by(Source.version_no)
            )
        )
        .scalars()
        .all()
    )

    return SourceVersionListResponse(items=[_to_version_response(v) for v in versions])


@router.post(
    "/{source_id}/versions",
    response_model=SourceResponse,
    status_code=status.HTTP_201_CREATED,
    summary="上传这份资料的新版本",
)
async def create_version(
    source_id: int,
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File(description="新版本文件")],
) -> SourceResponse:
    """上传一个新版本，归入**同一个组**、版本号 +1、**不自动生效**。

    ## 为什么新版本默认不生效

    用户上传的可能是「还没改完的一版」。自动顶掉生效版，那他正在检索的
    资料就换成了新内容——用户没说要换。要换他自己点「设为生效版」
    （``PATCH /{id}/activate``）。

    ## 与普通上传的区别

    普通上传（``POST /sources``）走内容相似度**猜**归组——那是「这份资料
    是不是另一个东西的改版」的问题。这里用户已经明说了「这是它的新版本」，
    所以直接归进它所在的组，不猜。

    归组判定之外的部分（查重、存盘、建行、后台摄取）复用同一套服务。

    ## 未归组的资料

    ``group_id`` 是 None 的资料没有组可归——新版本**自建一个组**，然后
    跟原资料一起放进去。不能让新版本也留 ``group_id=None``：那它跟
    原资料就是两个互不相干的独立资料，「版本」这个概念也就没了。
    """
    source = await _owned(db, source_id, user.id)

    source_type = _EXT_TO_TYPE.get(_suffix(file.filename))
    if source_type is None:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            "只支持 PDF / DOCX / HTML / TXT / Markdown 文件",
        )

    payload = await file.read()
    if not payload:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "文件内容为空")

    try:
        stored = storage.save_upload(payload, file.filename or "upload")
    except storage.UploadTooLarge as exc:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, str(exc)) from exc

    digest = grouping.content_hash(payload)
    duplicate = await grouping.find_duplicate_hash(db, user.id, digest)
    if duplicate is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "这份资料已经上传过了",
        )

    # 用户传的**就是这份资料本身的内容**（同 hash）——这不是「新版本」，
    # 是「重试这一份」（上一次摄取失败了，想再试一次）。
    #
    # 不特殊处理会让组里一个生效版都不剩：下面 ``supersede_stale_pending``
    # 会把原资料作废（它没建成索引），而新版本是 ``auto_activate=False``
    # ——永远不会接管生效位。结果这份资料一条都召不回来。
    if source.content_hash == digest:
        # 原资料还在就复用它：回到 pending 重跑摄取，不建新行。
        source.status = SourceStatus.PENDING
        source.is_active = True
        source.error_message = None
        await db.commit()
        _schedule_ingest(source.id, payload)
        return _to_response(source)

    # 同 hash 的「未建成索引」**其它**旧行作废——与普通上传同一套处理。
    # 不做这一步，用户重传同一份文件会建出两条 Source，各自切片各自索引，
    # 最后**两份都生效、都进检索池**（普通上传路径靠
    # ``create_source_from_upload`` 里的这一步挡）。
    superseded = await grouping.supersede_stale_pending(db, user.id, digest)

    # 目标组：原资料有组就归进去，没有就自建一个。
    group_id = source.group_id
    if group_id is None:
        group = SourceGroup(user_id=user.id)
        db.add(group)
        await db.flush()
        group_id = group.id
        # 原资料也放进这个组——它是这个组的第一版。
        source.group_id = group_id
        source.version_no = 1
        source.is_active = True

    # 组内版本号 = 原资料的版本号 + 1。
    #
    # **不用 `select(func.max(...))` 查**：`app/db.py` 的 SessionLocal 是
    # `autoflush=False`，上面刚改的 ``source.group_id`` 还没 flush，
    # 查出来的 max 是 None（组里只有刚改的那一条，看不见）——新版本
    # 算成 version_no=1，跟原资料撞号。
    #
    # 直接用 ``source.version_no + 1``：原资料本来就是这个组里版本号
    # 最大的（它是生效版），加一就是新版本号。
    next_version_no = source.version_no + 1

    new_source = Source(
        user_id=user.id,
        title=file.filename or source.title,
        source_type=source_type,
        storage_path=stored,
        size_bytes=len(payload),
        status=SourceStatus.PENDING,
        content_hash=digest,
        group_id=group_id,
        version_no=next_version_no,
        # **不生效**：用户要手动切。见上面的说明。
        is_active=False,
        # 摄取成功后**也不自动接管**——``grouping.activate_if_newest``
        # 会看这一列。用户上传的可能是还没改完的一版。
        auto_activate=False,
    )
    db.add(new_source)
    await db.flush()
    await spaces.copy_bindings(db, superseded, new_source.id)
    await db.commit()
    await db.refresh(new_source)

    _schedule_ingest(new_source.id, payload)
    return _to_response(new_source)


@router.get(
    "/{source_id}/citations",
    response_model=SourceCitationListResponse,
    summary="列出引用了这份资料的研究",
)
async def list_citations(
    source_id: int,
    user: CurrentUser,
    db: DbSession,
) -> SourceCitationListResponse:
    """返回引用过这份资料的研究，以及被引用的页码。

    ## 口径

    一篇报告引用同一份资料的 5 个切片，算**一篇**研究（跟列表页的
    ``citation_count`` 同一个口径）。

    ``pages`` 是被引切片的 PDF 页码，**去重后升序**。非 PDF 的资料
    （网页、纯文本）没有页码——那些切片的 ``page`` 是 null，页码列表
    为空，但研究本身照样列出。

    ## 一条 SQL 拉齐

    引用关系在 ``report_sources``（report_id + chunk_id），页码在
    ``document_chunks``。两条 join 一次拉完，在 Python 里按 report_id
    聚合——单用户的数据量下返回行数与「报告数 × 每篇切片数」同阶，
    一次拉完比 N+1 好。
    """
    await _owned(db, source_id, user.id)

    rows = (
        await db.execute(
            select(
                ReportSource.report_id,
                Report.id,
                Report.question,
                Report.title,
                ReportSource.chunk_id,
                ReportSource.cite_count,
                DocumentChunk.page,
            )
            .join(ReportSource, ReportSource.report_id == Report.id)
            .join(DocumentChunk, DocumentChunk.id == ReportSource.chunk_id)
            .where(
                DocumentChunk.source_id == source_id,
                Report.user_id == user.id,
            )
            .order_by(Report.created_at.desc())
        )
    ).all()

    by_report: dict[int, SourceCitationResponse] = {}
    for report_id, _rid, question, title, _chunk_id, cite_count, page in rows:
        entry = by_report.get(report_id)
        if entry is None:
            entry = SourceCitationResponse(
                report_id=report_id,
                question=question,
                title=title,
                pages=[],
                cite_count=0,
            )
            by_report[report_id] = entry
        # **用 ReportSource.cite_count**（这个切片在正文里被引了几次），
        # 不是切片数。一份报告把同一个切片引 5 次，引用次数是 5——
        # 报告详情页（``gateway/reports.py`` 的 ``_load_citations``）读的是
        # 同一个字段，两处口径必须一致，否则同一份数据在两个页面给出
        # 不同的数字。
        entry.cite_count += cite_count
        if page is not None and page not in entry.pages:
            entry.pages.append(page)

    for entry in by_report.values():
        entry.pages.sort()

    return SourceCitationListResponse(items=list(by_report.values()))


@router.delete("/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_source(source_id: int, user: CurrentUser, db: DbSession) -> None:
    """删除资料及其切片。

    原始文件与向量不在这里清——向量表没有外键，靠 DB 级联删不到。
    暂留给 W3 的清理任务；当前用量下孤儿向量不影响正确性（检索按
    chunk_id 回查，查不到就丢弃），但**这是个已知缺口，不是设计**。
    """
    source = await _owned(db, source_id, user.id)
    # 删掉的是组内的**生效版**时，让组里剩下的版本接管生效位。
    # 不接管的话它们会全是 is_active=False——还在库里、还能点开，
    # 但一份都召不回来（检索候选集只取生效版）。
    #
    # **先删后接管**：反过来会让组内同时存在两条 is_active=1，
    # 撞 ``ux_sources_group_active`` 部分唯一索引。删除先 flush 到库，
    # 接管的那条 UPDATE 才不会撞车。
    await spaces.hand_over_bindings(db, source)
    await db.delete(source)
    await db.flush()
    await source_versions.promote_after_delete(db, source)
    await db.commit()


# ── 内部 ───────────────────────────────────────────────────
def _to_response(source: Source) -> SourceResponse:
    """资料 → 响应。

    ``version_label`` 由后端算（``grouping.version_label`` 是唯一真源）——
    前端拼就要复制一份「什么算一组」的规则，规则一变两处就漂移。
    """
    return SourceResponse.model_validate(source).model_copy(
        update={"version_label": grouping.version_label(source.group_id, source.version_no)}
    )


def _to_version_response(source: Source) -> SourceVersionResponse:
    """版本行 → 响应。

    ``version_label`` 同样由后端算（理由见 ``_to_response``）——版本清单
    与列表页显示的标记必须一致。
    """
    return SourceVersionResponse(
        id=source.id,
        title=source.title,
        source_type=source.source_type,
        status=source.status,
        version_no=source.version_no,
        version_label=grouping.version_label(source.group_id, source.version_no),
        is_active=source.is_active,
        auto_activate=source.auto_activate,
        chunk_count=source.chunk_count,
        created_at=source.created_at,
    )


async def _citation_counts(db: AsyncSession, source_ids: list[int]) -> dict[int, int]:
    """资料 id → 被多少份报告引用。

    **按报告去重**：同一份报告引用同一资料的 5 个切片，仍算 1 篇。直接
    ``count(*)`` 会把「被引得多的资料」显示成「被很多报告提到」。

    去重放在 SQL 侧（``count(distinct report_id)`` + ``group_by``），返回
    行数与**报告数**同阶；拉全部引用行进 Python 去重会让返回行数与
    「报告数 × 每篇切片数」同阶——单用户数据量下就能差出几十倍，而
    ``read_source`` 是摄取进度轮询端点，会每秒跑两遍。

    结果只包含被引用过的资料；未出现在字典里的就是 0。
    """
    if not source_ids:
        return {}
    rows = (
        await db.execute(
            select(
                DocumentChunk.source_id,
                func.count(distinct(ReportSource.report_id)),
            )
            .join(DocumentChunk, DocumentChunk.id == ReportSource.chunk_id)
            .where(DocumentChunk.source_id.in_(source_ids))
            .group_by(DocumentChunk.source_id)
        )
    ).all()
    return dict(rows)


async def _owned(db: AsyncSession, source_id: int, user_id: int) -> Source:
    """取资料并校验归属。找不到或不是本人的，一律 404。

    刻意不区分「不存在」和「不是你的」——报 403 等于确认了这个 id 存在，
    是信息泄露。
    """
    source = await Source.find_owned(db, source_id, user_id)
    if source is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "资料不存在")
    return source


def _schedule_ingest(source_id: int, payload: bytes) -> None:
    """把摄取丢到后台跑。

    刻意**不复用**请求的 db session——它随请求结束关闭。后台任务自己开
    一个 session，否则跑到一半 session 已关，错误还很难看出来。
    """
    _spawn(_ingest_with_payload(source_id, payload))


def _schedule_url_ingest(source_id: int, url: str, source_type: str) -> None:
    """URL 建源的后台入口：先抓，再走同一条摄取管线。

    刻意复用 :func:`_ingest_with_payload` 而不是另写一份摄取逻辑——
    「抓到的字节怎么入库」与「上传的字节怎么入库」没有任何区别，
    两条路各写一遍必然漂移。
    """
    _spawn(_fetch_then_ingest(source_id, url, source_type))


async def _fetch_then_ingest(source_id: int, url: str, source_type: str) -> None:
    """抓取 → 落盘 → 摄取。

    抓到的字节要落盘，理由与上传路径一致：摄取失败（常见于没配 embedding key）
    后用户重跑时不该再依赖那个站点还在线、还返回同样的内容。
    """
    async with SessionLocal() as bg_db:
        source = await bg_db.get(Source, source_id)
        if source is None:  # pragma: no cover — 建源与后台任务之间不该被删
            logger.warning("source %s 在抓取启动前已被删除", source_id)
            return
        try:
            payload = await fetch_for_ingest(url, source_type)
        except FetchError as exc:
            # FetchError 的 message 是写给用户看的，直接落库。
            await mark_failed(bg_db, source, str(exc))
            logger.warning("source %s 抓取失败：%s", source_id, exc)
            return
        except Exception:
            # 网络栈的意外异常（DNS 抖动、连接重置）不带用户可读信息，
            # 只给一句概括——细节留在日志里。
            logger.exception("source %s 抓取时发生未预期错误", source_id)
            await mark_failed(bg_db, source, "抓取时发生内部错误")
            return

        source.storage_path = storage.save_upload(payload, f"url{_suffix_for(source_type)}")
        source.size_bytes = len(payload)
        await bg_db.commit()
        await _ingest_now(bg_db, source_id, payload)


async def _ingest_with_payload(source_id: int, payload: bytes) -> None:
    """上传路径的后台任务体。"""
    async with SessionLocal() as bg_db:
        await _ingest_now(bg_db, source_id, payload)


async def _ingest_now(db: AsyncSession, source_id: int, payload: bytes) -> None:
    """在已开好的 session 里跑摄取管线。两条入口共用。"""
    source = await db.get(Source, source_id)
    if source is None:  # pragma: no cover — 建源与后台任务之间不该被删
        logger.warning("source %s 在摄取启动前已被删除", source_id)
        return
    try:
        await ingest(db, get_vector_engine(), source, payload)
    except IngestError:
        # 详情已由 ingest 写进 sources.error_message，这里只留一行索引
        logger.warning("source %s 摄取失败（见 error_message）", source_id)
    except Exception:
        logger.exception("source %s 摄取时发生未预期错误", source_id)


def _spawn(coro: Coroutine[Any, Any, None]) -> None:
    """建后台任务并保住强引用。

    asyncio 只持弱引用，GC 可能在任务跑完前把它回收掉，症状是
    「偶尔摄取没开始，也没报错」。
    """
    task = asyncio.create_task(coro)
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)


def _suffix_for(source_type: str) -> str:
    """URL 建源落盘时的扩展名。

    只为让 storage 生成的路径可辨认；``save_upload`` 只取扩展名做净化，
    不按它选解析器（选解析器的是 sources.source_type）。
    """
    return ".pdf" if source_type == SourceType.PDF else ".html"


# 强引用集合，见 _schedule_ingest 的注释。
_BACKGROUND_TASKS: set[asyncio.Task[None]] = set()


def _suffix(filename: str | None) -> str:
    return Path(filename or "").suffix.lower()
