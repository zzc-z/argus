"""FastAPI 应用入口—— 只做装配，不写业务。

职责边界（docs/STRUCTURE.md 约定）：
- 本文件：创建 app 实例、注册 lifespan、挂中间件、include_router
- app/gateway/：所有 HTTP 路由（health / auth / sources / reports ...）
- app/services/：业务逻辑
- app/repositories/：数据访问

API 前缀统一 /api/v1（2026-10-06 决策），由各router 自己声明 prefix。
"""

import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import cast

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.config import get_settings
from app.db import get_sessionmaker
from app.gateway import (
    auth_router,
    credentials_router,
    dashboard_router,
    health_router,
    reports_router,
    research_router,
    sources_router,
    spaces_router,
    users_router,
)
from app.security import (
    SecurityHeadersMiddleware,
    UnhandledErrorMiddleware,
    build_security_headers,
)
from app.services.ingest import recover_stuck_ingests
from app.services.llm import assert_distinct_judge_and_writer
from app.services.vectorstore import get_vector_engine

_settings = get_settings()

logger = logging.getLogger(__name__)


def _configure_logging() -> None:
    """配置 root logger，让应用自己的 ``logger.info`` 能输出。

    ## 为什么必须配

    uvicorn 只配置它自己的 ``uvicorn.*`` logger，**root logger 留在
    WARNING**（Python 默认）。于是全仓 9 处 ``logger.info`` 全部被
    静默丢弃——包括「研究被取消，落盘已生成的部分」这种关键事件。

    症状极隐蔽：代码明明写了日志，日志里就是没有。排查时会以为是
    那段代码没执行。

    ## 为什么只配 app 命名空间

    root logger 一旦设成 INFO，第三方库的 INFO 也会涌进来（httpx、
    asyncio 之类），把真正的日志淹掉。所以只把 ``app.*`` 设成 INFO，
    其它保持 WARNING。

    uvicorn 自己的日志级别由 ``--log-level`` 控制，不受这里影响。

    ## 依赖 uvicorn 的加载顺序（实测确认）

    uvicorn 的 ``Config.load()`` 会 import 应用模块——所以本函数运行时，
    uvicorn 已经先用 ``dictConfig`` 配好了它的 logger（root 置成
    「无 handler + WARNING」）。于是 ``basicConfig`` 能装上 root 的
    handler。

    **若把本函数挪进 lifespan，root 会变成 INFO**，第三方库（httpx、
    asyncio 之类）的 INFO 全涌进来。改这里之前先读一遍
    ``uvicorn/config.py`` 的 ``configure_logging``。
    """
    logging.basicConfig(
        level=logging.WARNING,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    logging.getLogger("app").setLevel(logging.INFO)


_configure_logging()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None]:
    """应用生命周期钩子。

    ``yield`` 之前 = 启动阶段。当前无重资源需创建（engine 在 app.db 导入时已建为模块级单例）。
    ``yield`` 之后 = 关闭阶段。Day 5 接 Redis 时在此创建/释放连接。

    需要跨端点共享的运行时对象挂到 ``app.state``（如 app.state.redis）。

    ## 启动时校验 critic ≠ writer

    自偏好偏差**不会报错**——它只是让「通过率」这个指标变得不可信：
    LLM 评委给自己的输出打高分（arXiv 2410.21819）。argus 的默认配置下
    Critic 与 Writer 是同一个型号，于是通过率系统性偏高，而**没有任何
    外部证据能发现它**。

    唯一挡得住的时机是启动时。放在这里而不是 ``get_anthropic_client()``：
    客户端创建发生在**每次研究请求**里，而测试环境用的是占位 key，
    在那里断言会把测试全部拦下。

    ## 启动时回收卡住的摄取

    摄取是 ``asyncio.create_task`` 跑在本进程里的，进程一重启那些任务
    就没了，资料永远停在中间态（前端资料库页会一直轮询）。

    **依赖必须走注入，不能直接调 ``SessionLocal()`` / ``get_vector_engine()``**：
    那是普通函数调用，``dependency_overrides`` 对它无效——测试里回收会
    静悄悄连上开发库 ``argus.db``（见 ``gateway/research.py`` 里「向量
    engine 必须走 Depends 注入」那条注释）。所以这里用
    ``app.dependency_overrides`` 里取覆盖值的方式拿依赖。

    **test 环境整个跳过**：``TestClient(app)`` 会跑 lifespan，而不少测试
    直接构造它（不挂 ``api_db`` fixture）——那时覆盖表是空的，回收会连上
    **开发库** ``argus.db``，把里面超时的资料改掉。项目规矩是「测试绝不
    碰开发数据库」（见 ``tests/conftest.py``）。回收逻辑本身照旧由
    ``tests/test_stuck_ingest_recovery.py`` 直接调那个可测函数来覆盖。
    """
    assert_distinct_judge_and_writer()
    if get_settings().app_env != "test":
        await _recover_stuck_ingests(_app)
    yield


