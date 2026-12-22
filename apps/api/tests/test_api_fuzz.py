"""按 OpenAPI 文档自动生成请求打接口，任何 5xx 或未捕获异常都算失败。

schemathesis 不进 pyproject：只在 CI 的独立步骤里用 ``uv run --with`` 装，
版本见 ``.github/workflows/ci.yml``。没装时本文件整体跳过。
"""

import asyncio
from collections.abc import AsyncIterator, Iterator
from typing import Any

import pytest
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.db import _enable_sqlite_foreign_keys, get_session
from app.gateway.deps import get_current_user
from app.main import app
from app.models import Base, User

schemathesis = pytest.importorskip("schemathesis")
hypothesis = pytest.importorskip("hypothesis")

# 超出 SQLite INTEGER 上限的 id 由 **全局 OverflowError 处理器**兜住，
# 返回 400 而不是 500（见 ``app/main.py`` 的 ``_handle_overflow``）。
#
# 所以这里**不需要**白名单了——早先的 ``KNOWN_OVERFLOW`` 是打地鼠：
# 每加一个带 id 的接口就得补一条，漏补的接口（资料版本/引用明细、
# 报告置顶）就一直 500 直到被 fuzz 撞出来。现在全局兜住，新接口自动受益。

# 排除会真调模型、OAuth 或外网的接口，以及直连模块级 engine 的健康检查。
schema = schemathesis.openapi.from_asgi("/openapi.json", app).exclude(
    path_regex=r"/(research|auth|healthz|readyz)|/sources/url$|/settings/credentials/test$"
)


@pytest.fixture(scope="module", autouse=True)
def _isolated_app(tmp_path_factory: pytest.TempPathFactory) -> Iterator[None]:
    """临时库 + 假登录。

    不用 conftest 的 ``api_db``：它是函数级内存库且绑定单个事件循环，
    schemathesis 每个请求都在新循环里跑。NullPool 保证连接不跨循环复用。
    """
    tmp = tmp_path_factory.mktemp("fuzz")
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp / 'fuzz.db'}", poolclass=NullPool)
    _enable_sqlite_foreign_keys(engine.sync_engine)
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def _prepare() -> None:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with factory() as session:
            session.add(User(id=1, email="fuzz@example.com", display_name="fuzz"))
            await session.commit()

    async def _session() -> AsyncIterator[AsyncSession]:
        async with factory() as session:
            yield session

    async def _user(session: AsyncSession = Depends(get_session)) -> User:
        """当前用户。**从这次请求的 session 里取**，不是 new 一个。

        ## 为什么不能 new 一个

        早先写的是 ``return User(id=1, ...)``——那个对象**不在**路由
        拿到的那个 session 里。于是 ``PATCH /api/v1/me`` 走到
        ``await db.refresh(user)`` 时抛
        ``InvalidRequestError: Instance '<User>' is not persistent within
        this Session``。

        那**不是产品 bug**：生产路径下 ``get_current_user`` 用
        ``session.get(User, user_id)`` 取用户，对象就在那个 session 里
        （见 ``tests/test_new_endpoints.py`` 的 4 条 PATCH /me 用例）。
        是这个 fixture 造了个「不属于任何 session 的用户」。

        所以这里按 ``get_current_user`` 的真实做法取：从**同一个**
        session 里 ``get`` 出来。fixture 之间用
        ``dependency_overrides`` 共享同一个 session 实例。
        """
        found = await session.get(User, 1)
        assert found is not None, "临时库里应该有 id=1 的用户"
        return found

    asyncio.run(_prepare())
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("SOURCE_UPLOAD_DIR", str(tmp / "uploads"))
        # 后台摄取直接调 get_vector_engine()，不停掉会连到开发库
        patch.setattr("app.gateway.sources._schedule_ingest", lambda *_args: None)
        app.dependency_overrides[get_session] = _session
        app.dependency_overrides[get_current_user] = _user
        try:
            yield
        finally:
            app.dependency_overrides.clear()


@schema.parametrize()
@hypothesis.settings(
    max_examples=50,
    deadline=None,
    derandomize=True,  # CI 结果可复现，不因随机数时红时绿
    suppress_health_check=list(hypothesis.HealthCheck),
)
def test_no_server_error(case: Any) -> None:
    """任何接口都不能 5xx。

    超大整数这类「客户端给了离谱值」的情况由全局处理器转成 400，
    所以这里**不需要**任何白名单——早先的 ``KNOWN_OVERFLOW`` 让漏登记
    的接口（资料版本、报告置顶）一直 500，几周后被 fuzz 撞出来。
    """
    case.call_and_validate(checks=[schemathesis.checks.not_a_server_error])
