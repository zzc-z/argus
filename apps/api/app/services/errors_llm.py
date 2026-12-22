"""模型服务的 12 类报错：厂商错误码 → 哪一类 → 给用户看的话。

## 为什么不能只看状态码

各家对同一件事用不同的状态码（欠费：DeepSeek 402、智谱 429、百炼 400），
同一个 429 又混着限流、欠费、套餐到期、模型没开通。所以先认厂商自己的错误码，
再认明确的说法，最后才看状态码。

## 为什么「quota」不算欠费

``You exceeded your current quota`` 在百炼是每分钟 token 限流，等一会就好；
在别家是额度用完。只凭这句分不出来，所以 429 里只有 quota 字样时仍按限流报，
限流文案里带一句「反复出现就去看余额」。

错误码来自各家官方文档（2026-12-22 查）：智谱 docs.bigmodel.cn/cn/faq/api-code、
Kimi platform.kimi.com/docs/api/errors、百炼 help.aliyun.com/zh/model-studio/error-code、
MiniMax platform.minimaxi.com/docs/api-reference/errorcode、火山方舟
docs.volcengine.com/docs/ark/error-codes、OpenAI、Gemini、Claude、DeepSeek、OpenRouter。
"""

from __future__ import annotations

import re
from typing import Any

# ── 错误 code ─────────────────────────────────────────────────

LLM_AUTH_FAILED = "llm_auth_failed"
"""API key 无效，或不属于这个平台 / 套餐。重试无用，必须换 key。"""

LLM_PERMISSION_DENIED = "llm_permission_denied"
"""key 有效，但账号或套餐没开通这个模型。"""

LLM_QUOTA_EXHAUSTED = "llm_quota_exhausted"
"""**余额不足、欠费、试用额度用完、套餐到期**——要充值或续订。

等一等就会重置的用量上限是 :data:`LLM_USAGE_LIMIT`。

跟 :data:`LLM_PERMISSION_DENIED` 分开是因为**处置方式完全不同**：
额度用完要去充值或换套餐，而「没模型权限」要去申请权限——照着错的
诊断做，用户会一直找错方向。

实测（2026-10-27，中转站 llmapi.pro）：试用配额用完时上游返回的是
**403 + permission_error**，但 message 写的是
「Trial quota (40 requests) used up. Please upgrade to a plan.」
——只看状态码会误判成「没模型权限」。
"""

LLM_BAD_REQUEST = "llm_bad_request"
"""请求本身被上游拒，多半是这个模型不支持我们发的某个参数。"""

LLM_RATE_LIMITED = "llm_rate_limited"
"""被限流。退避后重试可能成功。"""

LLM_SERVER_ERROR = "llm_server_error"
"""上游 5xx。服务端问题，重试可能成功。"""

LLM_OVERLOADED = "llm_overloaded"
"""模型繁忙（529 / 503，部分厂商用 429）。不是用户的用量问题，充值没用。"""

LLM_STREAM_INTERRUPTED = "llm_stream_interrupted"
"""SSE 流消费途中被掐断。整轮重发后仍失败。"""

LLM_CONNECTION_FAILED = "llm_connection_failed"
"""连不上模型服务（建连阶段就失败，请求根本没发出去）。"""

LLM_TIMEOUT = "llm_timeout"
"""等太久没响应。"""

LLM_CONTENT_FILTERED = "llm_content_filtered"
"""上游内容安全拦截。

**重试无用**——重试按钮重发的还是同一个问题、同一份资料。换问法也没用：
实测复刻那次失败的请求，连发 10 次全部通过，上游没误伤。

**成因提示（2026-10-25 修订）**：相关性下限上线后，「检索到的资料与问题
不匹配」这条成因基本被消除了——无关切片不会再进上下文。所以再遇到这一档，
最可能是**资料本身与问题相关，但内容含敏感信息**（个人身份信息、医疗/保险
类文档的敏感段落等），被上游策略拦下。要做的是检查或脱敏那份资料，
而不是改措辞。
"""

LLM_UNAVAILABLE = "llm_unavailable"
"""模型服务兜底：归不出类的失败。"""

LLM_USAGE_LIMIT = "llm_usage_limit"
"""用量到上限（5 小时 / 每周 / 每月 / 自设的花费上限）。等重置或调高上限。"""

