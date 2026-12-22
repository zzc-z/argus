"""凭据解析的优先级测试。

## 为什么这些要单独测

「用户配的」与「部署默认的」谁优先，是这个功能的核心语义。
写错时的症状**不明显**：功能「能用」，只是用的不是你配的那把——
用户会以为自己的配置没生效，而代码不会报任何错。

三条规则：

1. 用户配了某项 → 用用户的
2. 用户没配 → 用部署默认
3. **用户的 complex 与 critic 的联动**——用户换了 complex 却没换 critic 时，
   critic 必须跟着走（否则 critic 还在用部署的旧型号，而页面上看不出来）
"""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

import pytest
from pydantic import SecretStr

from app.config import get_settings
from app.services import llm
from app.services.credentials import (
    CredentialLayer,
    _build,
    _normalize_model_base_url,
    resolve_env_credentials,
)


def _creds(
    *,
    complex_model: str | None = None,
    default_model: str | None = None,
    critic_model: str | None = None,
    anthropic_key: str | None = None,
    tavily_key: str | None = None,
) -> Any:
    """造一份「用户层」的值，走真实的合并逻辑。

    **不能**用 ``dataclasses.replace``——那会绕过 ``_build``，
    派生字段（critic 的回落）就不会被重新算。测试要走真实路径。
    """
    return _build(
        user=CredentialLayer(
            anthropic_key=anthropic_key,
            complex_model=complex_model,
            default_model=default_model,
            critic_model=critic_model,
            tavily_key=tavily_key,
        )
    )


# ── 用户优先 ───────────────────────────────────────────────────


def test_user_key_wins_over_env_key() -> None:
    """用户配的 key 覆盖部署默认的。"""
    creds = _creds(anthropic_key="sk-user", tavily_key="tvly-user")
    assert creds.anthropic_api_key == "sk-user"
    assert creds.tavily_api_key == "tvly-user"
    assert creds.anthropic_key_source == "user"
    assert creds.tavily_key_source == "user"


def test_env_key_used_when_user_has_none() -> None:
    """用户没配 → 用部署默认的，source 是 env。"""
    settings = get_settings()
    original = settings.anthropic_api_key
    try:
        settings.anthropic_api_key = type(original)("sk-from-env") if original else None
        creds = _creds()
        if settings.anthropic_api_key is not None:
            assert creds.anthropic_api_key == "sk-from-env"
            assert creds.anthropic_key_source == "env"
    finally:
        settings.anthropic_api_key = original


# ── critic 与 complex 的联动 ───────────────────────────────────


def test_critic_follows_user_complex_model() -> None:
    """**用户配了 complex 却没配 critic → critic 跟着 complex 走。**

    回归场景：用户把模型从 claude-sonnet-5 换成 claude-opus-5-5，
    critic 却还在用部署里的 claude-sonnet-5。页面显示「Critic 模型」
    与「复杂任务模型」不同——看上去正常（以为是有意配的），
    实际 critic 用的是部署者配的旧型号。

    这条钉住：**用户配了 complex 时，critic 必须跟着用户走**。
    """
    creds = _creds(complex_model="claude-opus-5-5")
    assert creds.anthropic_complex_model == "claude-opus-5-5"
    assert creds.critic_model == "claude-opus-5-5"
    assert creds.model_for("critic") == "claude-opus-5-5"


def test_user_critic_model_wins_over_everything() -> None:
    """用户显式配了 critic → 用用户的，与 complex 无关。"""
    creds = _creds(complex_model="claude-opus-5-5", critic_model="claude-haiku-5-5")
    assert creds.critic_model == "claude-haiku-5-5"


def test_env_critic_does_not_apply_when_user_configured_complex() -> None:
    """**用户配了 complex 时，env 的 critic 覆盖不再适用。**

    env 的 critic 是部署者给**默认那套**配的，不是给用户这套配的。
    用户配了 complex 却让 critic 跟着 env 走，等于用户的配置只生效一半。
    """
    settings = get_settings()
    original = settings.anthropic_critic_model
    try:
        settings.anthropic_critic_model = "env-critic-model"
        creds = _creds(complex_model="user-complex-model")
        assert creds.critic_model == "user-complex-model"
    finally:
        settings.anthropic_critic_model = original


