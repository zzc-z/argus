"""摄取编排：把一份原始资料走完「解析 → 切片 → 嵌入 → 落库」。

对应 prd/rag-pipeline.md §3.2。流程有两条硬约束：

## 1. 状态必须逐段落库，不能最后一次性更新

前端 add-sources 页面有队列监视器，要显示「正在切片 142/180」这类进度。
状态存在内存里的话，页面一刷新就没了。所以每进入一个阶段就commit 一次——
多几次写换来可观测的进度，值得。

## 2. 失败要留在库里，不能只抛异常

解析失败、嵌入服务挂掉，用户得能在页面上看到「这份资料失败了，原因是 X」
并重传。异常只走内存的话，用户只看到请求超时就结束了，无从重试。
所以 :func:`ingest` 捕获异常后把 ``status=failed`` + ``error_message``
写回库，再把异常抛给调用方（HTTP 层据此返回 500）。

## 事务边界

解析和切片是纯 CPU 计算，不碰库——不占着 DB 连接。
只有「写状态」和「写结果」才开事务，且两者之间会发网络请求（嵌入），
所以嵌入安排在事务之外，避免长时间持有连接。
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import DocumentChunk, Source, SourceStatus, SourceType
from app.services import bm25, grouping
from app.services.chunker import Chunk, ChunkingError, TextChunker
from app.services.credentials import resolve_credentials
from app.services.embedder import EmbeddingError, embed_or_none
from app.services.errors import classify_embedding_error
from app.services.parser import (
    DocxParser,
    HtmlParser,
    ParsedBlock,
    ParseError,
    Parser,
    PdfParser,
    TextParser,
)
from app.services.vectorstore import ensure_vector_table, upsert_embeddings

logger = logging.getLogger(__name__)

# 来源类型 → 解析器。加新格式只改这一处。
_PARSERS: dict[str, Parser] = {
    SourceType.PDF: PdfParser(),
    SourceType.HTML: HtmlParser(),
    SourceType.TEXT: TextParser(),
    SourceType.DOCX: DocxParser(),
}

# ── 启动时回收卡住的摄取 ───────────────────────────────────────

STUCK_INGEST_TIMEOUT = timedelta(minutes=30)
"""中间态资料多久没更新就算「卡住」。

## 为什么是 30 分钟

一份资料的摄取正常几分钟就跑完：解析与切片是纯 CPU（一份 50 页 PDF
实测秒级），嵌入是一次网络往返。30 分钟远超这个量级——到这里基本只剩
两种可能：进程被杀了（部署重启、OOM、开发时的 ``--reload``），或者那次
任务真的卡死。

## 为什么不能更小

取 10 分钟之类会误杀「慢但正常」的资料：用户刚上传一个大 PDF，正看着
进度条，它被标成失败并清掉切片——比卡住更糟，因为用户什么都没做错。
前端资料库页的轮询上限是 10 分钟（``library/page.tsx`` 的
``LIST_POLL_MAX_MS``），那是**前端兜底**，不代表后端该在那个量级动手。
"""

STUCK_INGEST_MESSAGE = "处理被中断，请重新上传"
"""回收后写进 ``error_message`` 的文案。