LLM_MODEL_NOT_FOUND = "llm_model_not_found"
"""模型名填错、模型已下线，或地址的路径不对。"""

LLM_INPUT_TOO_LONG = "llm_input_too_long"
"""送进去的内容超过模型的长度上限。"""

LLM_ENDPOINT_INVALID = "llm_endpoint_invalid"
"""填的地址不是模型接口（返回网页、跳转）。换模型没用，要改地址。"""

LLM_UPSTREAM_ERROR = "llm_upstream_error"
"""上游在**流内**报错（HTTP 200 + SSE ``error`` 事件）。

流式请求的错误不走状态码：响应头发出时是 200，错误在流里以
``error`` 事件送达（Anthropic 官方说明：``overloaded_error`` 等错误
在流式下就是 200 + 流内 error 事件，非流式才对应 529 等状态码）。

不单独分这一档的话，这类错误全都掉进「状态码 200 → 兜底」，
报成「模型服务暂时不可用」——但上游 message 往往明说「Please retry」，
用户被引向「服务挂了、等着吧」，而实际重试一次就能过。

实测（2026-10-31，中转站 llmapi.pro）：
``{"type": "error", "error": {"type": "api_error",
"code": "subscription_identity_review_unavailable", "message":
"The protected subscription response could not be approved. Please retry."}}``
"""

LLM_NOT_CONFIGURED = "llm_not_configured"
"""没配 API key。"""


# ── 给用户看的话 ──────────────────────────────────────────────
#
# 值是 (标题, 说明, 是否可重试)。标题说出了什么事，说明写该做什么。
LLM_TEXTS: dict[str, tuple[str, str, bool]] = {
    LLM_AUTH_FAILED: (
        "API key 无效",
        "模型服务不认这个 API key：可能填错、已失效，或不属于这个平台、套餐。"
        "请到设置页检查 API key 和模型服务地址",
        False,
    ),
    LLM_QUOTA_EXHAUSTED: (
        "账户余额或额度用完",
        "模型服务的账户欠费、额度用完，或套餐已到期。请到服务商后台充值或续订后再试",
        False,
    ),
    LLM_USAGE_LIMIT: (
        "用量已到上限",
        "模型服务的用量已到上限。请等额度重置，或到服务商后台调高上限、升级套餐",
        False,
    ),
    LLM_RATE_LIMITED: (
        "请求太频繁",
        "模型服务限制了请求频率，请等一会再试。如果反复出现，请到服务商后台查看速率限制和余额",
        True,
    ),
    LLM_OVERLOADED: (
        "模型繁忙",
        "这个模型当前访问量太大，请稍后重试，或到设置页换一个模型",
        True,
    ),
    LLM_MODEL_NOT_FOUND: (
        "找不到这个模型",
        "模型名可能填错或已下线，也可能是模型服务地址不对。请到设置页核对",
        False,
    ),
    LLM_PERMISSION_DENIED: (
        "没有开通这个模型",
        "当前账号或套餐不能使用这个模型。请到服务商后台开通，或到设置页换一个模型",
        False,
    ),
    LLM_CONTENT_FILTERED: (
        "内容被安全策略拦截",
        "模型服务拒绝了这次请求：送进去的资料内容触发了上游的安全策略。"
        "常见原因是资料本身与问题相关，但其中含有敏感信息（个人身份信息、"
        "医疗或保险类文档的敏感段落等）。请检查或脱敏资料库里的相关文档"
        "后重试。",
        False,
    ),
    LLM_INPUT_TOO_LONG: (
        "内容太长",
        "这次送给模型的内容超过了它的长度上限。请缩小问题范围，或到设置页换一个支持更长内容的模型",
        False,
    ),
    LLM_BAD_REQUEST: (
        "模型不接受这次请求",
        "可能是当前模型不支持所需的参数。请到设置页换一个模型试试",
        False,
    ),
    LLM_SERVER_ERROR: ("模型服务出错", "模型服务自己出了故障（HTTP {status}），请稍后重试", True),
    LLM_TIMEOUT: ("模型响应超时", "模型响应超时，请缩小问题范围后重试", True),
    LLM_ENDPOINT_INVALID: (
        "模型服务地址不对",
        "这个地址返回的不是模型接口的内容。请到设置页核对模型服务地址",
        False,
    ),
    LLM_UNAVAILABLE: (
        "未识别的错误",
        "模型服务返回了一个未识别的错误。可以再试一次；如果反复出现，请凭错误码联系服务商",
        True,
    ),
}

