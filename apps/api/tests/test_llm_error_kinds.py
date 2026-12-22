"""各厂商的报错 → 12 类提示。

用真 SDK 加假端点造异常，响应内容取自各家官方错误码文档（2026-12-22 查）。
同一个状态码在各家意思不同，所以每类都放了「只看状态码会判错」的例子。
"""

from typing import Any

import httpx2
import pytest
from anthropic import AsyncAnthropic

from app.services.credentials import ResolvedCredentials
from app.services.errors import classify_llm_error, error_event_for
from app.services.llm import clear_client_cache, get_anthropic_client

Body = dict[str, Any] | str


async def _raised(status: int, body: Body, content_type: str = "application/json") -> Exception:
    """让真 SDK 收到这个响应，取它抛的异常。"""

    def handler(_: httpx2.Request) -> httpx2.Response:
        if isinstance(body, str):
            return httpx2.Response(status, text=body, headers={"content-type": content_type})
        return httpx2.Response(status, json=body)

    client = AsyncAnthropic(
        api_key="k",
        base_url="http://model.test",
        max_retries=0,
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)),
    )
    with pytest.raises(Exception) as caught:
        await client.messages.create(
            model="m", max_tokens=1, messages=[{"role": "user", "content": "x"}]
        )
    return caught.value


def _err(message: str = "", **fields: Any) -> dict[str, Any]:
    return {"error": {"message": message, **fields}}


