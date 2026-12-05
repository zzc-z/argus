"""全局异常处理器的测试。

目前只有一个：SQLite 整数超界的 ``OverflowError`` → 400。

## 为什么单独一个文件

它跨路由——**每个**带 int id 的接口都可能撞上。放进任何单个接口的
测试文件里，那个文件就会变成「所有接口」的隐式责任清单，而实际
上守的是 app 级别的装配（见 ``app/main.py``）。
"""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User

# 2⁶³ = 9223372036854775808，比 SQLite INTEGER 上限（2⁶³−1）大 1。
OVERFLOW_ID = "9223372036854775808"


async def _login(client: TestClient, db: AsyncSession) -> None:
    """建一个用户并带上会话 cookie。

    鉴权在参数校验**之前**跑——不登录的话拿到的是 401，压根到不了
    那个溢出点，测不到任何东西。而 cookie 里的 user_id 必须**真的
    在库里**（``get_current_user`` 查不到就 401）。
    """
    from app.services.token import create_access_token

    user = User(email="overflow@example.com", display_name="overflow")
    db.add(user)
    await db.commit()
    await db.refresh(user)
    client.cookies.set("argus_session", create_access_token(user.id))


async def test_overflowing_id_returns_400_not_500(
    client: TestClient, api_db: AsyncSession
) -> None:
    """超出 SQLite INTEGER 上限的 id → **400**。

    ## 为什么不是 500

    500 是「服务器坏了」。而这是**客户端给了个离谱的值**——报 500 会让
    监控把它算成服务故障、让前端弹「内部错误」，还会把「这个 id 不存在」
    （404）这个真实情况埋掉。

    ## 为什么要全局兜

    逐个接口挡就是打地鼠：每加一个带 id 的接口就得补一次。这个项目
    已经因此漏过——资料版本/引用明细、报告置顶这几组接口上线时没挡，
    几个月后被 fuzz 测试撞出来（见 ``docs/TODO-code-quality.md`` B1）。
    """
    await _login(client, api_db)
    resp = client.get(f"/api/v1/sources/{OVERFLOW_ID}")

    assert resp.status_code == 400, (
        f"超大 id 应返回 400，实际 {resp.status_code}：{resp.text[:200]}"
    )
    # 前端 `lib/api/client.ts` 的 `detailText` 直接把字符串 detail 显示出来，
    # 所以 detail 必须是字符串。
    detail = resp.json().get("detail")
    assert isinstance(detail, str)
    assert "参数" in detail


async def test_overflowing_id_is_400_on_every_id_endpoint(
    client: TestClient, api_db: AsyncSession
) -> None:
    """**每个**带 id 的接口都要返回 400——不能只有个别接口挡了。

    早先的 ``KNOWN_OVERFLOW`` 白名单就是这个症状的证据：每加一个接口
    就得补一条，漏补的就一直 500。改成全局处理器后，白名单删掉，
    新接口自动受益——这条测试守住「删掉白名单不会漏」。
    """
    # (方法, 路径)。方法要对——``/pin`` 只支持 PUT / DELETE，
    # 用 GET 打过去是 405，测的就不是溢出那条路了。
    requests = [
        ("GET", f"/api/v1/sources/{OVERFLOW_ID}"),
        ("GET", f"/api/v1/sources/{OVERFLOW_ID}/chunks"),
        ("GET", f"/api/v1/sources/{OVERFLOW_ID}/versions"),
        ("GET", f"/api/v1/sources/{OVERFLOW_ID}/citations"),
        ("GET", f"/api/v1/reports/{OVERFLOW_ID}"),
        ("PUT", f"/api/v1/reports/{OVERFLOW_ID}/pin"),
    ]
    await _login(client, api_db)
    for method, path in requests:
        resp = client.request(method, path)
        assert resp.status_code == 400, (
            f"{method} {path} 应返回 400，实际 {resp.status_code}"
        )


async def test_overflowing_query_parameter_is_400_not_500(
    client: TestClient, api_db: AsyncSession
) -> None:
    """**query 参数**超界也要 400——不只是 path 参数。

    ``GET /reports`` 的 ``offset`` 是 ``Query(ge=0)``：**只管下界**，
    2⁶³ 照样放行（实测：``LIMIT ... OFFSET ?`` 绑定超界值会抛
    ``OverflowError``）。

    这条守的是「全局处理器」这个选择的必要性——只挡 path 参数的方案
    （中间件解析 URL）会漏掉 query 参数。
    """
    await _login(client, api_db)
    resp = client.get(f"/api/v1/reports?offset={OVERFLOW_ID}")

    assert resp.status_code == 400, (
        f"超大 offset 应返回 400，实际 {resp.status_code}：{resp.text[:200]}"
    )


def test_non_sqlite_overflow_is_not_reported_as_bad_request() -> None:
    """**不是** SQLite 绑定超界的 ``OverflowError`` → 不报 400。

    ## 为什么要有这条

    ``OverflowError`` 是内建异常，来源不止一处。另一条真实来源是
    **int → float 溢出**（``int("9"*400) * 1.5``）——那是**内部计算**
    出错，与请求参数毫无关系。

    只按类型兜的话，内部溢出会被报成「参数超出范围：数值太大」——
    用户去查自己的请求，而真因在服务端。**方向错了，排查就全错。**

    所以只有 SQLite 那句消息才转 400；其它 ``OverflowError`` 保持
    500（那才是内部错误该有的样子）。
    """
    from app.main import _is_sqlite_integer_overflow

    # sqlite3 绑定超界整数时抛的那句
    assert _is_sqlite_integer_overflow(
        OverflowError("Python int too large to convert to SQLite INTEGER")
    )
    # int → float 溢出——另一条来源，不是参数问题
    assert not _is_sqlite_integer_overflow(
        OverflowError("int too large to convert to float")
    )


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        # SQLite 绑定超界 → 400（客户端的错）
        ("Python int too large to convert to SQLite INTEGER", 400),
        # int → float 溢出 → 500（内部计算的错）
        ("int too large to convert to float", 500),
    ],
)
def test_handler_only_covers_sqlite_overflow(message: str, expected: int) -> None:
    """处理器**只**把 SQLite 那种转成 400，其余保持 500。

    端到端验证：真的发一个会抛 ``OverflowError`` 的请求，看状态码。

    这里用**独立的 app 实例**而不是项目那个 ``app``——往全局 app 上加
    路由会污染其它测试（``app`` 是模块级单例，路由会一直留着）。
    """
    from app.main import _handle_overflow

    probe = FastAPI()

    @probe.get("/boom")
    def boom() -> None:
        raise OverflowError(message)

    probe.add_exception_handler(OverflowError, _handle_overflow)

    client = TestClient(probe, raise_server_exceptions=False)
    resp = client.get("/boom")

    assert resp.status_code == expected, (
        f"{message!r} 应返回 {expected}，实际 {resp.status_code}：{resp.text[:200]}"
    )
