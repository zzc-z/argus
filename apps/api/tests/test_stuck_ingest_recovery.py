"""启动时回收卡住摄取的测试。

## 为什么这些用例重要

摄取是 ``asyncio.create_task`` 跑在 API 进程里的。进程一重启（含开发时的
``--reload``），那些任务就没了，资料永远停在中间态——前端资料库页会一直
轮询下去，用户看到的是「处理中」而不是「失败了，请重传」。

回收本身有两条不能破的不变量：

1. **不能误杀正在跑的资料**——阈值太松会清掉用户刚上传、正看着进度条
   的东西，比卡住更糟。
2. **补偿要覆盖四处状态**（正文行 / FTS / 向量 / ``sources.chunk_count``）。
   漏掉 ``chunk_count`` 时用户会看到「失败」却配着「21 块」——那是
   ``SourceResponse.chunk_count`` 这个对外契约的自相矛盾。

还有一条：**一条资料回收失败不能让 API 起不来**，也不能连带别的资料
一起失败。

库用 ``shared_db`` fixture：业务表与向量索引必须在同一个 SQLite 文件里，
否则向量检索的 source_ids 子查询查不到行。绝不碰开发库 argus.db。
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

import app.main as app_main
from app.config import get_settings
from app.db import get_sessionmaker
from app.main import app
from app.models import DocumentChunk, Source, SourceStatus, SourceType, User
from app.services import bm25
from app.services.ingest import (
    STUCK_INGEST_MESSAGE,
    STUCK_INGEST_TIMEOUT,
    ensure_index_tables,
    recover_stuck_ingests,
)
from app.services.vectorstore import get_vector_engine, upsert_embeddings

# 假的向量：只要求长度对得上（sqlite-vec 的维度写在建表 DDL 里），
# 不做相似度断言。
FAKE_VECTOR = [0.5] * 1536


# ── 建数据的辅助 ───────────────────────────────────────────
async def _make_user(db: AsyncSession) -> User:
    user = User(email="stuck@test.local", display_name="t")
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _make_source(
    db: AsyncSession,
    user: User,
    *,
    status: str,
    title: str = "测试资料",
    chunk_count: int = 0,
    updated_at: datetime | None = None,
) -> int:
    """建一份资料并把 ``updated_at`` 钉到指定时刻。返回资料 id。

    ## 为什么返回 int 而不是 ORM 对象

    回收过程会调 ``db.rollback()``，而 rollback 会**过期** session 里的
    ORM 对象——之后读 ``source.id`` 会触发隐式 SELECT，async 下那是
    ``MissingGreenlet``（实测报「greenlet_spawn has not been called」）。
    所以测试里一律用 int id，避开这个坑。

    ## ``updated_at`` 怎么改

    该列有 ``onupdate=func.now()``，ORM 的 UPDATE 会被它盖掉。所以用
    **显式赋值**的 Core UPDATE：SQLAlchemy 在「该列已出现在 SET 里」时
    不再套用 onupdate（见 ``sqlalchemy/sql/crud.py`` 的
    ``_append_param_update`` 只在「没有该列的参数」时才被调用）。
    """
    source = Source(
        user_id=user.id,
        title=title,
        source_type=SourceType.TEXT,
        status=status,
        chunk_count=chunk_count,
    )
    db.add(source)
    await db.commit()
    await db.refresh(source)
    source_id = int(source.id)
    if updated_at is not None:
        await db.execute(update(Source).where(Source.id == source_id).values(updated_at=updated_at))
        await db.commit()
    return source_id


async def _seed_chunks(
    db: AsyncSession,
    vec_engine: AsyncEngine,
    source_id: int,
    count: int = 2,
) -> list[int]:
    """给资料塞切片，并把两张索引表也写上。

    模拟「切完片但没进索引」与「切完片、索引也写了但进程死了」两种残留。

    先 ``ensure_index_tables``：两张虚表是**运行时**建的（Alembic 不认
    虚表），``upsert_embeddings`` 自己不建表——摄取管线里是
    ``ingest._store`` 先建表再写。
    """
    await ensure_index_tables(vec_engine)
    records = [
        DocumentChunk(
            source_id=source_id,
            chunk_index=i,
            content=f"这是第 {i} 段正文，用来验证回收能把切片清干净。",
            page=1,
            start_offset=i * 10,
            end_offset=i * 10 + 10,
            meta={"source_type": SourceType.TEXT},
        )
        for i in range(count)
    ]
    db.add_all(records)
    await db.commit()
    chunk_ids = [int(r.id) for r in records]
    await bm25.index_chunks(vec_engine, [(cid, "正文 token") for cid in chunk_ids])
    await upsert_embeddings(vec_engine, [(cid, FAKE_VECTOR) for cid in chunk_ids])
    return chunk_ids


async def _count_chunks(db: AsyncSession, source_id: int) -> int:
    stmt = select(DocumentChunk.id).where(DocumentChunk.source_id == source_id)
    return len(list(await db.scalars(stmt)))


async def _count_fts(vec_engine: AsyncEngine) -> int:
    """直接数 FTS 虚表行数——经检索查会漏掉孤儿。"""
    from sqlalchemy import text

    async with vec_engine.connect() as conn:
        result = await conn.execute(text(f"SELECT count(*) FROM {bm25.FTS_TABLE}"))
        return int(result.scalar_one())


async def _count_vectors(vec_engine: AsyncEngine) -> int:
    """数向量表行数——走影子表，它不需要 sqlite-vec 扩展。"""
    from sqlalchemy import text

    async with vec_engine.connect() as conn:
        result = await conn.execute(text("SELECT count(*) FROM chunk_embeddings_rowids"))
        return int(result.scalar_one())


async def _reload(db: AsyncSession, source_id: int) -> Source:
    """重新读一遍资料行——绕开 session 里的对象缓存。"""
    stmt = select(Source).where(Source.id == source_id)
    return (await db.scalars(stmt)).one()


# ── 核心行为 ───────────────────────────────────────────────
async def test_stuck_parsing_source_becomes_failed(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """停在 parsing 且很久没更新的资料 → failed + 文案 + chunk_count 归零。

    ``chunk_count`` 刻意设成非零：真实场景里资料可能停在 EMBEDDING
    阶段（那一步已经提交了 chunk_count），或者已经切完片。正好是
    「状态自相矛盾」的那个场景——不归零的话用户会看到「失败」却配着
    「21 块」。
    """
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    source_id = await _make_source(
        db,
        user,
        status=SourceStatus.PARSING,
        chunk_count=21,
        updated_at=now - timedelta(hours=2),
    )

    recovered = await recover_stuck_ingests(db, vec_engine, now=now)

    assert recovered == [source_id]
    fresh = await _reload(db, source_id)
    assert fresh.status == SourceStatus.FAILED
    assert fresh.error_message == STUCK_INGEST_MESSAGE
    assert fresh.chunk_count == 0


async def test_fresh_intermediate_source_is_left_alone(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """很新的中间态资料**不能动**——那可能正跑着。

    误杀正在跑的摄取比卡住更糟：用户什么都没做错，切片却被清掉了。
    """
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    source_id = await _make_source(
        db,
        user,
        status=SourceStatus.EMBEDDING,
        updated_at=now - timedelta(minutes=1),
    )

    recovered = await recover_stuck_ingests(db, vec_engine, now=now)

    assert recovered == []
    fresh = await _reload(db, source_id)
    assert fresh.status == SourceStatus.EMBEDDING
    assert fresh.error_message is None


async def test_indexed_source_is_left_alone(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """已建成索引的资料不动——它是终态，不是「卡住」。"""
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    source_id = await _make_source(
        db,
        user,
        status=SourceStatus.INDEXED,
        chunk_count=3,
        updated_at=now - timedelta(days=1),
    )

    recovered = await recover_stuck_ingests(db, vec_engine, now=now)

    assert recovered == []
    fresh = await _reload(db, source_id)
    assert fresh.status == SourceStatus.INDEXED
    assert fresh.chunk_count == 3


async def test_failed_source_is_left_alone(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """已失败的资料不动——它的 error_message 是真实原因，不能被覆盖。"""
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    source_id = await _make_source(
        db,
        user,
        status=SourceStatus.FAILED,
        updated_at=now - timedelta(days=1),
    )
    await db.execute(
        update(Source).where(Source.id == source_id).values(error_message="嵌入服务欠费")
    )
    await db.commit()

    recovered = await recover_stuck_ingests(db, vec_engine, now=now)

    assert recovered == []
    fresh = await _reload(db, source_id)
    assert fresh.status == SourceStatus.FAILED
    assert fresh.error_message == "嵌入服务欠费"


async def test_recovery_clears_leftover_chunks_and_indexes(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """残留的切片行、FTS 行、向量行、chunk_count 要一起清干净。

    这四处是**一次摄取写四处**的四个落点（根 CLAUDE.md §2）。漏掉任何
    一处都留下自相矛盾的状态：正文没了但向量还在（检索召回不存在的切片），
    或状态是 failed 却配着 chunk_count=21。
    """
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    source_id = await _make_source(
        db,
        user,
        status=SourceStatus.CHUNKING,
        chunk_count=2,
        updated_at=now - timedelta(hours=3),
    )
    await _seed_chunks(db, vec_engine, source_id, count=2)
    assert await _count_chunks(db, source_id) == 2
    assert await _count_fts(vec_engine) == 2
    assert await _count_vectors(vec_engine) == 2

    recovered = await recover_stuck_ingests(db, vec_engine, now=now)

    assert recovered == [source_id]
    assert await _count_chunks(db, source_id) == 0
    assert await _count_fts(vec_engine) == 0
    assert await _count_vectors(vec_engine) == 0
    fresh = await _reload(db, source_id)
    assert fresh.chunk_count == 0
    assert fresh.status == SourceStatus.FAILED


async def test_recovery_only_touches_stale_intermediate_sources(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """回收的判据是「中间态 **且** 超时」，两个条件都要满足。

    只按状态挑会误杀正在跑的；只按时间挑会把已索引的老资料也标成失败
    （用户传了三个月的资料一夜之间全变「处理被中断」）。
    """
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    stale_id = await _make_source(
        db,
        user,
        status=SourceStatus.PARSING,
        title="卡住的",
        updated_at=now - timedelta(hours=5),
    )
    fresh_id = await _make_source(
        db,
        user,
        status=SourceStatus.PARSING,
        title="正在跑的",
        updated_at=now - timedelta(minutes=2),
    )
    done_id = await _make_source(
        db,
        user,
        status=SourceStatus.INDEXED,
        title="早就好的",
        updated_at=now - timedelta(days=30),
    )

    recovered = await recover_stuck_ingests(db, vec_engine, now=now)

    assert recovered == [stale_id]
    assert (await _reload(db, stale_id)).status == SourceStatus.FAILED
    assert (await _reload(db, fresh_id)).status == SourceStatus.PARSING
    assert (await _reload(db, done_id)).status == SourceStatus.INDEXED


# ── 逐条隔离 ───────────────────────────────────────────────
async def test_one_failing_source_does_not_stop_the_others(
    shared_db: tuple[AsyncSession, AsyncEngine],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """一条资料回收失败，其余资料照常回收。

    ## 在哪种错误实现下也会通过

    只测「全部成功」或「全部失败」的实现都测不到这条。真正要挡住的是
    「一失败就整体中断」——那种实现下这条会看到 recovered 只有一条。
    """
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    broken_id = await _make_source(
        db,
        user,
        status=SourceStatus.PARSING,
        title="会失败的",
        updated_at=now - timedelta(hours=2),
    )
    healthy_id = await _make_source(
        db,
        user,
        status=SourceStatus.PARSING,
        title="会好的",
        updated_at=now - timedelta(hours=2),
    )

    import app.services.ingest as ingest_module

    real_purge = ingest_module._purge_source_chunks

    async def _fail_on_one(db: AsyncSession, vec: AsyncEngine, source_id: int) -> None:
        if source_id == broken_id:
            raise RuntimeError("向量库连不上")
        await real_purge(db, vec, source_id)

    monkeypatch.setattr(ingest_module, "_purge_source_chunks", _fail_on_one)

    recovered = await recover_stuck_ingests(db, vec_engine, now=now)

    assert healthy_id in recovered
    assert broken_id not in recovered
    assert (await _reload(db, healthy_id)).status == SourceStatus.FAILED
    # 失败的那条**保持原状**——补偿失败不该把它改成「失败但半截状态」。
    assert (await _reload(db, broken_id)).status == SourceStatus.PARSING


async def test_startup_does_not_fail_when_recovery_raises(
    shared_db: tuple[AsyncSession, AsyncEngine],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """回收整体抛异常时，启动不挂——异常不外泄给调用方。

    ## 为什么这条重要

    lifespan 抛异常 = 整个 API 起不来。一条脏资料把服务拖垮，比留着
    它慢慢处理更糟。真正的故障（DB 连不上）会在 ``/readyz`` 上暴露。

    但也不能静悄悄咽掉——``logger.exception`` 要留下堆栈。
    """
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    source_id = await _make_source(
        db,
        user,
        status=SourceStatus.PARSING,
        updated_at=now - timedelta(hours=2),
    )

    async def _boom(*args: Any, **kwargs: Any) -> list[int]:
        raise RuntimeError("回收整体炸了")

    monkeypatch.setattr("app.main.recover_stuck_ingests", _boom)

    with _app_overrides(db, vec_engine):
        # 不得抛给调用方
        await app_main._recover_stuck_ingests(app)

    # 资料保持原状——回收失败不该顺手改坏它
    assert (await _reload(db, source_id)).status == SourceStatus.PARSING


async def test_startup_recovery_uses_injected_dependencies(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """lifespan 走的是**注入进来的**依赖，不是开发库。

    ``SessionLocal()`` / ``get_vector_engine()`` 是普通函数调用，
    ``dependency_overrides`` 对它们无效——直接调会让回收静悄悄连上开发库
    ``argus.db``。所以 lifespan 必须查覆盖表（见 ``app/main.py`` 的
    ``_resolve_sessionmaker`` / ``_resolve_vector_engine``）。
    """
    db, vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    source_id = await _make_source(
        db,
        user,
        status=SourceStatus.PARSING,
        updated_at=now - timedelta(hours=2),
    )

    with _app_overrides(db, vec_engine):
        await app_main._recover_stuck_ingests(app)

    fresh = await _reload(db, source_id)
    assert fresh.status == SourceStatus.FAILED
    assert fresh.error_message == STUCK_INGEST_MESSAGE


async def test_invalid_vector_override_does_not_fall_back_to_dev_db(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """向量 engine 的覆盖不合法时**不回落到真实实现**。

    ## 为什么

    向量那一侧是异步 API（``ensure_vector_table`` / ``purge_index_entries``
    都用 ``async with engine.begin()``），同步 Engine 上调会报
    ``TypeError``（实测）。

    而 conftest 的 ``api_db`` fixture 存的正是 ``lambda: db_session.get_bind()``
    ——那返回**同步** Engine。所以它不满足要求。

    这时**不能**回落到 ``get_vector_engine()``：那就是连上开发库
    ``argus.db``，正是这个函数要防的那件事。宁可报错——报错会被调用方
    吞掉（启动不挂）并留下日志。
    """
    db, _vec_engine = shared_db

    # 模拟 conftest 的 api_db 覆盖：返回的是**同步** Engine。
    app.dependency_overrides[get_vector_engine] = lambda: db.get_bind()
    try:
        with pytest.raises(TypeError, match="AsyncEngine"):
            app_main._resolve_vector_engine(app)
    finally:
        app.dependency_overrides.pop(get_vector_engine, None)


async def test_invalid_vector_override_does_not_break_startup(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """覆盖不合法时，启动**不挂**——异常被吞掉，资料原状不动。

    与上一条分工：那条测「不回落到开发库」（解析依赖那层），这条测
    「吞住异常、API 起得来」（lifespan 那层）。
    """
    db, _vec_engine = shared_db
    user = await _make_user(db)
    now = datetime.now(UTC)
    source_id = await _make_source(
        db,
        user,
        status=SourceStatus.PARSING,
        updated_at=now - timedelta(hours=2),
    )

    app.dependency_overrides[get_vector_engine] = lambda: db.get_bind()
    try:
        # 不得抛给调用方——启动不挂。
        await app_main._recover_stuck_ingests(app)
    finally:
        app.dependency_overrides.pop(get_vector_engine, None)

    # 资料保持原状：没回落到开发库，也没有半途改坏它。
    assert (await _reload(db, source_id)).status == SourceStatus.PARSING


async def test_recovery_is_skipped_when_no_stuck_source(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """没有卡住的资料时，返回空列表（不是 None、也不是抛异常）。

    显式断言返回空列表：``None`` 与 ``[]`` 在调用方眼里可能不一样，
    而这里的结果会被记进日志。
    """
    db, vec_engine = shared_db
    user = await _make_user(db)
    await _make_source(db, user, status=SourceStatus.INDEXED)

    recovered = await recover_stuck_ingests(db, vec_engine)

    assert recovered == []


# ── lifespan 真的被 TestClient 跑起来 ───────────────────────
def test_lifespan_does_not_touch_dev_db_in_test_env(
    shared_db: tuple[AsyncSession, AsyncEngine],
) -> None:
    """test 环境里 lifespan **不跑回收**——否则会连上开发库。

    ## 为什么这条重要

    ``TestClient(app)`` 会跑 lifespan（``with TestClient(app)`` 进上下文
    时启动）。不少测试直接构造它、不挂 ``api_db`` fixture——那时覆盖表
    是空的，回收会连上**开发库** ``argus.db``，把里面超时的资料改掉。

    项目规矩是「测试绝不碰开发数据库」（见 ``tests/conftest.py``）。所以
    test 环境必须整个跳过回收。

    这条测的就是那个跳过：注入一条会变 failed 的资料，跑一次
    ``TestClient(app)``，资料必须**原封不动**。
    """
    db, vec_engine = shared_db

    async def _prepare() -> int:
        user = await _make_user(db)
        now = datetime.now(UTC)
        return await _make_source(
            db,
            user,
            status=SourceStatus.PARSING,
            updated_at=now - timedelta(hours=2),
        )

    source_id = asyncio.run(_prepare())

    with _app_overrides(db, vec_engine), TestClient(app) as client:
        client.get("/api/v1/healthz")

    fresh = asyncio.run(_reload(db, source_id))
    assert fresh.status == SourceStatus.PARSING, "test 环境不该回收——那会改到开发库"


# ── 阈值常量 ───────────────────────────────────────────────
def test_stuck_timeout_is_thirty_minutes() -> None:
    """阈值钉在 30 分钟。

    正常摄取几分钟就跑完（解析切片是纯 CPU，嵌入是一次网络往返），
    30 分钟远超这个量级；再小就会误杀「慢但正常」的大 PDF。
    """
    expected = timedelta(minutes=30)
    assert expected == STUCK_INGEST_TIMEOUT


def test_stuck_message_is_user_facing() -> None:
    """文案是给用户看的，不含内部术语。"""
    assert STUCK_INGEST_MESSAGE == "处理被中断，请重新上传"


def test_lifespan_recovery_runs_outside_test_env(
    shared_db: tuple[AsyncSession, AsyncEngine],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**非 test 环境**时，lifespan 确实会跑回收。

    ## 为什么这条重要

    ``lifespan`` 里那个跳过条件（``app_env != "test"``）只有一半被测到：
    ``test_lifespan_does_not_touch_dev_db_in_test_env`` 测的是「test 时
    不回收」。**反向没测**——条件写反成 ``== "test"`` 时，测试仍然全绿，
    而生产环境**永远不会回收**，卡住的资料就一直卡着。

    这正是本项目反复踩的那类坑：断言只覆盖了一个方向。
    """
    db, vec_engine = shared_db

    async def _prepare() -> int:
        user = await _make_user(db)
        now = datetime.now(UTC)
        return await _make_source(
            db,
            user,
            status=SourceStatus.PARSING,
            updated_at=now - timedelta(hours=2),
        )

    source_id = asyncio.run(_prepare())

    # 假装是开发环境。Settings 从环境变量读（见 config.py 的
    # SettingsConfigDict），所以设进程环境变量再清掉单例缓存。
    #
    # 用 "dev" 而不是 "prod"：lifespan 里的 ``assert_distinct_judge_and_writer``
    # 在 prod 下会**真的抛**（critic 与 writer 同型号），那与本条要测的
    # 回收无关，只会让测试红在别的地方。dev 下它只警告。
    monkeypatch.setenv("APP_ENV", "dev")
    get_settings.cache_clear()

    with _app_overrides(db, vec_engine), TestClient(app) as client:
        client.get("/api/v1/healthz")

    fresh = asyncio.run(_reload(db, source_id))
    assert fresh.status == SourceStatus.FAILED, "非 test 环境应该回收"
    assert fresh.error_message == STUCK_INGEST_MESSAGE


# ── lifespan 的依赖注入 ─────────────────────────────────────
@contextmanager
def _app_overrides(db: AsyncSession, vec_engine: AsyncEngine) -> Iterator[None]:
    """把 lifespan 用的两个依赖换成测试库。

    上下文管理器：退出时清掉自己设的那两条，不动别人设的。
    """
    app.dependency_overrides[get_sessionmaker] = lambda: async_sessionmaker(
        db.bind, class_=AsyncSession, expire_on_commit=False, autoflush=False
    )
    app.dependency_overrides[get_vector_engine] = lambda: vec_engine
    try:
        yield
    finally:
        app.dependency_overrides.pop(get_sessionmaker, None)
        app.dependency_overrides.pop(get_vector_engine, None)
