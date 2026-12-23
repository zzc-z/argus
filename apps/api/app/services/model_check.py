"""测试连接：用用户**已保存**的配置真发几次请求，逐个模型报告能不能用。

复杂任务模型跑两轮（要求调用工具 → 把结果传回去），因为研究主循环就是这样用它的：
有的模型能对话但不会调用工具，有的调用后不收工具结果。其余模型只发一次短请求。
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, replace
from typing import Any, Literal, cast

from anthropic import APIError, AsyncAnthropic

from app.services.agent_turn import TurnResult, _run_turn
from app.services.credentials import ResolvedCredentials
from app.services.errors import LLM_BAD_REQUEST, LLM_MODEL_NOT_FOUND, classify_llm_error
from app.services.llm import get_anthropic_client
from app.services.model_params import short_call_params
from app.services.tools import ToolSpec

logger = logging.getLogger(__name__)

# 所有模型同时测，所以单个模型的上限就是整次测试的上限。
CHECK_TIMEOUT_SECONDS = 90.0

_OFFICIAL_BASE_URL = "https://api.anthropic.com"

_NO_TOOLS_MESSAGE = "模型能连上，但没有调用工具，研究时查不了资料。请换一个支持工具调用的模型"

_ECHO_TOOL = ToolSpec(
    name="echo",
    description="原样返回传入的文字。用来确认工具调用是否正常。",
    input_schema={
        "type": "object",
        "properties": {"text": {"type": "string", "description": "要返回的文字"}},
        "required": ["text"],
    },
)
_TOOL_PROMPT = "这是一次连接测试。请调用 echo 工具，text 填 ok；拿到结果后只回复一个字：好。"
_SHORT_PROMPT = "这是一次连接测试，只回复一个字：好。"

ModelRole = Literal["complex", "default", "critic"]


class CheckInProgressError(RuntimeError):
    """这个用户的上一次测试还没结束。"""


@dataclass(frozen=True, slots=True)
class ModelCheck:
    """一个模型的测试结果。``supports_tools`` 只有复杂任务模型才测。"""

    role: ModelRole
    model: str
    ok: bool
    latency_ms: int
    supports_tools: bool | None = None
    error_code: str | None = None
    message: str | None = None


# 正在测试的用户。只在进程内有效，与 run 注册表同一个前提（单 worker）。
_checking: set[int] = set()


async def check_models(user_id: int, credentials: ResolvedCredentials) -> list[ModelCheck]:
    """逐个测试配置里不同的模型。同一用户同时只跑一次。"""
    if user_id in _checking:
        raise CheckInProgressError
    _checking.add(user_id)
    try:
        # SDK 不自动重试，免费额度按次数算；不换备用模型，要测的是用户填的这一个。
        # 连接中断时 _run_turn 仍会重发，与真正研究时一致。
        client = get_anthropic_client(credentials).with_options(max_retries=0)
        own = replace(credentials, fallback_models=())
        return list(
            await asyncio.gather(
                *(_check_one(client, own, role, model) for role, model in _distinct_models(own))
            )
        )
    finally:
        _checking.discard(user_id)


def request_url(credentials: ResolvedCredentials) -> str:
    """实际请求的完整地址，给用户核对用。"""
    return f"{credentials.anthropic_base_url or _OFFICIAL_BASE_URL}/v1/messages"


def _distinct_models(credentials: ResolvedCredentials) -> list[tuple[ModelRole, str]]:
    """不同的模型名各一行，角色取第一个用到它的。"""
    roles: tuple[tuple[ModelRole, str], ...] = (
        ("complex", credentials.anthropic_complex_model),
        ("default", credentials.anthropic_default_model),
        ("critic", credentials.critic_model),
    )
    models = [model for _, model in roles]
    return [pair for index, pair in enumerate(roles) if pair[1] not in models[:index]]


async def _check_one(
    client: AsyncAnthropic, credentials: ResolvedCredentials, role: ModelRole, model: str
) -> ModelCheck:
    started = time.monotonic()
    supports_tools: bool | None = None
    failure = None
    try:
        async with asyncio.timeout(CHECK_TIMEOUT_SECONDS):
            if role == "complex":
                supports_tools = await _check_tools(client, credentials)
            else:
                await _short_call(client, model)
    # 什么失败都是这次测试的结果，写在这一行里；漏掉一种就会让其它模型的结果也丢掉。
    except Exception as exc:
        logger.warning("测试连接失败（%s，模型 %s）：%s", role, model, type(exc).__name__)
        failure = classify_llm_error(exc)

    message = _NO_TOOLS_MESSAGE if supports_tools is False else None
    return ModelCheck(
        role=role,
        model=model,
        ok=failure is None,
        latency_ms=round((time.monotonic() - started) * 1000),
        supports_tools=supports_tools,
        error_code=failure.code if failure else None,
        message=failure.message if failure else message,
    )


async def _check_tools(client: AsyncAnthropic, credentials: ResolvedCredentials) -> bool:
    """让模型调用一次工具并收下结果。返回它会不会调用工具；请求失败时抛出。"""
    question = {"role": "user", "content": _TOOL_PROMPT}
    try:
        first = await _turn(client, [question], credentials)
    except Exception as exc:
        # 有的线路对「带工具的请求」直接回 400 / 404，看起来像模型名填错。
        # 不带工具再试一次：能通就说明名字没错，只是不支持工具。
        if classify_llm_error(exc).code not in (LLM_BAD_REQUEST, LLM_MODEL_NOT_FOUND):
            raise
        try:
            await _short_call(client, credentials.anthropic_complex_model)
        except APIError:
            raise exc from None
        return False

    if not first.tool_calls:
        return False
    results = [
        {"type": "tool_result", "tool_use_id": call["id"], "content": "ok"}
        for call in first.tool_calls
    ]
    await _turn(
        client,
        [
            question,
            {"role": "assistant", "content": first.content},
            {"role": "user", "content": results},
        ],
        credentials,
    )
    return True


async def _turn(
    client: AsyncAnthropic, messages: list[dict[str, Any]], credentials: ResolvedCredentials
) -> TurnResult:
    """跑一轮研究主循环用的请求，只取收尾结果。"""
    result: TurnResult | None = None
    async for chunk in _run_turn(client, messages, (_ECHO_TOOL,), credentials):
        if chunk.kind == "result":
            result = chunk.result
    assert result is not None  # _run_turn 正常结束时最后一个片段一定是 result
    return result


async def _short_call(client: AsyncAnthropic, model: str) -> None:
    request: dict[str, Any] = {
        "model": model,
        "messages": [{"role": "user", "content": _SHORT_PROMPT}],
        **short_call_params(model, 64),
    }
    await client.messages.create(**cast("Any", request))


__all__ = ["CheckInProgressError", "ModelCheck", "ModelRole", "check_models", "request_url"]
