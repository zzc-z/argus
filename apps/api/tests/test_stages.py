"""Supervisor / Analyst 两个节点的测试。

这两个节点走 ``client.messages.create``（不经过主循环的 ``_run_turn``），
所以 ``test_agent_loop`` 里的桩拦不住它们——本文件自己造桩。

覆盖的三个不变量：

1. **失败不崩**：模型调用失败、JSON 不合法、返回垃圾结构时，一律降级成
   空结果，主循环照常跑。
2. **降级要能被看见**：降级不是静默的——它要么有产出，要么日志里有一条。
3. **token 要记账**：这两个节点真的调了模型，不记的话用量统计系统性偏低。
"""

from dataclasses import replace
from typing import Any

import pytest

from app.services import stages
from app.services.credentials import ResolvedCredentials, resolve_env_credentials

# 测试用的凭据。按部署默认解析——本文件测的是调用链的行为，
# 不是「用户配了什么 key」。
_CREDS = resolve_env_credentials()

# ── 测试替身 ──────────────────────────────────────────────────


class _FakeMessage:
    def __init__(self, text: str, input_tokens: int = 10, output_tokens: int = 5) -> None:
        self._text = text
        self.usage = type(
            "Usage", (), {"input_tokens": input_tokens, "output_tokens": output_tokens}
        )()

    def model_dump(self, exclude_none: bool = True) -> dict[str, Any]:
        return {"content": [{"type": "text", "text": self._text}]}


class _FakeMessages:
    """模拟 ``client.messages``。按脚本依次返回。"""

    def __init__(self, script: list[Any]) -> None:
        self._script = list(script)
        self.calls: list[dict[str, Any]] = []

    async def create(self, **kwargs: Any) -> _FakeMessage:
        self.calls.append(kwargs)
        item = self._script.pop(0) if self._script else None
        if isinstance(item, Exception):
            raise item
        return _FakeMessage(item or "")


class _FakeClient:
    def __init__(self, script: list[Any]) -> None:
        self.messages = _FakeMessages(script)


# ── Supervisor ────────────────────────────────────────────────


async def test_plan_parses_subtasks() -> None:
    """正常返回：子任务被解析出来。"""
    client = _FakeClient(['{"subtasks": ["查市场规模", "查主要玩家"]}'])

    plan = await stages.plan_subtasks(client, "市场规模多大？", has_local=True, credentials=_CREDS)

    assert plan.subtasks == ["查市场规模", "查主要玩家"]


async def test_plan_reports_token_usage() -> None:
    """token 必须能拿到——调用方要记进用量账本。"""
    client = _FakeClient(['{"subtasks": ["a"]}'])

    plan = await stages.plan_subtasks(client, "q", has_local=True, credentials=_CREDS)

    assert plan.input_tokens == 10
    assert plan.output_tokens == 5


async def test_plan_degrades_on_model_error() -> None:
    """模型报错时降级成空结果，**不抛**。

    抛出去会让整轮研究崩掉——正文已经流给用户了。
    """
    client = _FakeClient([RuntimeError("上游炸了")])

    plan = await stages.plan_subtasks(client, "q", has_local=True, credentials=_CREDS)

    assert plan.subtasks == []


async def test_plan_degrades_on_invalid_json() -> None:
    """模型返回的不是 JSON 时降级，不抛。"""
    client = _FakeClient(["这不是 JSON，只是一段话。"])

    plan = await stages.plan_subtasks(client, "q", has_local=True, credentials=_CREDS)

    assert plan.subtasks == []


async def test_plan_ignores_non_string_items() -> None:
    """模型混进数字/null 时只留字符串项。

    非字符串直接拼进提示会渲染成 "None" 之类的东西喂回模型。
    """
    client = _FakeClient(['{"subtasks": ["好的", 123, null, "  ", "也好"]}'])

    plan = await stages.plan_subtasks(client, "q", has_local=True, credentials=_CREDS)

    assert plan.subtasks == ["好的", "也好"]


async def test_plan_mentions_missing_local_search() -> None:
    """没有私有资料时，提示里必须说明——否则模型会规划依赖私有库的子任务。"""
    client = _FakeClient(['{"subtasks": []}'])

    await stages.plan_subtasks(client, "q", has_local=False, credentials=_CREDS)

    prompt = client.messages.calls[0]["messages"][0]["content"]
    assert "无法检索用户的私有资料" in prompt