CASES: list[tuple[str, int, Body, str, bool]] = [
    # 1. key 无效
    ("deepseek-401", 401, _err("Authentication Fails"), "llm_auth_failed", False),
    (
        "zhipu-1315",
        429,
        _err("该 API Key 仅限企业编程套餐场景使用", code="1315"),
        "llm_auth_failed",
        False,
    ),
    # 2. 余额不足、欠费、套餐到期
    (
        "zhipu-1113",
        429,
        _err("您的账户已欠费，请充值后重试", code="1113"),
        "llm_quota_exhausted",
        False,
    ),
    ("zhipu-1113-int", 429, _err("x", code=1113), "llm_quota_exhausted", False),
    ("zhipu-1113-type", 429, _err("x", type="1113"), "llm_quota_exhausted", False),
    ("zhipu-1113-text", 429, _err("您的账户已欠费，请充值后重试"), "llm_quota_exhausted", False),
    (
        "zhipu-1309",
        429,
        _err("您的 GLM Coding Plan 套餐已到期", code="1309"),
        "llm_quota_exhausted",
        False,
    ),
    ("deepseek-402", 402, _err("Insufficient Balance"), "llm_quota_exhausted", False),
    (
        "kimi-quota",
        429,
        _err("x", type="exceeded_current_quota_error"),
        "llm_quota_exhausted",
        False,
    ),
    (
        "bailian-arrearage",
        400,
        _err("Access denied, please make sure your account is in good standing.", code="Arrearage"),
        "llm_quota_exhausted",
        False,
    ),
    (
        "minimax-1008",
        429,
        _err("insufficient balance (1008)", type="x"),
        "llm_quota_exhausted",
        False,
    ),
    (
        "openai-credit",
        429,
        _err("x", type="insufficient_quota", code="credit_balance_exhausted"),
        "llm_quota_exhausted",
        False,
    ),
    (
        "newapi-precharge",
        403,
        _err("预扣费额度失败, 用户剩余额度: ¥2.00, 需要预扣费额度: ¥15.37", type="new_api_error"),
        "llm_quota_exhausted",
        False,
    ),
    (
        "newapi-code",
        403,
        _err("x", type="new_api_error", code="insufficient_user_quota"),
        "llm_quota_exhausted",
        False,
    ),
    # 3. 用量到上限。1316 的原文同时含「余额不足」，不能被第 2 类抢走
    ("zhipu-1308", 429, _err("已达到 5 小时的使用上限", code="1308"), "llm_usage_limit", False),
    (
        "zhipu-1316",
        429,
        _err("已达到 5 小时使用上限。主账号余额不足，无法使用超额按量付费"),
        "llm_usage_limit",
        False,
    ),
    (
        "minimax-2056",
        429,
        _err("usage limit exceeded (2056)", type="rate_limit_error"),
        "llm_usage_limit",
        False,
    ),
    ("ark-limit", 429, _err("x", code="SetLimitExceeded"), "llm_usage_limit", False),
    ("bailian-week", 429, _err("week allocated quota exceeded"), "llm_usage_limit", False),
    (
        "claude-tier-cap",
        429,
        _err("x", type="rate_limit_error", details={"error_code": "enforced_spend_limit_reached"}),
        "llm_usage_limit",
        False,
    ),
    (
        "claude-own-limit",
        400,
        _err("You have reached your specified API usage limits.", type="invalid_request_error"),
        "llm_usage_limit",
        False,
    ),
    (
        "openrouter-day",
        429,
        _err(
            "Rate limit exceeded: free-models-per-day. "
            "Add 10 credits to unlock 1000 free model requests per day",
            code=429,
        ),
        "llm_usage_limit",
        False,
    ),
    (
        "openrouter-minute",
        429,
        _err("Rate limit exceeded: free-models-per-min.", code=429),
        "llm_rate_limited",
        True,
    ),
    # 4. 请求太频繁。百炼用 quota 字样说每分钟限流，不能当成欠费
    ("zhipu-1302", 429, _err("您的账户已达到速率限制", code="1302"), "llm_rate_limited", True),
    (
        "bailian-tpm",
        429,
        _err("You exceeded your current quota", code="insufficient_quota"),
        "llm_rate_limited",
        True,
    ),
    # 5. 模型繁忙
    ("claude-529", 529, _err("Overloaded", type="overloaded_error"), "llm_overloaded", True),
    ("zhipu-1305", 429, _err("该模型当前访问量过大", code="1305"), "llm_overloaded", True),
    ("kimi-overloaded", 429, _err("x", type="engine_overloaded_error"), "llm_overloaded", True),
    ("deepseek-503", 503, _err("busy"), "llm_overloaded", True),
    # 6. 模型不存在、已下线
    ("kimi-404", 404, _err("x", type="resource_not_found_error"), "llm_model_not_found", False),
    (
        "zhipu-1211",
        400,
        _err("模型不存在，请检查模型代码", code="1211"),
        "llm_model_not_found",
        False,
    ),
    (
        "openrouter-model-id",
        400,
        _err("glm-4.7 is not a valid model ID", code=400),
        "llm_model_not_found",
        False,
    ),
    ("minimax-2069", 400, _err("x (2069)"), "llm_model_not_found", False),
    # 7. 没权限、套餐不含该模型
    ("claude-403", 403, _err("no access", type="permission_error"), "llm_permission_denied", False),
    ("openrouter-403", 403, _err("insufficient permissions"), "llm_permission_denied", False),
    (
        "zhipu-1311",
        429,
        _err("当前订阅套餐暂未开放glm-5权限", code="1311"),
        "llm_permission_denied",
        False,
    ),
    ("ark-not-open", 404, _err("x", code="ModelNotOpen"), "llm_permission_denied", False),
    # 8. 内容被拦截
    (
        "kimi-filter",
        400,
        _err("considered high risk", type="content_filter"),
        "llm_content_filtered",
        False,
    ),
    ("minimax-1026", 422, _err("contains sensitive content (1026)"), "llm_content_filtered", False),
    (
        "ark-sensitive",
        400,
        _err("x", code="InputTextSensitiveContentDetected"),
        "llm_content_filtered",
        False,
    ),
    # 9. 输入太长
    ("zhipu-1261", 400, _err("Prompt 超长", code="1261"), "llm_input_too_long", False),
    (
        "kimi-long",
        400,
        _err("Input token length too long", type="invalid_request_error"),
        "llm_input_too_long",
        False,
    ),
    (
        "bailian-long",
        400,
        _err("Range of input length should be [1, 98304]"),
        "llm_input_too_long",
        False,
    ),
    (
        "claude-long",
        400,
        _err("prompt is too long: 1 tokens > 0 maximum"),
        "llm_input_too_long",
        False,
    ),
    ("claude-413", 413, _err("x", type="request_too_large"), "llm_input_too_long", False),
    # 10. 参数不支持
    (
        "claude-400",
        400,
        _err("thinking: unsupported", type="invalid_request_error"),
        "llm_bad_request",
        False,
    ),
    ("deepseek-422", 422, _err("bad params"), "llm_bad_request", False),
    # 11. 服务故障、超时
    ("500", 500, _err("x"), "llm_server_error", True),
    ("504-html", 504, "<html>Gateway Time-out</html>", "llm_timeout", True),
    # 12. 地址不对
    ("redirect", 307, "", "llm_endpoint_invalid", False),
    ("405", 405, "", "llm_endpoint_invalid", False),
    # 认不出来的
    ("418", 418, _err("x", code="weird_code"), "llm_unavailable", True),
]