# ── 厂商错误码 → 类别 ─────────────────────────────────────────
#
# 键一律小写。数字码只收不会撞的：1000–1003 智谱与 MiniMax 含义不同，不收，靠状态码分。
_CODES_BY_KIND: dict[str, tuple[str, ...]] = {
    LLM_AUTH_FAILED: ("1315", "2049", "2057"),
    LLM_QUOTA_EXHAUSTED: (
        *("1113", "1309", "1314"),  # 智谱：欠费、套餐到期、企业套餐失效
        *("1008", "2053"),  # MiniMax
        "insufficient_balance_error",
        "exceeded_current_quota_error",  # Kimi
        *("arrearage", "isv.out_of_service", "allocationquota.freetieronly"),  # 百炼
        "accountoverdueerror",  # 火山方舟
        *("credit_balance_exhausted", "payment_required", "billing_error"),
        "insufficient_user_quota",  # new-api 中转站
    ),
    LLM_USAGE_LIMIT: (
        *("1308", "1310", "1316", "1317", "1318", "1319", "1320", "1321"),  # 智谱
        *("2056", "2067"),  # MiniMax
        *("setlimitexceeded", "accountquotaexceeded", "modelaccounttpdratelimitexceeded"),
        "enforced_spend_limit_reached",  # Claude
        *("organization_spend_limit_exceeded", "organization_usage_limit_exceeded"),
        *("project_spend_limit_exceeded", "api_key_spend_limit_exceeded"),
    ),
    LLM_RATE_LIMITED: ("1302", "1313", "2062", "rate_limit_reached_error"),
    LLM_OVERLOADED: (
        *("1305", "2064", "overloaded_error", "engine_overloaded_error"),
        *("serveroverloaded", "server_is_overloaded", "throttling.serviceoverloaded"),
    ),
    LLM_MODEL_NOT_FOUND: (
        *("1211", "2069", "modelnotfound", "model_not_found"),
        "invalidendpointormodel.notfound",
    ),
    LLM_PERMISSION_DENIED: (
        *("1220", "1311", "2061", "2068", "modelnotopen"),
        *("model.accessdenied", "accessdenied.unpurchased"),
    ),
    LLM_CONTENT_FILTERED: (
        *("1301", "1026", "1027", "content_filter"),
        *("datainspectionfailed", "data_inspection_failed"),
    ),
    LLM_INPUT_TOO_LONG: ("1261", "context_length_exceeded", "request_too_large"),
}
_KIND_BY_CODE = {code: kind for kind, codes in _CODES_BY_KIND.items() for code in codes}

# 没有可认的错误码时，再认这些明确的说法。**顺序有意义**：智谱 1316 的原文是
# 「已达到 5 小时使用上限。主账号余额不足……」，先判余额就会叫用户去充值。
_PHRASES: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        LLM_USAGE_LIMIT,
        (
            *("使用上限", "usage limit", "used; resets"),
            *("hour allocated quota", "week allocated quota", "month allocated quota"),
            "free-models-per-day",  # OpenRouter；每分钟的 free-models-per-min 仍算限流
        ),
    ),
    (
        LLM_QUOTA_EXHAUSTED,
        (
            *("余额不足", "欠费", "套餐已到期", "in good standing", "credit balance is"),
            *("insufficient balance", "insufficient credit", "out of credits"),
        ),
    ),
    (LLM_OVERLOADED, ("访问量过大",)),
    # 「not a valid model id」是 OpenRouter 的说法，它对填错的模型名返回 400 而不是 404。
    (LLM_MODEL_NOT_FOUND, ("模型不存在", "model not exist", "is not a valid model id")),
    (
        LLM_INPUT_TOO_LONG,
        (
            *("prompt is too long", "token length too long", "range of input length"),
            *("maximum context length", "context window", "prompt 超长"),
        ),
    ),
)

# 额度用完，但上游报 401 / 403 时才认的说法。
#
# 实测（2026-10-27，中转站 llmapi.pro）：试用配额用完返回 403 + permission_error，
# message 是「Trial quota (40 requests) used up. Please upgrade to a plan.」。
# 只看状态码会报成没权限。这些词在 429 里太常见（见模块说明），所以限定状态码。
_QUOTA_MARKERS = (
    *("quota", "used up", "upgrade to a plan", "额度不足", "配额不足", "已达上限"),
    "预扣费额度失败",  # new-api 中转站，余额不够这次请求的预估费用
)

