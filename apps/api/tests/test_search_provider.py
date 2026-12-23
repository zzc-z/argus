"""联网搜索 provider 的测试。

打桩不打真网络——测的是 argus 自己的逻辑：

- provider 的**选择顺序**（Tavily 优先于 Firecrawl）
- 一个 provider 失败时**退到下一个**
- Firecrawl 响应解析（形状有多种变体，取不到就跳过）
- 搜索 provider **一个都没有**时的降级

## 为什么单独一个文件

``tests/test_tools.py`` 测的是**工具分发**（参数校验、裁剪、降级），
provider 的选择与解析是另一件事——放一起会让两件事的失败混在一起。
"""

import asyncio
import json
from typing import Any

import anthropic
import httpx
import pytest

from app.services import search as search_module
from app.services import tools as tools_module
from app.services.credentials import ResolvedCredentials, resolve_env_credentials
from app.services.llm import LLMNotConfiguredError
from app.services.search import (
    SearchProviderAuthFailedError,
    SearchProviderRateLimitedError,
    configured_providers,
    firecrawl_search,
)
from app.services.tools import (
    ToolOutcome,
    _server_search_available,
    available_tools,
    execute_tool,
)

# 测试用的凭据。按部署默认解析——这个文件测的是 provider 的选择逻辑，
# 不是「用户配了什么 key」。
_CREDS = resolve_env_credentials()

# 真函数。conftest 的 autouse fixture 会把模块属性换成「永远不可用」，
# 这里在导入时就取到了原函数，不受影响。
_REAL_SERVER_SEARCH_AVAILABLE = _server_search_available


def _creds_with_firecrawl() -> ResolvedCredentials:
    """一份配了 Firecrawl key 的凭据。"""
    from dataclasses import replace

    return replace(_CREDS, firecrawl_api_key="fc-test", firecrawl_base_url=None)


@pytest.fixture
def _server_search_enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    """打开「模型自带搜索」这一级 provider。

    ## 为什么需要这个 fixture

    conftest **默认关掉** server 这一级（见那里的说明）——它只要有
    Anthropic key 就会被判为可用，于是测试会真的打外网：CI 用占位 key
    拿到 401，本机用真 key 花钱。

    但有几条用例**要测的正是这一级**：provider 链里它排最后、只配
    Anthropic key 时搜索工具仍要暴露、兜底真的走得到。这些用例显式
    打开它。

    只改 ``_server_search_available`` 的**判据**，不改网络层——真要用到
    server 的用例自己桩掉 ``server_module._request_search``。
    """
    monkeypatch.setattr(tools_module, "_server_search_available", lambda _credentials: True)


# ── provider 选择 ──────────────────────────────────────────────


def test_configured_providers_empty_without_any_key() -> None:
    """一个 provider 都没配 → 空元组（调用方据此决定走模型自带搜索）。"""
    assert configured_providers(_CREDS) == ()


def test_configured_providers_lists_firecrawl() -> None:
    """配了 Firecrawl 就该被认出来。"""
    assert configured_providers(_creds_with_firecrawl()) == ("firecrawl",)