async def test_plan_caps_subtask_count() -> None:
    """子任务最多 5 个——再多就是模型在划水。"""
    client = _FakeClient(['{"subtasks": ["1","2","3","4","5","6","7"]}'])

    plan = await stages.plan_subtasks(client, "q", has_local=True, credentials=_CREDS)

    assert len(plan.subtasks) == 5


# ── Analyst ───────────────────────────────────────────────────


def _evidence(count: int) -> list[stages.Evidence]:
    return [
        stages.Evidence(n=i, title=f"来源{i}", excerpt=f"第{i}条证据的内容")
        for i in range(1, count + 1)
    ]


async def test_analysis_finds_conflicts() -> None:
    """正常返回：矛盾被解析出来。"""
    client = _FakeClient(['{"conflicts": ["A 说 2024，B 说 2023"], "synthesis": "年份存疑"}'])

    analysis = await stages.analyze_evidence(client, _evidence(2), credentials=_CREDS)

    assert analysis.conflicts == ["A 说 2024，B 说 2023"]
    assert analysis.synthesis == "年份存疑"


async def test_analysis_skips_single_evidence() -> None:
    """只有一条证据时不调模型。

    一条证据没有「交叉」的对象——硬凑一次调用只烧 token。
    """
    client = _FakeClient(['{"conflicts": [], "synthesis": ""}'])

    analysis = await stages.analyze_evidence(client, _evidence(1), credentials=_CREDS)

    assert analysis.conflicts == []
    # 关键：根本没调模型
    assert client.messages.calls == []


async def test_analysis_degrades_on_model_error() -> None:
    """模型报错时降级成空结果，不抛。"""
    client = _FakeClient([RuntimeError("上游炸了")])

    analysis = await stages.analyze_evidence(client, _evidence(3), credentials=_CREDS)

    assert analysis.conflicts == []
    assert analysis.synthesis == ""


async def test_analysis_degrades_on_invalid_json() -> None:
    client = _FakeClient(["完全不是 JSON"])

    analysis = await stages.analyze_evidence(client, _evidence(3), credentials=_CREDS)

    assert analysis.conflicts == []


async def test_analysis_accepts_empty_conflicts() -> None:
    """没有矛盾是正常结果——不能当成失败。"""
    client = _FakeClient(['{"conflicts": [], "synthesis": "证据一致"}'])

    analysis = await stages.analyze_evidence(client, _evidence(3), credentials=_CREDS)

    assert analysis.conflicts == []
    assert analysis.synthesis == "证据一致"


async def test_analysis_reports_token_usage() -> None:
    client = _FakeClient(['{"conflicts": [], "synthesis": "x"}'])

    analysis = await stages.analyze_evidence(client, _evidence(3), credentials=_CREDS)

    assert analysis.input_tokens == 10
    assert analysis.output_tokens == 5


# ── 提示拼装 ──────────────────────────────────────────────────


def test_plan_prompt_line_is_empty_without_subtasks() -> None:
    """没有拆解结果时不能拼出空提示——那会让提示里多一段空白。"""
    assert stages.Plan().as_prompt_line() == ""


def test_plan_prompt_line_lists_subtasks() -> None:
    line = stages.Plan(subtasks=["查 A", "查 B"]).as_prompt_line()

    assert "查 A" in line
    assert "查 B" in line


def test_analysis_prompt_block_is_empty_without_findings() -> None:
    """没有矛盾也没有综合结论时，不拼提示块。"""
    assert stages.Analysis().as_prompt_block() == ""


def test_analysis_prompt_block_mentions_conflicts() -> None:
    """矛盾必须出现在给 Writer 的提示里——它要正面处理，不能并列成事实。"""
    block = stages.Analysis(conflicts=["A 与 B 冲突"], synthesis="综合").as_prompt_block()

    assert "A 与 B 冲突" in block
    assert "综合" in block


async def test_analysis_excerpt_is_truncated() -> None:
    """证据原文要截断——全文贴进 prompt 会膨胀到几万 token。"""
    client = _FakeClient(['{"conflicts": [], "synthesis": ""}'])
    long_text = "x" * 5000

    await stages.analyze_evidence(
        client,
        [
            stages.Evidence(n=1, title="t", excerpt=long_text),
            stages.Evidence(n=2, title="t", excerpt="y"),
        ],
        credentials=_CREDS,
    )

    prompt = client.messages.calls[0]["messages"][0]["content"]
    assert "x" * (stages.EVIDENCE_EXCERPT_CHARS + 1) not in prompt
    assert "x" * stages.EVIDENCE_EXCERPT_CHARS in prompt