async def _recover_stuck_ingests(app: FastAPI) -> None:
    """启动时回收卡住的摄取。**任何失败都不能让 API 起不来**。

    ## 为什么整段吞掉

    一条卡住的资料不该让整个 API 起不来——那是一条脏数据把整个服务
    拖垮，比留着它慢慢处理更糟。真正的故障（DB 连不上）会在
    ``/readyz`` 上暴露出来，不该由启动过程来承担。

    但**不能静悄悄咽掉**：``logger.exception`` 留下堆栈，否则「资料
    还停在中间态」这件事没有任何线索。

    ## 取依赖也在 try 里面

    ``get_vector_engine()`` 会**建一条新连接**（加载 sqlite-vec 扩展）。
    库文件不可写、扩展加载失败——这些都在 try 外面的话，异常会从
    lifespan 冒出去，整个 API 起不来。取依赖失败与回收失败是同一类
    问题：都不该挡住启动。
    """
    try:
        session_factory = _resolve_sessionmaker(app)
        vec_engine = _resolve_vector_engine(app)
        async with session_factory() as db:
            recovered = await recover_stuck_ingests(db, vec_engine)
        if recovered:
            logger.info("启动时回收了 %d 份卡住的摄取", len(recovered))
    except Exception:
        logger.exception("启动时回收卡住的摄取失败，本次跳过")