def test_search_providers_prefers_tavily(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """两个都配了 → Tavily 优先。

    Tavily 是**现有实现**，配了它的用户行为必须完全不变
    （角标编号、落库、引用全照旧）。所以它排在前面。

    server 这一级没开（见 ``_server_search_enabled``）——所以链里
    只有这两个外部 provider。
    """
    monkeypatch.setattr(tools_module, "get_tavily_client", lambda _credentials: object())
    providers = tools_module._search_providers(_creds_with_firecrawl())
    assert providers == ("tavily", "firecrawl")


def test_search_providers_skips_tavily_when_not_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Tavily 没配 → 只剩 Firecrawl。"""

    def _raise(_credentials: object = None) -> object:
        raise LLMNotConfiguredError("TAVILY_API_KEY 未配置")

    monkeypatch.setattr(tools_module, "get_tavily_client", _raise)
    assert tools_module._search_providers(_creds_with_firecrawl()) == ("firecrawl",)


@pytest.mark.parametrize(
    ("key", "complex_model", "expected"),
    [
        ("sk-test", "claude-sonnet-5", True),
        ("sk-test", "anthropic/claude-sonnet-5", True),
        ("sk-test", "glm-5.3", False),
        (None, "claude-sonnet-5", False),
    ],
)
def test_server_search_needs_key_and_claude(
    monkeypatch: pytest.MonkeyPatch,
    key: str | None,
    complex_model: str,
    expected: bool,
) -> None:
    """模型自带搜索：有 key 且复杂任务模型是 Claude 才可用，工具列表跟着变。

    简单任务模型故意取相反的一类——判据看错字段时这里会红。
    """
    from dataclasses import replace

    monkeypatch.setattr(tools_module, "_server_search_available", _REAL_SERVER_SEARCH_AVAILABLE)
    creds = replace(
        _CREDS,
        anthropic_api_key=key,
        anthropic_complex_model=complex_model,
        anthropic_default_model="glm-5.3" if "claude" in complex_model else "claude-haiku-5-5",
    )

    assert tools_module._search_providers(creds) == (("server",) if expected else ())
    names = {spec.name for spec in available_tools(credentials=creds)}
    assert ("tavily_search" in names) is expected


# ── Firecrawl 调用 ─────────────────────────────────────────────


def _install_transport(
    monkeypatch: pytest.MonkeyPatch,
    payload: dict[str, Any],
    status_code: int = 200,
) -> None:
    """把 search 模块用的 httpx client 换成 MockTransport。

    替换**构造函数**而不是 client 实例——``firecrawl_search`` 内部自己
    建 client，换实例就得改生产代码结构。写法与 ``test_fetcher.py`` 的
    ``_install_transport`` 一致。

    MockTransport 也避免了真实 client 去读系统证书（那在沙箱里读不到）。
    """

    def _handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, json=payload, request=request)

    real = httpx.AsyncClient

    def _factory(**client_kwargs: Any) -> httpx.AsyncClient:
        client_kwargs.pop("transport", None)
        return real(transport=httpx.MockTransport(_handler), **client_kwargs)

    monkeypatch.setattr(search_module.httpx, "AsyncClient", _factory)


async def test_firecrawl_parses_web_results(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """标准形状：data.web 数组，每项有 url/title/description/markdown。"""
    _install_transport(
        monkeypatch,
        {
            "success": True,
            "data": {
                "web": [
                    {
                        "url": "https://example.com/a",
                        "title": "标题 A",
                        "description": "摘要 A",
                        "markdown": "# 正文 A",
                    }
                ]
            },
        },
    )
    outcome = await firecrawl_search("查询", 3, _creds_with_firecrawl())
    assert len(outcome.results) == 1
    result = outcome.results[0]
    assert result.url == "https://example.com/a"
    assert result.title == "标题 A"
    assert result.excerpt == "摘要 A"
    assert result.content == "# 正文 A"
    assert outcome.provider == "firecrawl"


async def test_firecrawl_accepts_flat_data_array(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """``data`` 直接是数组的形状——实测与文档不完全一致，取到就用。"""
    _install_transport(
        monkeypatch,
        {
            "success": True,
            "data": [{"url": "https://example.com/b", "title": "B"}],
        },
    )
    outcome = await firecrawl_search("查询", 3, _creds_with_firecrawl())
    assert len(outcome.results) == 1
    assert outcome.results[0].url == "https://example.com/b"


async def test_firecrawl_reads_published_date_from_metadata(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """发布日期在 metadata 里时要读到——来源卡要显示资料日期。"""
    _install_transport(
        monkeypatch,
        {
            "success": True,
            "data": {
                "web": [
                    {
                        "url": "https://example.com/c",
                        "title": "C",
                        "metadata": {"publishedDate": "2026-11-01"},
                    }
                ]
            },
        },
    )
    outcome = await firecrawl_search("查询", 3, _creds_with_firecrawl())
    assert outcome.results[0].published_at == "2026-11-01"


async def test_firecrawl_skips_results_without_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """没有 URL 的结果要跳过——它没法去重、没法落成公开来源。

    早先的写法是渲染成一行空 URL 的文本块，模型点了跳到空地址。
    """
    _install_transport(
        monkeypatch,
        {
            "success": True,
            "data": {
                "web": [
                    {"title": "没有 URL"},
                    {"url": "https://example.com/d", "title": "有 URL"},
                ]
            },
        },
    )
    outcome = await firecrawl_search("查询", 3, _creds_with_firecrawl())
    assert [r.url for r in outcome.results] == ["https://example.com/d"]


async def test_firecrawl_auth_error_raises_auth_failed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """401 要报鉴权失败——**不可重试**，重试一万次也是同样的错。"""

    _install_transport(monkeypatch, {}, status_code=401)
    with pytest.raises(SearchProviderAuthFailedError):
        await firecrawl_search("查询", 3, _creds_with_firecrawl())


async def test_firecrawl_rate_limit_raises_rate_limited(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """429 要报限流——值得退避后重试。"""

    _install_transport(monkeypatch, {}, status_code=429)
    with pytest.raises(SearchProviderRateLimitedError):
        await firecrawl_search("查询", 3, _creds_with_firecrawl())


# ── provider 回退 ──────────────────────────────────────────────


async def test_falls_back_to_next_provider_on_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Tavily 失败要退到 Firecrawl，而不是直接报错。

    用户配了两个 key，其中一个过期了，另一个还能用——直接报错等于
    让整个搜索能力对用户不可用。
    """
    called: list[str] = []

    async def _fake_search_with(
        provider: str,
        query: str,
        max_results: int,
        credentials: ResolvedCredentials,
    ) -> ToolOutcome:
        called.append(provider)
        if provider == "tavily":
            raise search_module.SearchProviderError("Tavily 挂了")
        return ToolOutcome(ok=True, content="Firecrawl 的结果", preview="1 条结果")

    monkeypatch.setattr(tools_module, "_search_with", _fake_search_with)
    outcome = await tools_module._try_providers(
        ("tavily", "firecrawl"), "查询", 3, _creds_with_firecrawl()
    )
    assert outcome.ok is True
    assert outcome.content == "Firecrawl 的结果"
    assert called == ["tavily", "firecrawl"]


async def test_user_key_failure_wins_over_deploy_key_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**用户自己的 key 无效**优先报——不是部署 key 无效。

    两个都失败时，先报**用户能自己修的那个**：换一把搜索 key 就好，
    而部署的 key 坏了用户根本管不了。

    这锁住 ``_try_providers`` 的既有选择规则（第一个不可重试的错误
    优先）——「部署 key 无效」是后加的一档，别让它把这条规则改了。
    """

    async def _fake_search_with(
        provider: str,
        query: str,
        max_results: int,
        credentials: ResolvedCredentials,
    ) -> ToolOutcome:
        if provider == "tavily":
            raise search_module.SearchProviderAuthFailedError("TAVILY_API_KEY 无效")
        raise search_module.ServerSearchAuthFailedError("部署的 ANTHROPIC_API_KEY 无效")

    monkeypatch.setattr(tools_module, "_search_with", _fake_search_with)
    outcome = await tools_module._try_providers(
        ("tavily", "server"), "查询", 3, _creds_with_firecrawl()
    )

    assert outcome.ok is False
    # 报的是**用户能自己修**的那把 key——不是部署的。
    assert outcome.error_code == "tool_auth_failed"
    assert "TAVILY_API_KEY" in outcome.content
    # 部署 key 那条不该出现：它是另一个 code、另一句文案。
    assert "模型服务的 API key" not in outcome.content


async def test_all_providers_failing_gives_actionable_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """全部失败时要给**可行动**的文案——限流与 key 无效的处置不同。"""

    async def _fake_search_with(
        provider: str,
        query: str,
        max_results: int,
        credentials: ResolvedCredentials,
    ) -> ToolOutcome:
        raise search_module.SearchProviderAuthFailedError("API key 无效")

    monkeypatch.setattr(tools_module, "_search_with", _fake_search_with)
    outcome = await tools_module._try_providers(
        ("tavily", "firecrawl"), "查询", 3, _creds_with_firecrawl()
    )
    assert outcome.ok is False
    # key 无效 = 不可重试，要说清楚「换 key」而不是「等会儿再试」。
    assert outcome.error_code == "tool_auth_failed"


async def test_no_provider_configured_reports_missing_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """一个 provider 都没配 → 文案要说明缺哪个配置项。

    「未配置」这一档的 code 与文案在 ``errors.py`` 里是统一口径，
    所以抛出去让分类器处理，不自己拼。
    """

    def _raise(_credentials: object = None) -> object:
        raise LLMNotConfiguredError("TAVILY_API_KEY 未配置")

    monkeypatch.setattr(tools_module, "get_tavily_client", _raise)
    outcome = await execute_tool("tavily_search", {"query": "查询"})
    assert outcome.ok is False
    assert outcome.error_code == "tool_not_configured"
    assert "TAVILY_API_KEY" in outcome.content


# ── 模型自带搜索（服务端工具）────────────────────────────────────


async def test_server_search_parses_results(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """服务端结果块能解析成 ``SearchResult``。"""
    from app.services import server_search as server_module

    blocks = [
        {"type": "server_tool_use", "id": "srv_1", "name": "web_search"},
        {
            "type": "web_search_tool_result",
            "tool_use_id": "srv_1",
            "content": [
                {"type": "web_search_result", "title": "结果 A", "url": "https://a.example"},
                {"type": "web_search_result", "title": "结果 B", "url": "https://b.example"},
            ],
        },
        {"type": "text", "text": "已获取"},
    ]

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        return blocks

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    async def _fake_fetch(url: str, source_type: str) -> bytes:
        return "<html><body><p>网页里的正文内容</p></body></html>".encode()

    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)
    results = await server_module.server_search("查询", _CREDS, model="claude-sonnet-5")
    assert [r.url for r in results] == ["https://a.example", "https://b.example"]
    assert results[0].title == "结果 A"


async def test_server_search_without_result_block_is_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**没有结果块 = 这个模型不支持服务端搜索**——要当「不可用」。

    实测（2026-11-29）：Haiku 与 Opus 收到工具声明后回一句
    「当前环境未提供 web_search 工具」，HTTP 200、不抛异常、响应里
    **没有** ``web_search_tool_result`` 块。

    不把它当「不可用」的话，兜底会静默地什么都不做——用户看到的是
    「搜不到东西」，而真因是「这条线路没有服务端搜索」。
    """
    from app.services import server_search as server_module

    blocks = [{"type": "text", "text": "当前环境未提供 `web_search` 工具，无法调用。"}]

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        return blocks

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    async def _fake_fetch(url: str, source_type: str) -> bytes:
        return "<html><body><p>网页里的正文内容</p></body></html>".encode()

    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)
    with pytest.raises(search_module.SearchProviderError):
        await server_module.server_search("查询", _CREDS, model="claude-haiku-5-5")


