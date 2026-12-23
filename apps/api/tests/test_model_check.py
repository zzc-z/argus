"""「测试连接」接口：用真 SDK 加假端点，看实际发出去的请求和返回给页面的结果。"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from dataclasses import replace
from typing import Any

import httpx2
import pytest
from anthropic import AsyncAnthropic
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.credentials import ProviderCredentials
from app.services import agent_turn, model_check
from app.services.credentials import ResolvedCredentials, resolve_env_credentials
from app.services.model_check import CheckInProgressError, check_models
from app.services.secret_store import encrypt_secret
from tests.test_credentials import _login

URL = "/api/v1/settings/credentials/test"
KEY = "sk-user-own-key"

Reply = Callable[[dict[str, Any]], httpx2.Response]


def _error(status: int, message: str = "upstream-secret-detail", **fields: Any) -> httpx2.Response:
    return httpx2.Response(status, json={"error": {"message": message, **fields}})


def _answer(body: dict[str, Any], *, call_tool: bool = True) -> httpx2.Response:
    """一个正常的模型：带工具且还没拿到结果时调用工具，否则回一个字。"""
    wants_tool = call_tool and "tools" in body and len(body["messages"]) == 1
    block = (
        {"type": "tool_use", "id": "t1", "name": "echo", "input": {"text": "ok"}}
        if wants_tool
        else {"type": "text", "text": "好"}
    )
    message = {
        "id": "m",
        "type": "message",
        "role": "assistant",
        "model": body["model"],
        "content": [block],
        "stop_reason": "tool_use" if wants_tool else "end_turn",
        "stop_sequence": None,
        "usage": {"input_tokens": 1, "output_tokens": 1},
    }
    if not body.get("stream"):
        return httpx2.Response(200, json=message)
    start = {**block, "input": {}} if wants_tool else {**block, "text": ""}
    delta = (
        {"type": "input_json_delta", "partial_json": json.dumps({"text": "ok"})}
        if wants_tool
        else {"type": "text_delta", "text": "好"}
    )
    events = [
        {"type": "message_start", "message": {**message, "content": [], "stop_reason": None}},
        {"type": "content_block_start", "index": 0, "content_block": start},
        {"type": "content_block_delta", "index": 0, "delta": delta},
        {"type": "content_block_stop", "index": 0},
        {
            "type": "message_delta",
            "delta": {"stop_reason": message["stop_reason"], "stop_sequence": None},
            "usage": {"output_tokens": 1},
        },
        {"type": "message_stop"},
    ]
    sse = "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events)
    return httpx2.Response(200, text=sse, headers={"content-type": "text/event-stream"})


def _upstream(monkeypatch: pytest.MonkeyPatch, reply: Reply) -> list[dict[str, Any]]:
    """把模型服务换成假端点，返回收到的请求体。"""
    seen: list[dict[str, Any]] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        body = json.loads(request.content)
        seen.append(body)
        return reply(body)

    def fake_client(credentials: ResolvedCredentials) -> AsyncAnthropic:
        assert credentials.anthropic_api_key == KEY
        return AsyncAnthropic(
            api_key=KEY,
            base_url=credentials.anthropic_base_url,
            http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)),
        )

    monkeypatch.setattr(model_check, "get_anthropic_client", fake_client)
    return seen


async def _saved(client: TestClient, db: AsyncSession, **models: str) -> None:
    """登录，并存好自己的 key、地址和模型名。"""
    user_id = await _login(client, db)
    db.add(
        ProviderCredentials(
            user_id=user_id,
            scope="user",
            anthropic_api_key=encrypt_secret(KEY),
            anthropic_base_url="https://relay.test/v1",
            **models,
        )
    )
    await db.commit()


def _creds() -> ResolvedCredentials:
    return replace(
        resolve_env_credentials(),
        anthropic_api_key=KEY,
        anthropic_base_url="https://relay.test",
        anthropic_complex_model="glm-5.3",
        anthropic_default_model="glm-5.3",
        role_models={},
        fallback_models=("backup",),
    )


def test_requires_login(client: TestClient) -> None:
    assert client.post(URL).status_code == 401


async def test_shared_key_is_never_used(
    client: TestClient, api_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """只有共享 key 时直接拒绝，一个请求都不发。"""
    monkeypatch.setattr(get_settings(), "anthropic_api_key", SecretStr("sk-deploy"))
    seen = _upstream(monkeypatch, _answer)
    await _login(client, api_db)

    resp = client.post(URL)

    assert resp.status_code == 400
    assert "保存" in resp.json()["detail"]
    assert seen == []


async def test_one_model_name_is_tested_once_with_tools(
    client: TestClient, api_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen = _upstream(monkeypatch, _answer)
    await _saved(client, api_db, anthropic_complex_model="glm-5.3")

    resp = client.post(URL)

    assert resp.status_code == 200
    body = resp.json()
    assert body["request_url"] == "https://relay.test/v1/messages"
    [row] = body["results"]
    assert (row["role"], row["model"], row["ok"], row["supports_tools"]) == (
        "complex",
        "glm-5.3",
        True,
        True,
    )
    assert (row["error_code"], row["message"]) == (None, None)
    # 第二轮要把工具结果传回去，这正是有的模型不收的那一步。
    assert len(seen) == 2
    assert seen[1]["messages"][-1]["content"][0]["type"] == "tool_result"


async def test_each_different_model_gets_its_own_row(
    client: TestClient, api_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """一个模型名填错不影响另外两行，也不让接口失败；上游原文和 key 不进响应。"""

    def reply(body: dict[str, Any]) -> httpx2.Response:
        return _error(404) if body["model"] == "typo" else _answer(body)

    _upstream(monkeypatch, reply)
    await _saved(
        client,
        api_db,
        anthropic_complex_model="glm-5.3",
        anthropic_default_model="typo",
        anthropic_critic_model="glm-lite",
    )

    resp = client.post(URL)

    assert resp.status_code == 200
    rows = resp.json()["results"]
    assert [(r["role"], r["model"], r["ok"], r["error_code"]) for r in rows] == [
        ("complex", "glm-5.3", True, None),
        ("default", "typo", False, "llm_model_not_found"),
        ("critic", "glm-lite", True, None),
    ]
    assert [r["supports_tools"] for r in rows] == [True, None, None]
    assert "upstream-secret-detail" not in resp.text
    assert KEY not in resp.text


async def test_bad_key_is_reported_in_the_row(
    client: TestClient, api_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen = _upstream(monkeypatch, lambda _: _error(401))
    await _saved(client, api_db, anthropic_complex_model="glm-5.3")

    resp = client.post(URL)

    assert resp.status_code == 200
    [row] = resp.json()["results"]
    assert (row["ok"], row["error_code"]) == (False, "llm_auth_failed")
    assert len(seen) == 1


def _rejects_tools(body: dict[str, Any]) -> httpx2.Response:
    """带工具就回 404 的线路，看起来和模型名填错一样。"""
    return _error(404) if "tools" in body else _answer(body)


@pytest.mark.parametrize("reply", [lambda b: _answer(b, call_tool=False), _rejects_tools])
async def test_model_without_tools_is_not_an_error(
    reply: Reply, monkeypatch: pytest.MonkeyPatch
) -> None:
    _upstream(monkeypatch, reply)

    [row] = await check_models(1, _creds())

    assert (row.ok, row.supports_tools, row.error_code) == (True, False, None)
    assert "工具" in (row.message or "")


async def test_wrong_model_name_keeps_the_original_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """模型名真的不对：去掉工具再试也失败，报的仍是模型不存在。"""
    _upstream(monkeypatch, lambda _: _error(404))

    [row] = await check_models(1, _creds())

    assert (row.ok, row.supports_tools, row.error_code) == (False, None, "llm_model_not_found")


@pytest.mark.parametrize("status", [429, 500])
async def test_failure_is_not_retried(status: int, monkeypatch: pytest.MonkeyPatch) -> None:
    """只发一次：免费额度按次数算。"""
    seen = _upstream(monkeypatch, lambda _: _error(status))

    [row] = await check_models(1, _creds())

    assert row.ok is False
    assert [body["model"] for body in seen] == ["glm-5.3"]


async def test_dropped_connection_does_not_switch_to_a_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """研究时断流会换备用模型；测试时换了，就会把别的模型能用报成这个模型能用。"""

    def reply(body: dict[str, Any]) -> httpx2.Response:
        if body["model"] == "glm-5.3":
            raise httpx2.RemoteProtocolError("peer closed connection")
        return _answer(body)

    monkeypatch.setattr(agent_turn, "STREAM_INTERRUPT_BACKOFF_SECONDS", 0)
    seen = _upstream(monkeypatch, reply)

    [row] = await check_models(1, _creds())

    assert row.ok is False
    assert {body["model"] for body in seen} == {"glm-5.3"}


async def test_rejected_tool_result_is_a_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """会调用工具但不收工具结果：研究第二轮就会失败，不能报成能用。"""
    _upstream(monkeypatch, lambda b: _answer(b) if len(b["messages"]) == 1 else _error(400))

    [row] = await check_models(1, _creds())

    assert (row.ok, row.error_code) == (False, "llm_bad_request")


async def test_slow_model_is_reported_as_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    async def hang(*_args: object) -> bool:
        await asyncio.sleep(60)
        return True

    monkeypatch.setattr(model_check, "CHECK_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(model_check, "_check_tools", hang)
    _upstream(monkeypatch, _answer)

    [row] = await check_models(1, _creds())

    assert (row.ok, row.error_code) == (False, "llm_timeout")


async def test_second_check_waits_for_the_first(monkeypatch: pytest.MonkeyPatch) -> None:
    """同一用户同时只跑一次；别的用户不受影响；中途取消后能重新开始。"""
    entered = asyncio.Event()

    async def hang(*_args: object) -> bool:
        entered.set()
        await asyncio.sleep(60)
        return True

    _upstream(monkeypatch, _answer)
    with monkeypatch.context() as patch:
        patch.setattr(model_check, "_check_tools", hang)
        first = asyncio.create_task(check_models(1, _creds()))
        await entered.wait()

        with pytest.raises(CheckInProgressError):
            await check_models(1, _creds())
        patch.undo()  # 恢复真函数，另一个用户能正常测完
        assert (await check_models(2, _creds()))[0].ok

        first.cancel()
        with pytest.raises(asyncio.CancelledError):
            await first

    assert (await check_models(1, _creds()))[0].ok


async def test_busy_check_answers_409(
    client: TestClient, api_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def busy(*_args: object) -> list[object]:
        raise CheckInProgressError

    monkeypatch.setattr("app.gateway.credentials.check_models", busy)
    await _saved(client, api_db, anthropic_complex_model="glm-5.3")

    assert client.post(URL).status_code == 409