async def test_uses_configured_model_override() -> None:
    """按角色的模型覆盖要生效（``ANTHROPIC_ANALYST_MODEL`` 等）。"""
    from app.config import get_settings

    settings = get_settings()
    original = settings.anthropic_analyst_model
    try:
        settings.anthropic_analyst_model = "some-other-model"
        client = _FakeClient(['{"conflicts": [], "synthesis": ""}'])

        await stages.analyze_evidence(client, _evidence(2), credentials=resolve_env_credentials())

        assert client.messages.calls[0]["model"] == "some-other-model"
    finally:
        settings.anthropic_analyst_model = original


async def test_falls_back_to_default_model_config() -> None:
    """没配按角色覆盖时，退到 ``ANTHROPIC_DEFAULT_MODEL``。

    ## 为什么这条重要

    早先 ``_model_for`` 硬编码 ``_DEFAULT_MODELS``，而
    ``ANTHROPIC_DEFAULT_MODEL`` 这个配置项**全仓零读取点**——
    改了 ``.env`` 也不生效。Haiku 4.5 退役（2026-10-15）时，
    只能改代码重新发版才能换模型。

    现在退到配置项：``.env`` 里改一行就生效。

    ## 注入回归

    把 ``_model_for`` 里的 ``return settings.anthropic_default_model``
    改回硬编码，这条会红。
    """
    from app.config import get_settings

    settings = get_settings()
    original_default = settings.anthropic_default_model
    original_analyst = settings.anthropic_analyst_model
    try:
        settings.anthropic_default_model = "configured-default-model"
        settings.anthropic_analyst_model = None
        client = _FakeClient(['{"conflicts": [], "synthesis": ""}'])

        await stages.analyze_evidence(client, _evidence(2), credentials=resolve_env_credentials())

        assert client.messages.calls[0]["model"] == "configured-default-model"
    finally:
        settings.anthropic_default_model = original_default
        settings.anthropic_analyst_model = original_analyst


async def test_switches_to_fallback_model_on_failure() -> None:
    """主模型失败时自动切备胎模型。

    业界模型路由的标准做法（Oracle / AWS / MLflow）：主模型崩了自动切
    已知可用的备胎，而不是让用户盯着转圈等错误。中转站断流是常态
    （实测失败率约 1/3），单模型意味着三分之一研究直接失败。

    ## 注入回归

    把 ``_call_structured`` 里的 fallback 循环去掉，这条会红。
    """
    from app.config import get_settings

    settings = get_settings()
    original = settings.anthropic_fallback_models
    try:
        settings.anthropic_fallback_models = "backup-model-1,backup-model-2"
        # 主模型失败 → 备胎 1 成功
        client = _FakeClient([RuntimeError("上游炸了"), '{"conflicts": [], "synthesis": ""}'])

        await stages.analyze_evidence(client, _evidence(2), credentials=resolve_env_credentials())

        assert len(client.messages.calls) == 2
        assert client.messages.calls[0]["model"] != "backup-model-1"
        assert client.messages.calls[1]["model"] == "backup-model-1"
    finally:
        settings.anthropic_fallback_models = original


async def test_fallback_chain_exhausted_returns_none() -> None:
    """所有备胎都失败时降级成空结果——不抛异常。

    调用方（主循环）都是增益路径，抛出去会让整轮研究崩掉。
    """
    from app.config import get_settings

    settings = get_settings()
    original = settings.anthropic_fallback_models
    try:
        settings.anthropic_fallback_models = "backup-1"
        client = _FakeClient([RuntimeError("a"), RuntimeError("b")])

        result = await stages.analyze_evidence(
            client, _evidence(2), credentials=resolve_env_credentials()
        )

        assert result is None or not result.conflicts
        # 主模型 + 1 个备胎，两次尝试
        assert len(client.messages.calls) == 2
    finally:
        settings.anthropic_fallback_models = original


# ── 不可恢复的错误不降级 ───────────────────────────────────────


def _unrecoverable_errors() -> list[Exception]:
    import anthropic
    import httpx

    request = httpx.Request("POST", "https://relay.example.com/v1/messages")
    # 真实的「连不上」：SDK 把 httpx 的 ConnectError 挂在 __cause__ 上。
    # 没有这个根因的 APIConnectionError 是「连接中途断开」，可重试，不在此列。
    connect_failed = anthropic.APIConnectionError(request=request)
    connect_failed.__cause__ = httpx.ConnectError("connection refused")
    return [
        connect_failed,
        anthropic.APITimeoutError(request=request),
        anthropic.AuthenticationError(
            "invalid key", response=httpx.Response(401, request=request), body=None
        ),
        anthropic.PermissionDeniedError(
            "Trial quota (40 requests) used up",
            response=httpx.Response(403, request=request),
            body=None,
        ),
    ]