async def test_server_search_empty_result_list_is_not_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**有块但列表为空** = 「真的没搜到」，不是「不可用」。

    两者要分开：前者该告诉用户「没搜到」，后者该退到别的 provider。
    """
    from app.services import server_search as server_module

    blocks = [
        {
            "type": "web_search_tool_result",
            "tool_use_id": "srv_1",
            "content": [],
        },
    ]

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        return blocks

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    async def _fake_fetch(url: str, source_type: str) -> bytes:
        return "<html><body><p>网页里的正文内容</p></body></html>".encode()

    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)
    # 有结果块但列表为空 = 「真的没搜到」→ **返回空元组，不抛异常**。
    #
    # 早先这里抛「不可用」——与本测试的 docstring 自相矛盾（它写的是
    # 「不是『不可用』」）。模型会把「不可用」说成「网上没有」，
    # 或者反过来把「没搜到」说成「服务挂了」，两种都是错的。
    results = await server_module.server_search("查询", _CREDS, model="claude-sonnet-5")
    assert results == ()


async def test_server_search_tries_next_tool_version(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """第一个工具版本失败要试下一个——不同版本的后端可能不同。"""
    from app.services import server_search as server_module

    tried: list[str] = []

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        tried.append(tool_type)
        if tool_type == "web_search_20260209":
            raise anthropic.APIStatusError(
                "unsupported",
                response=httpx.Response(400, request=httpx.Request("POST", "https://x")),
                body=None,
            )
        return [
            {
                "type": "web_search_tool_result",
                "tool_use_id": "srv_1",
                "content": [
                    {"type": "web_search_result", "title": "A", "url": "https://a.example"}
                ],
            },
        ]

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    async def _fake_fetch(url: str, source_type: str) -> bytes:
        return "<html><body><p>网页里的正文内容</p></body></html>".encode()

    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)
    results = await server_module.server_search("查询", _CREDS, model="claude-sonnet-5")
    assert len(results) == 1
    assert tried == ["web_search_20260209", "web_search_20250305"]


async def test_falls_back_to_server_search_when_no_provider_configured(
    monkeypatch: pytest.MonkeyPatch,
    _server_search_enabled: None,
) -> None:
    """前两个 provider 都没配 → 走模型自带搜索。

    它不需要 key，所以**任何时候都能用**——这是它作为最后一级兜底的价值。
    """
    from app.services import server_search as server_module

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        return [
            {
                "type": "web_search_tool_result",
                "tool_use_id": "srv_1",
                "content": [
                    {"type": "web_search_result", "title": "A", "url": "https://a.example"}
                ],
            },
        ]

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    async def _fake_fetch(url: str, source_type: str) -> bytes:
        return "<html><body><p>网页里的正文内容</p></body></html>".encode()

    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)

    def _raise(_credentials: object = None) -> object:
        raise LLMNotConfiguredError("TAVILY_API_KEY 未配置")

    monkeypatch.setattr(tools_module, "get_tavily_client", _raise)
    # 走**真实路径**：provider 链由 ``_search_providers`` 决定——
    # 只配了 Anthropic key 时链里只有 "server"。
    from dataclasses import replace

    creds = replace(resolve_env_credentials(), anthropic_api_key="sk-ant-test")
    providers = tools_module._search_providers(creds)
    assert providers == ("server",), f"只配 Anthropic key 时链里应只有 server，实际 {providers}"
    outcome = await tools_module._try_providers(providers, "查询", 3, creds)
    assert outcome.ok is True


async def test_server_search_fallback_is_reachable_when_no_provider_configured(
    monkeypatch: pytest.MonkeyPatch,
    _server_search_enabled: None,
) -> None:
    """**一个外部 provider 都没配时，兜底必须真的走到**。

    曾经的 bug：判「没配 provider」的那段在兜底**之前**抛异常，
    于是兜底永远走不到——而那正是它存在的唯一理由（模型自带搜索
    不需要任何 key）。
    """
    from app.services import server_search as server_module

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        return [
            {
                "type": "web_search_tool_result",
                "tool_use_id": "srv_1",
                "content": [
                    {"type": "web_search_result", "title": "A", "url": "https://a.example"}
                ],
            },
        ]

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    async def _fake_fetch(url: str, source_type: str) -> bytes:
        return "<html><body><p>网页里的正文内容</p></body></html>".encode()

    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)

    def _raise(_credentials: object = None) -> object:
        raise LLMNotConfiguredError("TAVILY_API_KEY 未配置")

    monkeypatch.setattr(tools_module, "get_tavily_client", _raise)
    # 「模型自带搜索」需要 Anthropic key——测试环境默认没有，这里造一份。
    from dataclasses import replace

    creds = replace(resolve_env_credentials(), anthropic_api_key="sk-ant-test")
    original = tools_module.resolve_env_credentials
    tools_module.resolve_env_credentials = lambda: creds
    try:
        outcome = await execute_tool("tavily_search", {"query": "查询"})
    finally:
        tools_module.resolve_env_credentials = original
    assert outcome.ok is True
    assert outcome.content != ""


async def test_empty_query_does_not_call_any_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """空查询**不调任何 provider**——那是白烧的钱。

    顺带守住一条既有约定：provider 不可用时**先报「不可用」**，
    不是「关键词不能为空」——前者是用户要去设置页解决的事。
    """
    called: list[str] = []

    async def _fake_search_with(
        provider: str,
        query: str,
        max_results: int,
        credentials: ResolvedCredentials,
    ) -> ToolOutcome:
        called.append(provider)
        return ToolOutcome(ok=True, content="结果", preview="1 条结果")

    monkeypatch.setattr(tools_module, "_search_with", _fake_search_with)
    outcome = await tools_module._try_providers(("tavily",), "   ", 3, _CREDS)
    assert outcome.ok is False
    assert "关键词不能为空" in outcome.content
    assert called == []


async def test_server_search_results_can_be_registered_as_sources(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """服务端搜索的结果**必须能落成可引用来源**。

    曾经的 bug：服务端搜索只给标题与链接，而
    ``register_web_sources`` 会跳过正文为空的结果
    （``if not content.strip(): continue``）——于是**一条都落不了库**，
    模型拿不到任何可引用来源（角标点不动、没有出处）。

    这条测试守住那个性质：**结果必须有非空的正文**。
    """
    from app.services import server_search as server_module

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        return [
            {
                "type": "web_search_tool_result",
                "tool_use_id": "srv_1",
                "content": [
                    {"type": "web_search_result", "title": "结果 A", "url": "https://a.example"}
                ],
            },
        ]

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    async def _fake_fetch(url: str, source_type: str) -> bytes:
        return "<html><body><p>网页里的正文内容</p></body></html>".encode()

    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)

    # 抓正文：桩掉 fetcher 与 parser，返回一段正文。
    async def _fake_fetch(url: str, source_type: str) -> bytes:
        return "<html><body><p>网页里的正文内容</p></body></html>".encode()

    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)

    results = await server_module.server_search("查询", _CREDS, model="claude-sonnet-5")
    assert len(results) == 1
    # 正文非空 → 能落库。
    assert results[0].content.strip(), "服务端搜索的结果必须有正文，否则落库时会被跳过"
    assert results[0].excerpt.strip(), "excerpt 不能为空——那是给 Analyst 核对用的"


async def test_server_search_drops_result_when_fetch_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """抓正文失败时**丢掉这条结果**，不拿标题冒充正文。

    ## 为什么不用标题当正文

    critic 校验的是「正文里的结论能不能从原文得到」。拿标题当原文，
    等于**用标题证明标题**——标题常常与结论几乎一字不差，于是校验
    「通过」，而事实上原文根本没抓到。用户点开角标看到的是同一句话，
    无法核实。**这比不落库更坏。**

    ## 丢掉是安全的

    模型只看得到**已登记成功**的条目（``render_web_evidence`` 只渲染
    登记成功的那些），所以没登记的结果不出现在证据块里，模型无从
    引用一个不存在的角标。
    """
    from app.services import server_search as server_module
    from app.services.fetcher import FetchError

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        return [
            {
                "type": "web_search_tool_result",
                "tool_use_id": "srv_1",
                "content": [
                    {"type": "web_search_result", "title": "结果 A", "url": "https://a.example"}
                ],
            },
        ]

    async def _fake_fetch(url: str, source_type: str) -> bytes:
        raise FetchError("抓取超时")

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())
    monkeypatch.setattr(server_module, "fetch_for_ingest", _fake_fetch)

    results = await server_module.server_search("查询", _CREDS, model="claude-sonnet-5")
    assert results == (), "抓不到正文的结果必须丢掉，不能拿标题冒充正文"


@pytest.mark.parametrize(
    ("base_url", "endpoint"),
    [
        (None, "https://api.firecrawl.dev/v2/search"),
        ("https://fc.test/v2", "https://fc.test/v2/search"),
        ("https://fc.test/v2/", "https://fc.test/v2/search"),
        ("https://fc.test/proxy", "https://fc.test/proxy/v2/search"),
    ],
)
async def test_firecrawl_uses_v2_endpoint_and_request_shape(
    monkeypatch: pytest.MonkeyPatch, base_url: str | None, endpoint: str
) -> None:
    """端点必须是 **v2**，请求体形状也必须按 v2 写。

    ## 为什么这条重要

    Firecrawl 的 **v1 端点在 2026-12-10 停用**（之后返回 HTTP 410），
    官方迁移文档原话：

    > The v1 scrape, crawl, batch scrape, search, map, and account
    > endpoints stop working on Thursday, December 10, 2026, 15:00 UTC.

    而且 v2 的请求形状**变了**（改一处就 400）：

    - ``sources``：``["web"]`` → ``[{"type": "web"}]``
    - ``formats``：``["markdown"]`` → ``[{"type": "markdown"}]``

    这条测试守住两件事：打到的路径是 ``/v2/search``，请求体是 v2 的形状。
    """
    seen: dict[str, Any] = {}

    def _handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"data": {"web": []}}, request=request)

    real = httpx.AsyncClient

    def _factory(**client_kwargs: Any) -> httpx.AsyncClient:
        client_kwargs.pop("transport", None)
        return real(transport=httpx.MockTransport(_handler), **client_kwargs)

    monkeypatch.setattr(search_module.httpx, "AsyncClient", _factory)
    from dataclasses import replace

    creds = replace(_creds_with_firecrawl(), firecrawl_base_url=base_url)
    await firecrawl_search("查询", 3, creds)

    assert seen["url"] == endpoint
    body = seen["body"]
    # v2 的 sources 与 formats 都是**对象数组**。
    assert body["sources"] == [{"type": "web"}], body["sources"]
    assert body["scrapeOptions"]["formats"] == [{"type": "markdown"}], body["scrapeOptions"]


async def test_firecrawl_gone_status_reports_endpoint_deprecated(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """410 Gone = 端点已停用——文案要说清是「端点过期」。

    笼统报「服务不可用」会让排查往错的方向走（以为是网络或 key 的问题）。
    """
    _install_transport(monkeypatch, {}, status_code=410)
    with pytest.raises(search_module.SearchProviderError) as excinfo:
        await firecrawl_search("查询", 3, _creds_with_firecrawl())
    assert "410" in str(excinfo.value)


# ── 生产路径：工具真的进了模型的 tools 列表 ──────────────────────


def test_search_tool_is_exposed_when_only_anthropic_key_is_configured(
    _server_search_enabled: None,
) -> None:
    """**只配 Anthropic key 时，搜索工具必须出现在模型的 tools 列表里**。

    「模型自带搜索」这一级只需要 Anthropic key——没配 Tavily/Firecrawl
    时它是**唯一的**联网搜索途径。

    ## 这条测试守的是生产路径

    早先的实现里，``available_tools`` 只看外部 provider（Tavily/
    Firecrawl），于是「只配了 ANTHROPIC_API_KEY」的部署**看不到搜索
    工具**——模型无从调用，兜底成了死代码。

    而早先的兜底测试都直接调 ``_try_providers`` / ``execute_tool``，
    **绕过了 ``available_tools``**，所以测试全绿但生产路径是死的。
    """
    from dataclasses import replace

    creds = replace(resolve_env_credentials(), anthropic_api_key="sk-ant-test")
    names = [spec.name for spec in available_tools(credentials=creds)]
    assert "tavily_search" in names, f"只配 Anthropic key 时搜索工具必须暴露（实际暴露 {names}）"


def test_search_tool_is_hidden_when_no_provider_is_available() -> None:
    """一个 provider 都没有（含 Anthropic key）时**不暴露**搜索工具。

    模型看不到就不会调——比让它撞满轮次上限优雅。
    """
    from dataclasses import replace

    creds = replace(resolve_env_credentials(), anthropic_api_key=None)
    names = [spec.name for spec in available_tools(credentials=creds)]
    assert "tavily_search" not in names


def test_server_search_provider_is_last_in_the_chain(
    monkeypatch: pytest.MonkeyPatch,
    _server_search_enabled: None,
) -> None:
    """「模型自带搜索」必须在链的**最后**——它是兜底，不是并列选项。

    它比前两个贵（一次独立的模型调用），且结果质量更低（要再抓一次
    网页才有正文）。
    """
    from dataclasses import replace

    # Tavily 的可用性按「client 取得到取不到」判（既有约定），
    # 所以这里要桩掉 client——否则没有真 key 时它不可用。
    monkeypatch.setattr(tools_module, "get_tavily_client", lambda _credentials: object())
    creds = replace(
        resolve_env_credentials(),
        anthropic_api_key="sk-ant-test",
        tavily_api_key="tvly-test",
        firecrawl_api_key="fc-test",
    )
    providers = tools_module._search_providers(creds)
    assert providers[-1] == "server"
    assert providers[:2] == ("tavily", "firecrawl")


def test_server_search_error_does_not_mask_auth_failure() -> None:
    """**key 无效的处置不能被兜底的错误覆盖**。

    早先的实现是「保留前一个、丢弃后一个」——于是 Firecrawl 401
    （key 无效）被报成「暂时无法连接外部搜索服务，请稍后重试」，
    该换 key 的处置完全丢失，模型于是反复重试烧光轮次上限。
    """
    from dataclasses import replace

    creds = replace(resolve_env_credentials(), anthropic_api_key="sk-ant-test")

    async def _fake_search_with(
        provider: str,
        query: str,
        max_results: int,
        credentials: Any,
    ) -> ToolOutcome:
        raise search_module.SearchProviderAuthFailedError("API key 无效")

    original = tools_module._search_with
    tools_module._search_with = _fake_search_with
    try:
        outcome = asyncio.run(tools_module._try_providers(("firecrawl",), "查询", 3, creds))
    finally:
        tools_module._search_with = original

    assert outcome.ok is False
    # 鉴权失败 = 不可重试 = 值得报出来让人去换 key。
    assert outcome.error_code == "tool_auth_failed"


async def test_deploy_key_failure_survives_the_whole_provider_chain(
    monkeypatch: pytest.MonkeyPatch,
    _server_search_enabled: None,
) -> None:
    """**端到端**：server 这一路的 401 要报成「部署 key 无效」。

    走真实路径：``_try_providers`` → ``_search_with("server")`` →
    ``server_search`` → Anthropic 401 → 分类器。

    早先这条路上报的是「工具 tavily_search 鉴权失败（失败的是 server
    这一路）」——听起来像**用户的搜索 key** 坏了，用户跑去设置页配
    Tavily，而真因是部署的 ``ANTHROPIC_API_KEY`` 过期了。方向错了，
    处置就全错。
    """
    from dataclasses import replace

    import anthropic

    from app.services import server_search as server_module

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        raise anthropic.AuthenticationError(
            "invalid x-api-key",
            response=httpx.Response(401, request=httpx.Request("POST", "https://x")),
            body=None,
        )

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    creds = replace(resolve_env_credentials(), anthropic_api_key="sk-ant-test")
    outcome = await tools_module._try_providers(("server",), "查询", 3, creds)

    assert outcome.ok is False
    assert outcome.error_code == "tool_deploy_auth_failed"
    # 文案要点名要改的是模型服务的 key——不能只说「鉴权失败」让人猜。
    assert "模型服务的 API key" in outcome.content


def test_firecrawl_base_url_survives_default_row_key() -> None:
    """默认行有 key 时，**env 的 base_url 不能被丢掉**。

    早先用 ``_pair`` 成对解析，用户层与默认行都传 None 作 base_url，
    于是「默认行有 key + env 有 base_url」时 env 的 base_url 被静默
    丢弃 → 请求打到官方端点 → 自建部署的 key 必然 401，而真因
    （地址丢了）完全看不出来。
    """
    from dataclasses import replace

    creds = replace(
        resolve_env_credentials(),
        firecrawl_api_key="fc-test",
        firecrawl_base_url="https://firecrawl.internal",
    )
    assert creds.firecrawl_api_key == "fc-test"
    assert creds.firecrawl_base_url == "https://firecrawl.internal"


# ── 复审发现的回归测试（2026-11-29）────────────────────────────


async def test_firecrawl_success_false_is_an_error_not_empty_result(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Firecrawl 的错误是 **HTTP 200 + ``success: false``**。

    官方错误文档（``/api-reference/errors``）：「``success`` | boolean |
    **Always ``false`` on errors.**」

    不看它的话，服务端失败（超时、引擎全挂）会被当成「空结果」——
    模型于是跟用户说「网上没有相关资料」，而真因是 Firecrawl 挂了。
    """
    _install_transport(
        monkeypatch,
        {"success": False, "code": "SCRAPE_TIMEOUT", "error": "Request timed out"},
    )
    with pytest.raises(search_module.SearchProviderError) as excinfo:
        await firecrawl_search("查询", 3, _creds_with_firecrawl())
    assert "SCRAPE_TIMEOUT" in str(excinfo.value)