def _resolve_sessionmaker(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    """取后台任务用的 session 工厂，**优先用测试覆盖的那份**。

    ``app.dependency_overrides`` 是 FastAPI 存「依赖 → 替代实现」的表。
    这里手动查它而不是走 ``Depends``——lifespan 不是路由，没有依赖
    求解器帮忙。查不到就用 ``get_sessionmaker()`` 的真实实现。
    """
    override = app.dependency_overrides.get(get_sessionmaker)
    if override is not None:
        return cast("async_sessionmaker[AsyncSession]", override())
    return get_sessionmaker()


def _resolve_vector_engine(app: FastAPI) -> AsyncEngine:
    """取向量 engine，**优先用测试覆盖的那份**。理由同 :func:`_resolve_sessionmaker`。

    ## 覆盖必须给 AsyncEngine

    向量那一侧是异步 API（``ensure_vector_table`` / ``purge_index_entries``
    都用 ``async with engine.begin()``），同步 Engine 上调会报
    ``TypeError: 'contextlib._GeneratorContextManager' object does not
    support the asynchronous context manager protocol``（实测）。

    注意 conftest 的 ``api_db`` fixture 存的是 ``lambda: db_session.get_bind()``
    ——那返回的是**同步** Engine（SQLAlchemy 2.0 的行为）。所以它不满足
    这个要求。

    ## 覆盖不合法时**不回落到真实实现**

    回落到 ``get_vector_engine()`` 就是连上开发库 ``argus.db``——那正是
    这个函数要防的那件事，宁可报错。报错会被调用方吞掉（启动不挂），
    且留下日志。
    """
    override = app.dependency_overrides.get(get_vector_engine)
    if override is not None:
        engine = override()
        if not isinstance(engine, AsyncEngine):
            raise TypeError(
                f"向量 engine 的测试覆盖返回了 {type(engine).__name__}，需要 AsyncEngine"
            )
        return engine
    return get_vector_engine()


app = FastAPI(
    title="Argus API",
    description="Argus 多智能体研究助手 · 后端服务",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs",
    openapi_url="/openapi.json",
)

# 必须在 CORS **之前**注册（先注册的在里层），500 才带得上 CORS 头。
app.add_middleware(UnhandledErrorMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 安全头在最外层：middleware 按注册顺序反向包裹（后注册的先收到请求），
# 所以后加的 SecurityHeaders 会包住 CORS——CORS 拒绝预检时直接短路返回的
# 响应也能带上安全头。app/security.py 解释了为什么这里只有 frame-ancestors
# 而没有完整 CSP。
app.add_middleware(
    SecurityHeadersMiddleware,
    headers=build_security_headers(enable_hsts=_settings.app_env == "prod"),
)

app.include_router(health_router)
app.include_router(auth_router)
app.include_router(users_router)
app.include_router(research_router)
app.include_router(sources_router)
app.include_router(spaces_router)
app.include_router(reports_router)
app.include_router(dashboard_router)
app.include_router(credentials_router)


@app.exception_handler(OverflowError)
async def _handle_overflow(_request: Request, exc: OverflowError) -> JSONResponse:
    """超出 SQLite INTEGER 上限的数值 → **400**，不是 500。

    ## 为什么要有这个处理器

    SQLite 的 INTEGER 上限是 2⁶³−1。传一个更大的数当 id（或 offset、
    或 body 里的 id），SQLAlchemy 交给 aiosqlite 时抛
    ``OverflowError: Python int too large to convert to SQLite INTEGER``
    ——**未捕获的异常 = 500**。

    500 是错的答案：这是**客户端给了个离谱的值**，不是服务器坏了。
    报 500 会让监控把它算成服务故障、让前端弹「内部错误」、也会让
    「这个 id 不存在」（404）这个真实情况被埋掉。

    ## 为什么用全局处理器而不是逐个接口挡

    逐个挡就是打地鼠：每加一个带 id 的接口就得补一次。实测这个项目
    已经因此漏过——``f98c5e6`` 加资料版本/引用接口时没登记，接口上线
    几个月后被 fuzz 测试才撞出来（见 ``docs/TODO-code-quality.md`` B1）。

    全局兜住之后，**新接口自动受益**，白名单（``test_api_fuzz.py`` 的
    ``KNOWN_OVERFLOW``）也可以删干净。

    ## 为什么要按消息再判一次（不是只按类型）

    ``OverflowError`` 是**内建异常**，来源不止一处。另一条真实来源是
    **int → float 溢出**（``int("9"*400) * 1.5``）——那是**内部计算**
    出错，与请求参数毫无关系。两者都是同一个异常类，按类型分不开。

    只按类型兜的话，内部溢出会被报成「参数超出范围：数值太大」——
    **把人引向错的方向**（用户去查自己的请求，而真因在服务端）。

    所以这里**类型 + 消息双条件**：只有 SQLite 那句话才报 400，
    其它 ``OverflowError`` 原样抛出去走 500（那才是内部错误该有的
    样子）。

    ⚠️ **为什么按消息判不算违反「不按关键词分类」**

    项目规则针对的是**上游会改措辞的文案**（Tavily / Firecrawl /
    Anthropic 的错误消息）。这里判的是 **Python 标准库 ``sqlite3``**
    抛的固定一句话——它不会改措辞。模式与 ``errors.py`` 的
    ``_is_not_configured`` 一致（类型 + 消息双条件）。

    ## 文案为什么是这句

    只说「参数超出范围」，不泄露实现细节（SQLite 的类型、上限数值）。
    前端 ``lib/api/client.ts`` 的 ``detailText`` 直接把它当字符串显示。

    **不说「id」**：超界的值不只来自 path 参数——``GET /reports`` 的
    ``offset`` 也是（``Query(ge=0)`` 只管下界，2⁶³ 照样放行）。说
    「id」会让用户去查 URL 里的 id，而真因可能在 query。
    """
    if not _is_sqlite_integer_overflow(exc):
        # **不是** SQLite 绑定超界——那是内部错误，交给默认的 500 处理。
        # 这里直接重抛：异常处理器里重抛，Starlette 会走兜底。
        raise exc
    logger.warning("请求参数超出整数范围，返回 400")
    return JSONResponse(
        status_code=status.HTTP_400_BAD_REQUEST,
        content={"detail": "参数超出范围：数值太大，服务端无法处理"},
    )


# sqlite3 绑定超界整数时的**完整**消息。它是标准库抛的固定一句。
_SQLITE_INTEGER_OVERFLOW = "too large to convert to SQLite INTEGER"


def _is_sqlite_integer_overflow(exc: OverflowError) -> bool:
    """这个 ``OverflowError`` 是「SQLite 整数超界」吗？

    只认 ``sqlite3`` 抛的那一句（``Python int too large to convert to
    SQLite INTEGER``）。

    **不能只看「是不是 OverflowError」**——内建的 ``OverflowError`` 还有
    int → float 溢出那条来源（``int too large to convert to float``），
    那是内部计算出错，与请求参数无关。把它报成「参数超出范围」会把人
    引向错的方向（见 ``_handle_overflow`` 的说明）。
    """
    return _SQLITE_INTEGER_OVERFLOW in str(exc)