# 内容安全拦截的说法，只在 400 / 422 里认：这两档还混着普通的参数错。
_CONTENT_FILTER_MARKERS = (
    *("内容安全", "敏感", "不合规", "合规系统", "safety"),
    *("high risk", "inappropriate content", "sensitive content"),
)

_KIND_BY_STATUS: dict[int, str] = {
    400: LLM_BAD_REQUEST,
    401: LLM_AUTH_FAILED,
    402: LLM_QUOTA_EXHAUSTED,
    403: LLM_PERMISSION_DENIED,
    404: LLM_MODEL_NOT_FOUND,
    405: LLM_ENDPOINT_INVALID,
    408: LLM_TIMEOUT,
    413: LLM_INPUT_TOO_LONG,
    422: LLM_BAD_REQUEST,
    429: LLM_RATE_LIMITED,
    503: LLM_OVERLOADED,
    504: LLM_TIMEOUT,
    529: LLM_OVERLOADED,
}

# 流内错误（HTTP 200 + SSE ``error`` 事件）没有状态码可看，按 ``error.type`` 分。
# Anthropic 官方说明这类错误应当与非流式走相同的分支。
STREAM_ERROR_KINDS: dict[str, str] = {
    "overloaded_error": LLM_OVERLOADED,
    "rate_limit_error": LLM_RATE_LIMITED,
    "authentication_error": LLM_AUTH_FAILED,
    "permission_error": LLM_PERMISSION_DENIED,
    "invalid_request_error": LLM_BAD_REQUEST,
    "not_found_error": LLM_MODEL_NOT_FOUND,
    "timeout_error": LLM_TIMEOUT,
}

# 错误码写在 message 里的两种形状：MiniMax 的「…… (1008)」、「[1302] ……」。
_CODE_IN_MESSAGE = re.compile(r"\((\d{4})\)\s*$|^\s*\[(\d{4})\]")
# 能上屏的错误码：短、纯 ASCII。code 字段里若是一段话，可能带着用户的内容。
_PLAIN_CODE = re.compile(r"[A-Za-z0-9_.\-/]{1,64}", re.ASCII)


def _codes(body: dict[str, Any], message: str) -> list[str]:
    """响应里能当错误码的值，越具体的越靠前。"""
    details = body.get("details")
    detail_code = details.get("error_code") if isinstance(details, dict) else None
    match = _CODE_IN_MESSAGE.search(message)
    in_message = (match.group(1) or match.group(2)) if match else None
    values = (
        in_message if in_message in _KIND_BY_CODE else None,
        detail_code,
        body.get("code"),
        body.get("type"),
    )
    return [str(v) for v in values if isinstance(v, (str, int)) and str(v)]


def recognize(body: dict[str, Any], message: str, status: int | None) -> str | None:
    """按厂商错误码与明确的说法认类别，认不出返回 None。"""
    for code in _codes(body, message):
        lowered_code = code.lower()
        kind = _KIND_BY_CODE.get(lowered_code)
        if kind is not None:
            return kind
        if "sensitivecontentdetected" in lowered_code:  # 火山方舟：有十几种前后缀
            return LLM_CONTENT_FILTERED

    lowered = message.lower()
    for kind, phrases in _PHRASES:
        if any(phrase in lowered for phrase in phrases):
            return kind
    if status in (401, 403) and any(marker in lowered for marker in _QUOTA_MARKERS):
        return LLM_QUOTA_EXHAUSTED
    if status in (400, 422) and any(marker in lowered for marker in _CONTENT_FILTER_MARKERS):
        return LLM_CONTENT_FILTERED
    return None


def kind_from_status(status: int) -> str:
    """只剩状态码可看时的类别。"""
    if status in _KIND_BY_STATUS:
        return _KIND_BY_STATUS[status]
    if 300 <= status < 400:
        return LLM_ENDPOINT_INVALID
    return LLM_SERVER_ERROR if status >= 500 else LLM_UNAVAILABLE


def upstream_code(body: dict[str, Any], message: str) -> str:
    """给用户看的厂商错误码。没有，或不像错误码，返回空串。"""
    return next((c for c in _codes(body, message) if _PLAIN_CODE.fullmatch(c)), "")