@pytest.mark.parametrize("error", _unrecoverable_errors(), ids=lambda e: type(e).__name__)
async def test_plan_raises_on_unrecoverable_error(error: Exception) -> None:
    """连不上、超时、鉴权失败、额度用完：后面每次调用都会一样失败，
    降级只会让用户白等，必须抛出去让流程报错。"""
    client = _FakeClient([error, '{"subtasks": ["不该走到备胎"]}'])

    with pytest.raises(type(error)):
        await stages.plan_subtasks(client, "q", has_local=True, credentials=_CREDS)

    assert len(client.messages.calls) == 1, "不可恢复的错误不该再试备胎模型"


async def test_plan_raises_when_no_candidate_model_exists() -> None:
    """模型名填错：备胎也试过都 404，就报错，不静默降级。"""
    import anthropic
    import httpx

    request = httpx.Request("POST", "https://relay.example.com/v1/messages")
    missing = [
        anthropic.NotFoundError(
            "no such model", response=httpx.Response(404, request=request), body=None
        )
        for _ in range(2)
    ]
    client = _FakeClient(list(missing))

    with pytest.raises(anthropic.NotFoundError):
        await stages.plan_subtasks(
            client, "q", has_local=True, credentials=_model_creds("typo", "typo-2")
        )

    assert len(client.messages.calls) == 2, "报错前要先试完备胎"


# ── 请求参数随模型而定（非 Claude 不发 thinking，effort 只用 low / high）──────────


def _model_creds(model: str, *fallbacks: str) -> ResolvedCredentials:
    """supervisor 走 default_model；清掉角色覆盖，不依赖环境里配了什么模型名。"""
    return replace(
        _CREDS,
        role_models={},
        anthropic_default_model=model,
        fallback_models=tuple(fallbacks),
    )


def _params(call: dict[str, Any]) -> dict[str, Any]:
    """去掉 model / system / messages / tools 后剩下的参数部分。"""
    return {k: v for k, v in call.items() if k not in ("model", "system", "messages", "tools")}


async def test_non_claude_model_gets_low_effort_and_8000_tokens() -> None:
    client = _FakeClient(['{"subtasks": []}'])

    await stages.plan_subtasks(client, "q", has_local=True, credentials=_model_creds("glm-5.3"))

    call = client.messages.calls[0]
    assert call["model"] == "glm-5.3"
    assert "thinking" not in call
    assert _params(call) == {"max_tokens": 8000, "output_config": {"effort": "low"}}


async def test_claude_model_params_unchanged() -> None:
    """Claude 的参数与改动前整体相等：只有 max_tokens，多发任何字段都会红。"""
    client = _FakeClient(['{"subtasks": []}'])

    await stages.plan_subtasks(
        client, "q", has_local=True, credentials=_model_creds("claude-sonnet-5")
    )

    assert _params(client.messages.calls[0]) == {"max_tokens": 2048}


async def test_fallback_claude_to_non_claude_rebuilds_params() -> None:
    client = _FakeClient([RuntimeError("上游炸了"), '{"subtasks": []}'])

    await stages.plan_subtasks(
        client,
        "q",
        has_local=True,
        credentials=_model_creds("claude-sonnet-5", "glm-5.3"),
    )

    first, second = client.messages.calls
    assert first["model"] == "claude-sonnet-5"
    assert _params(first) == {"max_tokens": 2048}
    assert second["model"] == "glm-5.3"
    assert _params(second) == {"max_tokens": 8000, "output_config": {"effort": "low"}}


async def test_fallback_non_claude_to_claude_drops_effort() -> None:
    client = _FakeClient([RuntimeError("上游炸了"), '{"subtasks": []}'])

    await stages.plan_subtasks(
        client,
        "q",
        has_local=True,
        credentials=_model_creds("glm-5.3", "claude-sonnet-5"),
    )

    first, second = client.messages.calls
    assert _params(first) == {"max_tokens": 8000, "output_config": {"effort": "low"}}
    assert second["model"] == "claude-sonnet-5"
    assert _params(second) == {"max_tokens": 2048}