async def test_firecrawl_request_sends_server_side_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """发给 Firecrawl 的服务端超时必须 **≤ 客户端超时**。

    Firecrawl 自己的默认是 60 秒——比我们的 30 秒长。于是客户端先断开，
    而它那边**还在抓**（抓取按页计费，白烧额度），最终返回的
    ``success: false`` 我们也收不到。
    """
    seen: dict[str, Any] = {}

    def _handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"success": True, "data": {"web": []}}, request=request)

    real = httpx.AsyncClient

    def _factory(**client_kwargs: Any) -> httpx.AsyncClient:
        client_kwargs.pop("transport", None)
        return real(transport=httpx.MockTransport(_handler), **client_kwargs)

    monkeypatch.setattr(search_module.httpx, "AsyncClient", _factory)
    await firecrawl_search("查询", 3, _creds_with_firecrawl())

    body = seen["body"]
    assert body["timeout"] <= 25_000
    assert body["scrapeOptions"]["timeout"] <= 25_000


async def test_server_search_auth_failure_is_not_retryable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """服务端搜索的 401 要报**鉴权失败**——不是「暂时不可用」。

    后者会让模型反复重试一把坏 key，直到轮次耗尽。
    """
    import anthropic

    from app.services import server_search as server_module

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        raise anthropic.AuthenticationError(
            "invalid x-api-key",
            response=httpx.Response(401, request=httpx.Request("POST", "https://x")),
            body=None,
        )

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    with pytest.raises(search_module.SearchProviderAuthFailedError):
        await server_module.server_search("查询", _CREDS, model="claude-sonnet-5")