def test_env_critic_applies_when_user_configured_nothing() -> None:
    """用户什么都没配 → env 的 critic 照旧生效（既有行为不变）。"""
    settings = get_settings()
    original = settings.anthropic_critic_model
    try:
        settings.anthropic_critic_model = "env-critic-model"
        creds = _creds()
        assert creds.critic_model == "env-critic-model"
    finally:
        settings.anthropic_critic_model = original


def test_critic_model_is_single_source_of_truth() -> None:
    """critic 的型号只有**一处**存着。

    以前它同时是个字段和 ``role_models["critic"]`` 里的一项——
    改了一处忘了另一处，页面显示的与实际调用的就分家了。
    """
    creds = _creds(complex_model="single-source-model")
    assert creds.critic_model == creds.role_models["critic"]


# ── 其它角色的回落 ─────────────────────────────────────────────


def test_other_roles_fall_back_to_default_model() -> None:
    """supervisor / analyst 等角色没覆盖时退到 default_model。"""
    creds = _creds(default_model="my-default-model")
    assert creds.model_for("supervisor") == "my-default-model"
    assert creds.model_for("analyst") == "my-default-model"
    assert creds.model_for("researcher") == "my-default-model"
    assert creds.model_for("summarizer") == "my-default-model"


def test_user_default_model_wins_over_env_default() -> None:
    """用户配的 default 覆盖部署默认的。"""
    creds = _creds(default_model="my-default-model")
    assert creds.anthropic_default_model == "my-default-model"
    assert creds.model_for("analyst") == "my-default-model"


def test_env_role_override_still_applies() -> None:
    """**按角色的 env 覆盖照旧生效**——那是部署级的调参项。

    用户可配的是 complex / default / critic 三个「任务级默认」；
    supervisor / analyst 这类角色覆盖是部署者的事，页面上不暴露，
    但也不能因此失效。
    """
    settings = get_settings()
    original = settings.anthropic_analyst_model
    try:
        settings.anthropic_analyst_model = "env-analyst-model"
        creds = _creds(default_model="my-default-model")
        assert creds.model_for("analyst") == "env-analyst-model"
    finally:
        settings.anthropic_analyst_model = original


# ── base_url 归一 ──────────────────────────────────────────────


def test_base_url_trailing_slash_is_stripped() -> None:
    """尾部斜杠被去掉。"""
    from app.services.credentials import _normalize_base_url

    assert _normalize_base_url("https://relay.test/") == "https://relay.test"
    assert _normalize_base_url("https://relay.test///") == "https://relay.test"
    assert _normalize_base_url("  https://relay.test/  ") == "https://relay.test"
    assert _normalize_base_url(None) is None
    assert _normalize_base_url("   ") is None


# ── 空值归一 ───────────────────────────────────────────────────


def test_blank_user_value_is_treated_as_missing() -> None:
    """空串等于没配——页面回显时不能显示成「已配置」但调不通。"""
    from app.services.credentials import _clean

    assert _clean("") is None
    assert _clean("   ") is None
    assert _clean(None) is None
    assert _clean("  x  ") == "x"


def test_blank_user_value_falls_back_to_env() -> None:
    """用户那格填了空格 → 当没配 → 用部署默认。"""
    creds = _build(user=CredentialLayer(anthropic_key="   "))
    # 空串被 _clean 归一成 None，于是这里应该是 env 的值（或 None）
    settings = get_settings()
    env_value = (
        settings.anthropic_api_key.get_secret_value() if settings.anthropic_api_key else None
    )
    assert creds.anthropic_api_key == env_value
    assert creds.anthropic_key_source in {"env", "none"}


# ── 备胎模型链 ─────────────────────────────────────────────────


def test_fallback_models_parsed_from_env() -> None:
    """备胎链从 env 解析，逗号分隔、去空白、丢掉空项。"""
    settings = get_settings()
    original = settings.anthropic_fallback_models
    try:
        settings.anthropic_fallback_models = "backup-1, backup-2 ,"
        creds = resolve_env_credentials()
        assert creds.fallback_models == ("backup-1", "backup-2")
    finally:
        settings.anthropic_fallback_models = original


def test_empty_fallback_models_is_empty_tuple() -> None:
    """没配备胎 → 空元组（不是空列表——类型要一致）。"""
    settings = get_settings()
    original = settings.anthropic_fallback_models
    try:
        settings.anthropic_fallback_models = ""
        creds = resolve_env_credentials()
        assert creds.fallback_models == ()
    finally:
        settings.anthropic_fallback_models = original