@pytest.mark.parametrize(
    ("status", "body", "code", "retryable"), [c[1:] for c in CASES], ids=[c[0] for c in CASES]
)
async def test_vendor_error_is_reported_as_its_kind(
    status: int, body: Body, code: str, retryable: bool
) -> None:
    event = error_event_for(await _raised(status, body))
    assert (event.code, event.retryable) == (code, retryable)
    assert event.title
    assert event.upstream_status == status
    # 不可重试的提示里不能叫人「稍后重试」
    if not retryable:
        assert "稍后重试" not in event.message
    # 页面上的文案不出现环境变量名：用户改的是设置页
    assert "ANTHROPIC" not in event.message


async def test_vendor_code_is_shown_without_raw_message() -> None:
    event = error_event_for(await _raised(429, _err("secret-detail", code="1113")))
    assert event.upstream_code == "1113"
    assert "secret-detail" not in f"{event.title}{event.message}{event.upstream_code}"


async def test_vendor_code_that_is_not_a_plain_code_is_hidden() -> None:
    """code 字段里要是塞了一段话，不能原样上屏。"""
    event = error_event_for(await _raised(400, _err("x", code="用户问题：某某 <b>")))
    assert event.upstream_code == ""


async def test_unrecognized_error_says_so() -> None:
    event = error_event_for(await _raised(418, _err("x", code="weird_code")))
    assert "未识别" in event.title
    assert event.upstream_code == "weird_code"


async def test_in_stream_vendor_code_is_recognized() -> None:
    """HTTP 200 开流后才报错，也按厂商错误码分。"""
    sse = 'event: error\ndata: {"type":"error","error":{"type":"1113","message":"欠费"}}\n\n'

    def handler(_: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(200, text=sse, headers={"content-type": "text/event-stream"})

    client = AsyncAnthropic(
        api_key="k",
        base_url="http://model.test",
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)),
    )
    with pytest.raises(Exception) as caught:
        async with client.messages.stream(
            model="m", max_tokens=1, messages=[{"role": "user", "content": "x"}]
        ) as stream:
            await stream.get_final_message()
    assert classify_llm_error(caught.value).code == "llm_quota_exhausted"


# ── 地址填错：用生产的 client，走本机假端点 ─────────────────


@pytest.mark.parametrize("reply", ["html", "redirect"])
async def test_wrong_address_is_reported_as_endpoint_invalid(
    reply: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """地址填成网页、或会跳转的地址：要说地址不对，而且不跟着跳。"""
    hosts: list[str] = []

    async def fake_send(
        _self: httpx2.AsyncHTTPTransport, request: httpx2.Request
    ) -> httpx2.Response:
        hosts.append(request.url.host)
        if reply == "redirect":
            return httpx2.Response(307, headers={"location": "http://127.0.0.1/v1/messages"})
        return httpx2.Response(200, text="<html></html>", headers={"content-type": "text/html"})

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_send)
    clear_client_cache()
    client = get_anthropic_client(_credentials())
    with pytest.raises(Exception) as caught:
        await client.messages.create(
            model="m", max_tokens=1, messages=[{"role": "user", "content": "x"}]
        )
    clear_client_cache()
    assert classify_llm_error(caught.value).code == "llm_endpoint_invalid"
    assert set(hosts) == {"model.test"}


def _credentials() -> ResolvedCredentials:
    return ResolvedCredentials(
        anthropic_api_key="k",
        anthropic_base_url="http://model.test",
        anthropic_complex_model="m",
        anthropic_default_model="m",
        tavily_api_key=None,
        tavily_base_url=None,
        firecrawl_api_key=None,
        firecrawl_base_url=None,
        embedding_api_key=None,
        embedding_base_url=None,
        embedding_dimensions=8,
        embedding_model="e",
    )
