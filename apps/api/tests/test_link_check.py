"""失效链接检查：搜索结果交给模型之前，先用程序访问一遍。

不打真网络：DNS 与 HTTP 都是桩。
"""

import asyncio
import socket
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from app.services import fetcher, link_check
from app.services import tools as tools_module
from app.services.credentials import ResolvedCredentials, resolve_env_credentials
from app.services.link_check import find_dead_links
from app.services.search import SearchOutcome, SearchResult

_PUBLIC_IP = "93.184.216.34"
_REAL_CLIENT = httpx.AsyncClient


def _install(
    monkeypatch: pytest.MonkeyPatch, handler: Any, hosts: dict[str, str] | None = None
) -> None:
    """DNS 默认全解析到公网；``hosts`` 里的域名用指定地址。"""

    def _dns(host: str, *_a: Any, **_kw: Any) -> list[tuple[Any, ...]]:
        ip = (hosts or {}).get(host, _PUBLIC_IP)
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, 443))]

    monkeypatch.setattr(fetcher.socket, "getaddrinfo", _dns)
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: _REAL_CLIENT(transport=httpx.MockTransport(handler), **kw),
    )


@pytest.mark.parametrize(
    ("status", "dead"),
    [
        (404, True),
        (410, True),
        (200, False),
        (403, False),
        (429, False),
        (405, False),
        (500, False),
    ],
)
async def test_only_404_and_410_count_as_dead(
    monkeypatch: pytest.MonkeyPatch, status: int, dead: bool
) -> None:
    """403 / 429 多半是反爬，用户的浏览器打得开，不能丢。"""
    _install(monkeypatch, lambda _r: httpx.Response(status))
    url = "https://a.example/x"

    assert await find_dead_links([url]) == (frozenset({url}) if dead else frozenset())


async def test_uses_get_because_some_sites_404_on_head(monkeypatch: pytest.MonkeyPatch) -> None:
    """实测 wiki.lib00.com：HEAD 回 404，GET 回 200。"""
    _install(monkeypatch, lambda r: httpx.Response(200 if r.method == "GET" else 404))

    assert await find_dead_links(["https://a.example/x"]) == frozenset()


async def test_redirect_to_a_404_is_dead(monkeypatch: pytest.MonkeyPatch) -> None:
    """返回的是**原始**链接——调用方拿它去比对搜索结果。"""

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/old":
            return httpx.Response(301, headers={"Location": "/gone"})
        return httpx.Response(404)

    _install(monkeypatch, handler)

    assert await find_dead_links(["https://a.example/old"]) == {"https://a.example/old"}


async def test_private_address_is_never_requested(monkeypatch: pytest.MonkeyPatch) -> None:
    """直连内网与跳转进内网都不发请求。"""
    requested: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested.append(request.url.host)
        if request.url.host == "jump.example":
            return httpx.Response(302, headers={"Location": "http://inner.example/"})
        return httpx.Response(404)

    _install(monkeypatch, handler, {"inner.example": "10.0.0.5"})

    dead = await find_dead_links(["http://inner.example/", "http://jump.example/"])

    assert dead == frozenset()
    assert requested == ["jump.example"]


async def test_fake_ip_is_allowed_only_when_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    """代理软件把所有域名解析到 198.18.x：默认拒绝，显式打开才查；内网照样拒绝。"""
    _install(
        monkeypatch,
        lambda _r: httpx.Response(404),
        {"a.example": "198.18.1.7", "inner.example": "10.0.0.5"},
    )
    urls = ["https://a.example/x", "https://inner.example/x"]
    assert await find_dead_links(urls) == frozenset()

    monkeypatch.setattr(
        link_check, "get_settings", lambda: SimpleNamespace(link_check_allow_fake_ip=True)
    )
    assert await find_dead_links(urls) == {"https://a.example/x"}


async def test_slow_or_broken_links_are_kept_without_hiding_dead_ones(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "slow.example":
            await asyncio.sleep(30)
        if request.url.host == "broken.example":
            raise httpx.ConnectError("boom")
        return httpx.Response(410)

    _install(monkeypatch, handler)
    monkeypatch.setattr(link_check, "LINK_CHECK_TIMEOUT_SECONDS", 0.2)

    dead = await find_dead_links(
        ["https://slow.example/", "https://broken.example/", "https://gone.example/", "ftp://x/y"]
    )

    assert dead == {"https://gone.example/"}


async def test_warns_when_no_link_could_be_checked(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """一条都没查成等于这道检查没生效，不能悄无声息。"""
    _install(monkeypatch, lambda _r: httpx.Response(404), {"a.example": "198.18.1.7"})

    with caplog.at_level("WARNING", logger="app.services.link_check"):
        await find_dead_links(["https://a.example/x"])

    assert "LINK_CHECK_ALLOW_FAKE_IP" in caplog.text


# ── 接到搜索上 ────────────────────────────────────────────────

_GONE = "https://gone.example/"
_LIVE = "https://live.example/"


@pytest.fixture(params=["tavily", "firecrawl", "server"])
def provider(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> str:
    """三条搜索通路各跑一遍，都搜出一条失效、一条有效。"""

    async def _tavily(*_a: Any) -> dict[str, Any]:
        return {
            "results": [
                {"title": "失效页", "url": _GONE, "content": "失效内容"},
                {"title": "有效页", "url": _LIVE, "content": "有效内容"},
            ]
        }

    normalized = (
        SearchResult(title="失效页", url=_GONE, excerpt="失效内容", content="失效内容"),
        SearchResult(title="有效页", url=_LIVE, excerpt="有效内容", content="有效内容"),
    )

    async def _firecrawl(*_a: Any) -> SearchOutcome:
        return SearchOutcome(results=normalized)

    async def _server(*_a: Any, **_kw: Any) -> tuple[SearchResult, ...]:
        return normalized

    monkeypatch.setattr(tools_module, "get_tavily_client", lambda _c: object())
    monkeypatch.setattr(tools_module, "_search", _tavily)
    monkeypatch.setattr(tools_module, "firecrawl_search", _firecrawl)
    monkeypatch.setattr(tools_module, "server_search", _server)
    return str(request.param)


def _dead(monkeypatch: pytest.MonkeyPatch, *dead: str) -> None:
    async def _find(_urls: Any) -> frozenset[str]:
        return frozenset(dead)

    monkeypatch.setattr(tools_module, "find_dead_links", _find)


_CREDS: ResolvedCredentials = resolve_env_credentials()


async def test_dead_result_never_reaches_the_model(
    provider: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    _dead(monkeypatch, _GONE)

    outcome = await tools_module._search_with(provider, "q", 5, _CREDS)

    assert "失效" not in outcome.content
    assert _LIVE in outcome.content
    # evidence 是落库与编号的来源：留在里面就还会占一个角标。
    assert [e.url for e in outcome.evidence] == [_LIVE]
    assert "1 条" in outcome.preview
    assert "失效" in outcome.preview


async def test_all_dead_is_not_reported_as_no_results(
    provider: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """搜到了但都打不开 ≠ 没搜到，要如实告诉模型。"""
    _dead(monkeypatch, _GONE, _LIVE)

    outcome = await tools_module._search_with(provider, "q", 5, _CREDS)

    assert outcome.evidence == ()
    assert "没有搜到" not in outcome.content
    assert "失效" in outcome.content
    assert "http" not in outcome.content