# ── 非 Claude 模型：部署层的 Claude 名字不能混进来 ───────────────

_ROLES = ("supervisor", "researcher", "analyst", "summarizer", "writer", "critic")
_UNRELATED = ("embedding", "tavily", "firecrawl")


@pytest.fixture
def claude_deployment(monkeypatch: pytest.MonkeyPatch) -> None:
    """部署层全配成 Claude：三个模型名、备用模型、critic 与各角色覆盖。"""
    settings = get_settings()
    monkeypatch.setattr(settings, "anthropic_complex_model", "claude-env-complex")
    monkeypatch.setattr(settings, "anthropic_default_model", "claude-env-default")
    monkeypatch.setattr(settings, "anthropic_critic_model", "claude-env-critic")
    monkeypatch.setattr(settings, "anthropic_fallback_models", "claude-env-fb1,claude-env-fb2")
    for role in _ROLES:
        name = f"anthropic_{role}_model"
        if role not in {"writer", "critic"} and hasattr(settings, name):
            monkeypatch.setattr(settings, name, f"claude-env-{role}")


def _model_text(creds: Any) -> str:
    """整份结果转小写文本，供「不含 claude」断言。

    用 ``asdict`` 展开所有字段；嵌入 / Tavily / Firecrawl 与模型名无关，
    它们的 env 值不能让断言误报，所以剔掉。
    """
    data = {k: v for k, v in asdict(creds).items() if not any(u in k for u in _UNRELATED)}
    return repr(data).lower()


_GLM_USER = CredentialLayer(
    anthropic_key="sk-user",
    anthropic_base_url="https://open.bigmodel.cn/api/anthropic",
    complex_model="glm-5.3",
)


def test_non_claude_user_model_drops_every_deployment_name(claude_deployment: None) -> None:
    """用户只填 key、地址和 glm：三个模型名、各角色都是 glm，备用模型为空。"""
    creds = _build(user=_GLM_USER)
    assert creds.anthropic_complex_model == "glm-5.3"
    assert creds.anthropic_default_model == "glm-5.3"
    assert creds.critic_model == "glm-5.3"
    assert {role: creds.model_for(role) for role in _ROLES} == dict.fromkeys(_ROLES, "glm-5.3")
    assert creds.fallback_models == ()
    assert "claude" not in _model_text(creds)


def test_user_default_model_is_used_for_decomposition_but_not_critic(
    claude_deployment: None,
) -> None:
    """用户另填了简单任务模型：拆解用它，引用核对仍跟复杂任务模型。"""
    layer = CredentialLayer(
        anthropic_key="sk-user", complex_model="glm-5.3", default_model="glm-5.3-flash"
    )
    creds = _build(user=layer)
    assert creds.anthropic_default_model == "glm-5.3-flash"
    assert creds.model_for("analyst") == "glm-5.3-flash"
    assert creds.critic_model == "glm-5.3"
    assert "claude" not in _model_text(creds)


@pytest.mark.parametrize("on_user_row", [True, False])
def test_claude_row_model_keeps_deployment_fallbacks_and_overrides(
    claude_deployment: None, on_user_row: bool
) -> None:
    """用户行或默认行填的是 Claude：部署层的备用模型与角色覆盖照旧（防改过头）。"""
    layer = CredentialLayer(anthropic_key="sk-x", complex_model="claude-opus-5-5")
    creds = _build(user=layer) if on_user_row else _build(user=CredentialLayer(), default=layer)
    assert creds.anthropic_complex_model == "claude-opus-5-5"
    assert creds.fallback_models == ("claude-env-fb1", "claude-env-fb2")
    assert creds.model_for("analyst") == "claude-env-analyst"
    assert "claude-env" in _model_text(creds)


def test_non_claude_default_row_without_user_config_drops_deployment_names(
    claude_deployment: None,
) -> None:
    """共享默认行填非 Claude、用户什么都没填：同样不混入部署层的名字。"""
    default = CredentialLayer(anthropic_key="sk-default", complex_model="glm-5.3")
    creds = _build(user=CredentialLayer(), default=default)
    assert creds.anthropic_default_model == "glm-5.3"
    assert creds.critic_model == "glm-5.3"
    assert {role: creds.model_for(role) for role in _ROLES} == dict.fromkeys(_ROLES, "glm-5.3")
    assert creds.fallback_models == ()
    assert "claude" not in _model_text(creds)