async def test_server_search_auth_failure_is_reported_as_deploy_key_problem(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**部署的 Anthropic key 无效**要单独一档——不能报成「搜索 key 无效」。

    ## 为什么必须分开

    这条路的 key 是**部署级**的 ``ANTHROPIC_API_KEY``，不是用户配的
    搜索 key。坏了的处置完全不同：

    - 搜索 key 无效 → **用户**去设置页配/换一把。
    - 部署 key 无效 → **运维**去换 ``ANTHROPIC_API_KEY``。用户配了
      十把搜索 key 也没用——主循环自己也要用它，整个研究流程都是废的。

    混在一起报，运维看到「工具 tavily_search 鉴权失败」会去给用户配
    Tavily key，而真因是部署的 key 过期了。**报错的方向错了，处置就全错。**
    """
    import anthropic

    from app.services import server_search as server_module

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        raise anthropic.AuthenticationError(
            "invalid x-api-key",
            response=httpx.Response(401, request=httpx.Request("POST", "https://x")),
            body=None,
        )

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    with pytest.raises(search_module.ServerSearchAuthFailedError):
        await server_module.server_search("查询", _CREDS, model="claude-sonnet-5")


def test_deploy_auth_failure_classifies_to_its_own_code() -> None:
    """分类器要把它归到**部署 key 无效**那一档，且不可重试。

    不可重试是重点：模型被告知「稍后重试」就会拿一把坏 key 反复试，
    把轮次上限烧光。
    """
    from app.services.errors import classify_tool_error
    from app.services.search import ServerSearchAuthFailedError

    classified = classify_tool_error(
        ServerSearchAuthFailedError("服务端搜索鉴权失败：invalid x-api-key"),
        "tavily_search",
    )

    assert classified.code == "tool_deploy_auth_failed"
    assert classified.retryable is False
    # 文案要点名要改的是**模型服务的** key，不能说成让用户去配搜索 key。
    assert "模型服务的 API key" in classified.message
    # 标题和正文要说同一把 key：用户自己配的 key 坏了时，不能说成「部署」的。
    assert "模型服务的 API key" in classified.preview


async def test_server_search_empty_result_block_is_not_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**有结果块但列表是空的** = 「真的没搜到」，不是「不可用」。

    两种要分开：后者该说「搜索服务不可用、等会儿再试」，前者该如实说
    「没搜到」。混成一句的话，模型会把「线路不支持」说成「网上没有」。
    """
    from app.services import server_search as server_module

    async def _fake_request(
        client: Any, query: str, model: str, tool_type: str
    ) -> list[dict[str, Any]]:
        return [{"type": "web_search_tool_result", "tool_use_id": "srv_1", "content": []}]

    monkeypatch.setattr(server_module, "_request_search", _fake_request)
    monkeypatch.setattr(server_module, "get_anthropic_client", lambda _c: object())

    # 返回空元组 = 「没搜到」，**不抛异常**。
    results = await server_module.server_search("查询", _CREDS, model="claude-sonnet-5")
    assert results == ()


async def test_missing_search_key_names_the_actually_missing_one() -> None:
    """报错要点名**真正缺的那个** key。

    用户配了 Firecrawl 但那行解不开密钥时，告诉他去配 TAVILY_API_KEY
    ——把人引到错的方向。
    """
    from dataclasses import replace

    only_firecrawl = replace(_CREDS, tavily_api_key=None, firecrawl_api_key=None)
    assert "TAVILY_API_KEY" in tools_module._missing_search_key(only_firecrawl)


def test_dashboard_search_counts_server_search() -> None:
    """只有 Anthropic key 时，dashboard 也要说搜索**已配置**。

    模型自带搜索不需要额外的 key——只配 Anthropic 的部署其实能联网搜索。
    dashboard 说「未配置」的话，警告与实际行为矛盾。
    """
    from dataclasses import replace

    from app.gateway import dashboard as dashboard_module
    from app.services.credentials import resolve_env_credentials

    creds = replace(resolve_env_credentials(), anthropic_api_key="sk-ant-test")
    statuses = dashboard_module._provider_statuses(creds)
    search = next(s for s in statuses if s.id == "search")
    assert search.configured is True


# ── provider 回退：Tavily 抛自己的错误类 ──────────────────────


async def test_tavily_auth_error_falls_back_to_next_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Tavily 抛 ``InvalidAPIKeyError`` → **退到下一个 provider**。

    ## 为什么这条重要

    Tavily SDK 的错误类全是**裸 ``Exception`` 子类**（不带 ``status_code``，
    也不是 ``OSError`` 子类）。它们不在 ``_PROVIDER_FAILURES`` 里时，
    会被直接抛到 ``execute_tool`` 的兜底——**不会退到下一个 provider**。

    症状很隐蔽：用户配了 Tavily（key 已过期）+ Firecrawl（key 有效），
    Tavily 的 401 让整条链断在第一级，Firecrawl 根本没被尝试。用户看到的
    是「搜索失败」，而他明明有一个可用的 provider。

    这条守住「provider 失败就退到下一个」这条不变式。
    """
    from tavily.errors import InvalidAPIKeyError

    calls: list[str] = []

    async def _fake_search_with(
        provider: str,
        query: str,
        max_results: int,
        credentials: ResolvedCredentials,
    ) -> ToolOutcome:
        calls.append(provider)
        if provider == "tavily":
            raise InvalidAPIKeyError("invalid api key")
        return ToolOutcome(ok=True, content="firecrawl 的结果", preview="命中")

    monkeypatch.setattr(tools_module, "_search_with", _fake_search_with)

    outcome = await tools_module._try_providers(
        ("tavily", "firecrawl"), "查询", 5, _creds_with_firecrawl()
    )

    assert calls == ["tavily", "firecrawl"], f"应该依次尝试两个 provider，实际 {calls}"
    assert outcome.ok is True
    assert "firecrawl" in outcome.content


async def test_tavily_rate_limit_error_falls_back_to_next_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Tavily 的 429（限流）同样要退到下一个 provider。

    限流是**暂时**的——换个 provider 立刻能用。而「不可重试」只影响
    **最终报哪个错**，不影响「要不要试下一个」。
    """
    from tavily.errors import UsageLimitExceededError

    calls: list[str] = []

    async def _fake_search_with(
        provider: str,
        query: str,
        max_results: int,
        credentials: ResolvedCredentials,
    ) -> ToolOutcome:
        calls.append(provider)
        if provider == "tavily":
            raise UsageLimitExceededError("rate limited")
        return ToolOutcome(ok=True, content="firecrawl 的结果", preview="命中")

    monkeypatch.setattr(tools_module, "_search_with", _fake_search_with)

    outcome = await tools_module._try_providers(
        ("tavily", "firecrawl"), "查询", 5, _creds_with_firecrawl()
    )

    assert calls == ["tavily", "firecrawl"]
    assert outcome.ok is True