用户看到的是「失败了，重传」——不是内部术语（没有「孤儿索引」「中间态」
这类词）。与 ``mark_failed`` 写给用户看的 message 同一口径。
"""

# 停在这些状态 = 摄取还没跑完。它们都是中间态，没有一个是终态。
#
# ``superseded`` 不在其中：那是重复上传路径作废的行（见 SourceStatus 的
# docstring），它不是「卡住」，是「本来就不该存在」。
_STUCK_STATUSES = (
    SourceStatus.PENDING,
    SourceStatus.PARSING,
    SourceStatus.CHUNKING,
    SourceStatus.EMBEDDING,
)


class IngestError(Exception):
    """摄取失败。message 是给用户看的，不能含内部细节。"""


def parser_for(source_type: str) -> Parser:
    """按资料类型取解析器。未知类型要报出来，不能退化成纯文本硬解。"""
    try:
        return _PARSERS[source_type]
    except KeyError:
        raise IngestError(f"暂不支持的资料类型：{source_type}") from None


async def ingest(
    db: AsyncSession,
    vec_engine: AsyncEngine,
    source: Source,
    payload: bytes,
    chunker: TextChunker | None = None,
) -> Source:
    """跑完整条摄取管线。返回更新后的 source。

    ``source`` 必须已经在库里且属于调用方（调用方负责校验）。
    无论成功失败都会更新它的 status——成功是 ``indexed``，
    失败是 ``failed`` + error_message。

    嵌入用的凭据从 ``source.user_id`` 解析——每个用户配自己的嵌入服务，
    所以摄取时用的是**资料所有者**的那把 key，不是部署的默认那把。
    ``source`` 已被调用方校验过归属（见 ``sources.py`` 的 ``_owned``），
    所以这里的 ``user_id`` 是可信的。

    ## 凭据解析在 ``try`` **里面**

    它是一次 DB 查询，理论上会失败（连接断了、库锁了）。放在 ``try``
    外面的话，异常会绕过 ``mark_failed`` 直接冒到网关层——而网关层
    那个宽兜底只记日志，不写 ``error_message``。于是这份资料永远停在
    ``pending``，用户看到「一直在处理中」，且没有任何错误提示。
    """
    chunker = chunker or TextChunker()

    try:
        credentials = await resolve_credentials(db, source.user_id)

        # 解析与切片是纯 CPU 的同步调用，必须挪出事件循环线程。
        # 不用 run_in_executor 的后果不是「慢一点」：摄取由
        # `_schedule_ingest` 用 `asyncio.create_task` 起，跑在 API 进程的事件
        # 循环里，一份大 PDF 能让**整个进程的所有 HTTP 请求停摆**到解析结束。
        # 实测 8000 段 docx 展开 0.7MB XML，秒级。
        #
        # 每一步**开始前**提交阶段名：前端轮询显示的是「正在做」的那步。
        # 做完才提交的话，界面整体慢一拍（解析时还显示「排队」）。
        await _set_status(db, source, SourceStatus.PARSING)
        blocks = await asyncio.to_thread(_parse, source, payload)

        await _set_status(db, source, SourceStatus.CHUNKING, char_count=_total_chars(blocks))
        chunks = await asyncio.to_thread(chunker.chunk_blocks, blocks)

        await _set_status(db, source, SourceStatus.EMBEDDING, chunk_count=len(chunks))
        vectors = await embed_or_none([c.text for c in chunks], credentials)
        await _store(db, vec_engine, source, chunks, vectors)
    except (ParseError, ChunkingError, IngestError) as exc:
        # 统一抛 IngestError 而非原样 raise：调用方（HTTP 层）靠这一个类型
        # 区分「用户可见的处理失败」和「代码 bug」。裸 raise 会把 ParseError
        # 漏出去，调用方只能靠字符串猜。
        await mark_failed(db, source, str(exc))
        raise IngestError(str(exc)) from exc
    except EmbeddingError as exc:
        # 嵌入服务失败要单独报。掉进下面的宽兜底会得到「处理时发生内部
        # 错误」——用户会以为是自己传的 PDF 有问题，而真因可能是账户欠费。
        #
        # 注意顺序：EmbeddingError 不是 (ParseError, ChunkingError, IngestError)
        # 的子类，所以必须显式开一个分支，不能指望宽兜底兜住。
        classified = classify_embedding_error(exc)
        logger.warning(
            "摄取 source %s 时嵌入服务失败（%s）", source.id, classified.code, exc_info=exc
        )
        await mark_failed(db, source, classified.message)
        raise IngestError(classified.message) from exc
    except Exception as exc:
        logger.exception("摄取 source %s 时发生未预期错误", source.id)
        await mark_failed(db, source, "处理时发生内部错误")
        raise IngestError("处理时发生内部错误") from exc

    await _set_status(db, source, SourceStatus.INDEXED, chunk_count=len(chunks))
    await _switch_active_version(db, source)
    return source


async def _switch_active_version(db: AsyncSession, source: Source) -> None:
    """摄取成功后，把这份资料切成组内的**生效版本**。

    ## 为什么只在成功路径调

    失败时**不能**动 ``is_active``：摄取失败是已知场景（嵌入服务欠费），
    而旧版仍是可检索的那一份。在这里把它归档了，用户会同时失去新旧
    两份可检索资料——新的一份根本没建好。

    所以新版本插入时是 ``is_active=False``（见 grouping 的
    ``GroupingDecision.is_active``），切换只发生在成功之后。

    ## 为什么按 version_no 决胜

    摄取是**后台并发**跑的——用户连传 v2 与 v3，完成顺序不确定。
    若「谁最后完成谁生效」，v2 后完成就会顶掉已生效的 v3，用户在检索
    的是旧版。``version_no`` 才是「新旧」的判据（详见
    ``grouping.activate_if_newest``）。

    ## 顺序：先归档旧的，再激活新的

    ``ux_sources_group_active`` 是部分唯一索引，同组至多一条
    ``is_active=1``。反过来会撞唯一约束。

    两条 UPDATE 在同一事务里：中间态不会被别的连接看到。
    """
    await grouping.activate_if_newest(db, source)
    await db.commit()


# ── 各阶段 ─────────────────────────────────────────────────
def _parse(source: Source, payload: bytes) -> list[ParsedBlock]:
    return parser_for(source.source_type).parse(payload)


def _total_chars(blocks: Sequence[ParsedBlock]) -> int:
    return sum(len(b.text) for b in blocks)


async def _set_status(
    db: AsyncSession,
    source: Source,
    status: SourceStatus,
    *,
    char_count: int | None = None,
    chunk_count: int | None = None,
) -> None:
    """更新状态并立刻提交——前端轮询时能看到中间进度。"""
    source.status = status
    source.error_message = None
    if char_count is not None:
        source.char_count = char_count
    if chunk_count is not None:
        source.chunk_count = chunk_count
    await db.commit()


async def mark_failed(db: AsyncSession, source: Source, message: str) -> None:
    """写入失败状态。回滚后单独开一次提交，避免污染调用方的事务。

    对外暴露而不只给管线自己用：URL 建源在**抓取**阶段就可能失败
    （超时、404、非 200），那一刻管线还没开始，没人来写 error_message。
    抓取失败与摄取失败对用户是同一种事——「这份资料失败了，原因是 X」，
    所以必须写进同一个字段，轮询端点才能一视同仁。

    ## 为什么必须把 chunk_count 归零

    摄取分四步写状态：PARSING → CHUNKING → EMBEDDING（**这里写了
    chunk_count=len(chunks)**）→ INDEXED。失败可能发生在进入 EMBEDDING 之后——
    比如嵌入服务欠费，解析和切片都已完成、chunk_count 已经是 21，
    但切片**从未落库**（``_store`` 没被调用，它内部的 ``_clear_stored``
    补偿也就没跑）。

    不归零的话，库里留下「失败 · 21 切片」，实际 document_chunks 0 行。
    前端 ``toSourceRow`` 按 ``chunk_count > 0`` 渲染「21 切片」，
    用户点进去是空的——**状态自相矛盾，而且矛盾的是对外契约**。

    归零是对的：失败 = 这份资料一条切片都没有。用户重传即刻恢复。
    """
    await db.rollback()
    source.status = SourceStatus.FAILED
    source.error_message = message
    # 归零切片数——失败状态下这份资料没有任何可检索的切片。
    # 不用 ``_set_status``：它会清掉 error_message，而这里刚写上。
    source.chunk_count = 0
    await db.commit()


async def _store(
    db: AsyncSession,
    vec_engine: AsyncEngine,
    source: Source,
    chunks: Sequence[Chunk],
    vectors: list[list[float]] | None,
) -> None:
    """落库：正文切片 → BM25 全文索引 → 向量。

    顺序有讲究——后两路的索引都用 ``document_chunks.id`` 当 key，
    必须先拿到 chunk 的自增 id。反过来做不到。

    BM25 索引在「没有向量」的分支**之前**建：全文检索不依赖嵌入服务，
    没配 key 时它照样能用。只被 ``vectors is None`` 挡住的话，
    未配置嵌入的部署就只剩向量一路，而那一路是空的——等于没建索引。

    ## 跨连接写入只能补偿，不能回滚

    ``db`` 与 ``vec_engine`` 是两条独立连接（后者加载了 sqlite-vec 扩展，
    不能并进业务连接）。跨连接就没有一个 SQLite 事务能同时覆盖它们，
    所以任一步失败时都**不能回滚**——已经提交的 chunk 行收不回来。

    这不是可以接受的：``ingest`` 捕获异常后把 source 标成 failed，用户
    重传就好；但旧切片在第 1 步就被删了。失败一次，这份资料就变成
    「一条正文都没有、但状态是 failed」——重传之前它彻底不可检索，
    而用户看到的是「之前能搜到的资料突然搜不到了」。

    代价由 :func:`_clear_stored` 兜住：任何一步失败都退回到**这份资料
    一条切片都没有**的状态。比半截状态好——至少「没有就是没有」，
    用户重传即刻恢复。做不到的是「失败不影响旧版本」，那需要新旧共存，
    而 ``ux_document_chunks_source_index`` 唯一索引恰好禁止（见 ``_clear_stored``）。
    """
    # 建表要在最前面，不受「有没有向量」影响。
    await ensure_index_tables(vec_engine)

    try:
        records = await _replace_chunks(db, vec_engine, source, chunks)
        await bm25.index_chunks(vec_engine, [(r.id, r.content) for r in records])
        if vectors is None:
            # 未配置嵌入 key：正文与全文索引已入库，只有语义检索是空的。
            # 不当失败——用户可能只想存档，等配好 key 再重跑摄取。
            logger.info("source %s 未生成向量（嵌入服务未配置）", source.id)
            return
        await upsert_embeddings(
            vec_engine,
            [(r.id, v) for r, v in zip(records, vectors, strict=True)],
        )
    except BaseException:
        # BaseException 而非 Exception：CancelledError 在 Python 3.8+ 起继承自
        # BaseException，进程关闭 / 任务被 cancel 时走不到上面的分支。
        # 那正是运维最常见的操作（滚动重启），而此时旧切片已删、新切片已提交、
        # 索引可能只写了一半——不留补偿就是货真价实的半截状态，且没有日志
        # （异常直接穿到 asyncio，只留下一句 "Task exception was never retrieved"）。
        await _clear_stored(db, vec_engine, source.id)
        raise


async def _replace_chunks(
    db: AsyncSession,
    vec_engine: AsyncEngine,
    source: Source,
    chunks: Sequence[Chunk],
) -> list[DocumentChunk]:
    """把这份资料的切片整个换成新的，返回落库后的记录（含自增 id）。

    重跑摄取必须先删旧的，否则 chunk_index 唯一约束会撞车。
    两张索引表都要**先**删：它们没有外键，等 chunk 行没了就再也查不出
    哪些 id 该清，只会留下永远查不到也删不掉的孤儿数据。
    """
    stale = list(
        await db.scalars(select(DocumentChunk.id).where(DocumentChunk.source_id == source.id))
    )
    await purge_index_entries(vec_engine, stale)
    await db.execute(delete(DocumentChunk).where(DocumentChunk.source_id == source.id))
    await db.commit()

    records = [
        DocumentChunk(
            source_id=source.id,
            chunk_index=c.index,
            content=c.text,
            page=c.page,
            start_offset=c.start_offset,
            end_offset=c.end_offset,
            meta={"source_type": source.source_type},
        )
        for c in chunks
    ]
    db.add_all(records)
    await db.commit()
    return records


async def _purge_source_chunks(
    db: AsyncSession,
    vec_engine: AsyncEngine,
    source_id: int,
) -> None:
    """把一份资料的切片清干净。**四处状态一起清**。

    正文行（``document_chunks``）/ FTS 虚表 / 向量虚表 /
    ``sources.chunk_count``——漏掉 ``chunk_count`` 时用户会看到「失败」
    却配着「21 块」，那是 ``SourceResponse.chunk_count`` 这个对外契约
    的自相矛盾（根 CLAUDE.md §2）。

    调用方在**同一个事务**里另行写 status / error_message。
    """
    stale = list(
        await db.scalars(select(DocumentChunk.id).where(DocumentChunk.source_id == source_id))
    )
    await purge_index_entries(vec_engine, stale)
    await db.execute(delete(DocumentChunk).where(DocumentChunk.source_id == source_id))
    # chunk_count 必须一起归零：它在 ingest 流程里已随进入 EMBEDDING 阶段提交，
    # 不复位就留下「status=failed 但 chunk_count=21、实际 0 行」的自相矛盾，
    # 而 SourceResponse.chunk_count 是直接下发给前端队列监视器的对外契约。
    await db.execute(update(Source).where(Source.id == source_id).values(chunk_count=0))


async def _clear_stored(db: AsyncSession, vec_engine: AsyncEngine, source_id: int) -> None:
    """把一份资料退回「零切片」状态。失败时调用，**绝不向外抛**。

    ## rollback 的正确位置：包住，不是挪出去

    这里改过两次，两次都是错的：

    1. 原版 rollback 在 try 里第一行。原始异常来自 ``db`` 本身时
       （commit 撞 IntegrityError、库被锁、磁盘满），SQLAlchemy 2.0 会把
       session 标记 ``is_active=False``，此后任何 db 操作都抛
       ``PendingRollbackError``——包括 rollback 自己。补偿一行不跑。
    2. 改成「提到 try 之前」。方向反了：``_rollback_impl`` 末尾显式重抛
       连接层错误，DB 真挂时 rollback 照样抛 → 补偿一行不跑 + 裸 ``raise``
       拿不到原始异常 → ``ingest`` 的 except 接不住 CancelledError →
       ``mark_failed`` 不跑 → source 卡在中间态且 error_message 为空。

    正确做法是让 rollback 走 :func:`_rollback_quietly`：调用要早（先救回
    session 才有资格查），但失败必须吞（清理代码不能顶掉原始异常）。

    ## 绝不外抛

    它跑在 ``except`` 里，任何逸出的异常都会替换掉原始异常——而那正是
    排查要的。同时也是取消信号能传到 ``asyncio`` 的前提（见
    ``gateway/research.py`` 里的同类告诫）。

    ## 为什么是零切片而不是旧切片

    想做到「失败也不影响旧版本」，新切片得与旧切片并存——但
    ``ux_document_chunks_source_index`` (source_id, chunk_index) 唯一，
    新旧同序号直接撞车。真要并存得给切片加版本号，那是动 schema 的改造，
    超出「补上补偿」的范围。

    零切片是**有损**的：重跑在插新切片那步失败，旧版本已经没了（`_replace_chunks`
    第一步就是删旧）。这是「先删后插」这个顺序的固有代价，唯一索引挡住了
    「先插后删」。用户重传即恢复。

    ## 为什么按 source_id 删而不是按本轮 records 的 id 删

    按 id 精确删更安全——不会误伤并发摄取的另一份写入。但当前 HTTP 面没有
    「对已有 source 重跑」的入口，每次建源只调度一次，所以并发写同一
    source 走不到。按 source_id 删能让补偿在「异常发生前 records 还没算完」
    的场景下也有意义（那时手上没有 id 列表）。若将来加了重跑端点，必须同时
    给摄取加 per-source 锁，否则这里会删掉别人刚提交的成功数据。
    """
    await _rollback_quietly(db)
    try:
        await _purge_source_chunks(db, vec_engine, source_id)
        await db.commit()
    except Exception:
        await _rollback_quietly(db)
        logger.exception("source %s 补偿清理失败，可能残留半截切片", source_id)


async def _rollback_quietly(db: AsyncSession) -> None:
    """回滚，失败也吞掉。

    ## 为什么必须吞

    补偿跑在异常处理里，它抛出的异常会**顶掉原始异常**——而原始异常才是
    排查要的。更糟的是 ``db.rollback()`` 真的会抛：SQLAlchemy 的
    ``SessionTransaction._rollback_impl`` 末尾显式重抛连接层错误
    （``session.py`` 里 ``if rollback_err and rollback_err[1]: raise``）。

    而 DB 真挂（磁盘满、连接被 kill）恰恰是最需要补偿的场景。于是最初
    那版「把 rollback 提到 try 之外」在这里反转：rollback 抛 → 补偿一行
    不跑 → 裸 ``raise`` 拿不到原始异常 → ``ingest`` 的 except 接不住
    CancelledError → ``mark_failed`` 不跑 → source 卡在中间态且
    ``error_message`` 为空，用户看不到任何可诊断信息。

    对比 ``gateway/research.py`` 里同类的告诫（「别把 except 改成
    BaseException：那会吞掉取消信号」）——那里靠裸 ``raise`` 保住信号，
    这里则是靠**不让清理代码把信号吃掉**。
    """
    try:
        await db.rollback()
    except Exception:
        logger.debug("回滚失败，session 已不可用", exc_info=True)


# ── 启动时回收卡住的摄取 ───────────────────────────────────────
async def recover_stuck_ingests(
    db: AsyncSession,
    vec_engine: AsyncEngine,
    *,
    stale_after: timedelta = STUCK_INGEST_TIMEOUT,
    now: datetime | None = None,
) -> list[int]:
    """把卡在中间态的资料回收成 failed。返回被回收的资料 id。

    ## 为什么需要它

    摄取是 ``asyncio.create_task`` 跑在 API 进程里的（见
    ``gateway/sources.py`` 的 ``_schedule_ingest``）。进程一重启（含开发时
    的 ``--reload``），那些任务就没了，资料永远停在中间态——前端资料库页
    会一直轮询下去。

    ## 逐条独立，一条失败不影响下一条

    每条资料的回收各自 try/except：一条卡住的资料不该让整个启动过程
    挂掉，更不该让 API 起不来。

    串行而非 ``gather``：AsyncSession 不是并发安全的，同一个 session
    上并行跑多个协程会串了事务。串行也让「一条失败不影响下一条」这件事
    看得见——``_recover_one`` 自己吞掉异常。

    ## 失败要留下日志，不能静悄悄咽掉

    回收失败意味着库里可能有半截状态（正文清了、向量没清）。那是排查
    要的线索，所以 ``logger.exception`` 记下来，而不是只记一句
    「失败了」。

    ## ``now`` 与 ``stale_after`` 可注入

    为了能测「很久以前」与「刚刚」两种情况，不必真的去改数据库里的
    时间戳——``now`` 让调用方指定「当前时间」，``stale_after`` 让阈值可调。
    """
    reference = now or datetime.now(UTC)
    cutoff = reference - stale_after

    # 只取 id：回收用的是 Core UPDATE，不碰 ORM 对象。
    # 两条理由——ORM 对象的属性在 rollback 之后是过期的（async 下读它
    # 会触发 MissingGreenlet），而 autoflush 可能在跨连接写之前抢先
    # 发出一条 UPDATE，把 SQLite 的写锁占住。
    stmt = select(Source.id).where(
        Source.status.in_(_STUCK_STATUSES),
        Source.updated_at < cutoff,
    )
    stuck_ids = list((await db.scalars(stmt)).all())

    recovered: list[int] = []
    for source_id in stuck_ids:
        try:
            if await _recover_one(db, vec_engine, source_id):
                recovered.append(source_id)
        except Exception:
            # _recover_one 自己已经吞掉了补偿失败；这里兜住的是
            # 它**本身**出错的情形（例如实现被换掉）。一条资料出问题
            # 不能让其余资料不回收，也不能让启动过程挂掉。
            await _rollback_quietly(db)
            logger.exception("回收卡住的摄取 source %s 失败", source_id)
    if recovered:
        logger.info("启动时回收了 %d 份卡住的摄取：%s", len(recovered), recovered)
    return recovered


async def _recover_one(db: AsyncSession, vec_engine: AsyncEngine, source_id: int) -> bool:
    """回收一条卡住的资料。**绝不外抛**。成功返回 True。

    ## 为什么要单独一个函数

    因为补偿的每一步都可能失败，而失败必须**逐条隔离**：一条资料回收
    不了（DB 正好锁着、向量表读不了），不能连带别的资料一起失败。

    ## 补偿不在会因同一故障失败的 try 里

    与 :func:`_clear_stored` 同一个坑：原始故障来自 db 本身时（库被锁、
    连接断了），SQLAlchemy 会把 session 标记为失效，此后**连 rollback
    自己都抛** ``PendingRollbackError``。所以先 ``_rollback_quietly``
    把 session 救回来，再做清理；清理本身也包 try/except，不外抛。
    """
    await _rollback_quietly(db)
    try:
        await _purge_source_chunks(db, vec_engine, source_id)
        await db.execute(
            update(Source)
            .where(Source.id == source_id)
            .values(status=SourceStatus.FAILED, error_message=STUCK_INGEST_MESSAGE)
        )
        await db.commit()
    except Exception:
        # 补偿失败：库里可能留半截状态。要能看出是哪条资料没清干净。
        await _rollback_quietly(db)
        logger.exception("回收卡住的摄取 source %s 失败，可能残留半截切片", source_id)
        return False
    return True


async def ensure_index_tables(vec_engine: AsyncEngine) -> None:
    """确保两张虚表存在——摄取与检索的**唯一**建表入口。

    虚表是运行时建的（Alembic 不认虚表），所以每个碰它们的入口都得先调这个。
    之前分散在 ingest / retriever 两处各写一遍，已经漏了三次
    （「no such table: chunk_embeddings」×2、「no such table: chunk_fts」×1），
    所以收口成这一个函数。
    """
    await ensure_vector_table(vec_engine)
    await bm25.ensure_fts_table(vec_engine)


async def purge_index_entries(vec_engine: AsyncEngine, chunk_ids: Sequence[int]) -> None:
    """删正文切片时同步清两张索引表。都没有外键，必须显式清。"""
    if not chunk_ids:
        return
    await ensure_index_tables(vec_engine)
    ids = ",".join(str(i) for i in chunk_ids)
    async with vec_engine.begin() as conn:
        await conn.exec_driver_sql(f"DELETE FROM chunk_embeddings WHERE chunk_id IN ({ids})")
        await conn.exec_driver_sql(f"DELETE FROM chunk_fts WHERE rowid IN ({ids})")