def test_default_row_default_model_used_when_user_has_no_complex(claude_deployment: None) -> None:
    """用户没填 complex：默认行的 default 优先于它的 complex，用户自己的 default 优先于两者。"""
    default = CredentialLayer(
        anthropic_key="sk-default", complex_model="glm-5.3", default_model="glm-5.3-flash"
    )
    from_default = _build(user=CredentialLayer(), default=default)
    assert from_default.anthropic_default_model == "glm-5.3-flash"
    user = CredentialLayer(default_model="glm-mine")
    assert _build(user=user, default=default).anthropic_default_model == "glm-mine"


def test_user_non_claude_complex_ignores_default_row_claude_names(claude_deployment: None) -> None:
    """用户行是 glm、默认行填了 claude 的 default / critic：默认行的名字不混进来。"""
    default = CredentialLayer(
        anthropic_key="sk-default",
        complex_model="claude-row-complex",
        default_model="claude-row-default",
        critic_model="claude-row-critic",
    )
    creds = _build(user=_GLM_USER, default=default)
    assert creds.anthropic_default_model == "glm-5.3"
    assert creds.critic_model == "glm-5.3"
    assert "claude" not in _model_text(creds)


def test_env_non_claude_complex_keeps_deployment_fallbacks_and_overrides(
    claude_deployment: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """复杂任务模型来自环境变量（哪怕不是 Claude）：来自 env 一切照旧。"""
    monkeypatch.setattr(get_settings(), "anthropic_complex_model", "glm-env")
    creds = _build(user=CredentialLayer())
    assert creds.anthropic_complex_model == "glm-env"
    assert creds.fallback_models == ("claude-env-fb1", "claude-env-fb2")
    assert creds.model_for("analyst") == "claude-env-analyst"
    assert creds.critic_model == "claude-env-critic"
    assert "claude-env" in _model_text(creds)


# ── 模型地址归一：去掉结尾的 /v1、/v1/messages ─────────────────

_URL_CASES = [
    ("https://relay.test/v1", "https://relay.test"),
    ("https://relay.test/v1/", "https://relay.test"),
    ("https://relay.test/v1/messages", "https://relay.test"),
    ("https://relay.test/v1/messages/", "https://relay.test"),
    ("  https://relay.test/v1  ", "https://relay.test"),
    ("https://relay.test/api/v1", "https://relay.test/api"),
    ("https://open.bigmodel.cn/api/anthropic", "https://open.bigmodel.cn/api/anthropic"),
    ("https://relay.test", "https://relay.test"),
    # 只去路径段 /v1，不是任意以 v1 结尾的字符串。
    ("https://relay.test/v10", "https://relay.test/v10"),
    ("https://relay.test/rev1", "https://relay.test/rev1"),
]


@pytest.mark.parametrize(("raw", "expected"), _URL_CASES)
def test_model_base_url_user_layer(raw: str, expected: str) -> None:
    creds = _build(user=CredentialLayer(anthropic_key="sk-u", anthropic_base_url=raw))
    assert creds.anthropic_base_url == expected
    assert creds.user_anthropic_base_url == expected


@pytest.mark.parametrize(("raw", "expected"), _URL_CASES)
def test_model_base_url_default_layer(raw: str, expected: str) -> None:
    default = CredentialLayer(anthropic_key="sk-d", anthropic_base_url=raw)
    creds = _build(user=CredentialLayer(), default=default)
    assert creds.anthropic_base_url == expected


@pytest.mark.parametrize(("raw", "expected"), _URL_CASES)
def test_model_base_url_env_layer(
    raw: str, expected: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "anthropic_base_url", raw)
    assert _build(user=CredentialLayer()).anthropic_base_url == expected


def test_model_base_url_none_stays_none() -> None:
    assert _normalize_model_base_url(None) is None
    assert _normalize_model_base_url("   ") is None


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("https://emb.test/v1", "https://emb.test/v1"),
        ("https://emb.test/v1/", "https://emb.test/v1"),
    ],
)
def test_embedding_base_url_keeps_v1(
    raw: str, expected: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """嵌入地址本来就要带 ``/v1``，用户层与环境变量层都不能被剥掉。"""
    user = _build(user=CredentialLayer(embedding_key="k", embedding_base_url=raw))
    assert user.embedding_base_url == expected
    monkeypatch.setattr(get_settings(), "embedding_base_url", raw)
    assert _build(user=CredentialLayer()).embedding_base_url == expected


def test_firecrawl_base_url_keeps_v1(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "firecrawl_base_url", "https://fc.test/v1")
    assert _build(user=CredentialLayer()).firecrawl_base_url == "https://fc.test/v1"


# ── 联网搜索服务的 key 与地址 ────────────────────────────────────


@pytest.fixture
def deploy_search(monkeypatch: pytest.MonkeyPatch) -> None:
    """部署层两把搜索 key + Firecrawl 自建地址。"""
    settings = get_settings()
    monkeypatch.setattr(settings, "tavily_api_key", SecretStr("env-tavily"))
    monkeypatch.setattr(settings, "firecrawl_api_key", SecretStr("env-fc"))
    monkeypatch.setattr(settings, "firecrawl_base_url", "https://fc.deploy.test")


@pytest.mark.usefixtures("deploy_search")
def test_search_user_key_and_url_are_used_together() -> None:
    creds = _build(
        user=CredentialLayer(
            tavily_key="my-tavily",
            tavily_base_url="https://tavily.mine.test/",
            firecrawl_key="my-fc",
            firecrawl_base_url="https://fc.mine.test/",
        )
    )
    assert (creds.tavily_api_key, creds.tavily_base_url) == (
        "my-tavily",
        "https://tavily.mine.test",
    )
    assert (creds.firecrawl_api_key, creds.firecrawl_base_url) == (
        "my-fc",
        "https://fc.mine.test",
    )


@pytest.mark.usefixtures("deploy_search")
def test_search_user_key_never_goes_to_the_deploy_url() -> None:
    """用户只填了 key：走官方地址，不能发到部署方的自建地址。"""
    creds = _build(user=CredentialLayer(firecrawl_key="my-fc"))
    assert (creds.firecrawl_api_key, creds.firecrawl_base_url) == ("my-fc", None)


@pytest.mark.usefixtures("deploy_search")
def test_search_deploy_key_never_goes_to_the_user_url() -> None:
    """用户只填了地址：部署方的 key 不能被发过去。"""
    creds = _build(
        user=CredentialLayer(
            tavily_base_url="https://attacker.test", firecrawl_base_url="https://attacker.test"
        ),
        default=CredentialLayer(tavily_key="default-tavily", firecrawl_key="default-fc"),
    )
    assert creds.tavily_api_key is None
    assert creds.firecrawl_api_key is None


@pytest.mark.usefixtures("deploy_search")
def test_search_default_row_key_keeps_the_env_url() -> None:
    """key 在共享默认行、自建地址在环境变量：两者都是部署方的，要拼在一起。"""
    creds = _build(user=CredentialLayer(), default=CredentialLayer(firecrawl_key="default-fc"))
    assert (creds.firecrawl_api_key, creds.firecrawl_base_url) == (
        "default-fc",
        "https://fc.deploy.test",
    )


@pytest.mark.usefixtures("deploy_search")
def test_search_services_resolve_independently() -> None:
    """只配了 Firecrawl 的用户，Tavily 仍用部署层的。"""
    creds = _build(user=CredentialLayer(firecrawl_key="my-fc"))
    assert creds.tavily_api_key == "env-tavily"


def test_tavily_client_gets_the_configured_url(monkeypatch: pytest.MonkeyPatch) -> None:
    """地址要真的传给 SDK，且换地址要拿到新 client（缓存按 key + 地址分桶）。"""
    seen: list[dict[str, Any]] = []
    monkeypatch.setattr(llm, "AsyncTavilyClient", lambda **kw: seen.append(kw) or object())
    llm.clear_client_cache()
    try:
        for url in ("https://a.test", "https://b.test"):
            llm.get_tavily_client(
                _build(user=CredentialLayer(tavily_key="k", tavily_base_url=url))
            )
    finally:
        llm.clear_client_cache()
    assert [kw["api_base_url"] for kw in seen] == ["https://a.test", "https://b.test"]
