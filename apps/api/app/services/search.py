"""联网搜索：provider 的选择与三种实现。

## 为什么要这一层

原先联网搜索只有一个 provider（Tavily），实现散在 ``tools.py`` 里。
现在有三条路：

1. **Tavily** —— 原有实现，行为不变
2. **Firecrawl** —— 新增。能顺带抓全文，news 结果带发布日期
3. **模型自带搜索**（Anthropic 服务端 ``web_search``）—— 兜底，不需要 key

前两个是「我们自己发 HTTP 请求、拿到结果自己落库自己编号」；第三个是
「模型直接调用 Anthropic 的服务端工具」，结果**内联**在响应里，不走
``tool_result`` 通道——所以它**不能**直接接进 argus 的引用体系
（详见 ``server_search`` 那部分的说明）。

## provider 的选择顺序

**按优先级依次尝试，失败就退到下一个**：

    Tavily（配了 key）→ Firecrawl（配了 key）→ 模型自带搜索

选 Tavily 优先是因为它是现有实现，用户配了它的行为**完全不变**——
角标编号、落库、引用全部照旧。Firecrawl 与 Tavily 同级，取决于谁的
key 有效。

**服务端搜索放在最后**，因为它的结果内联返回（模型看不到 argus 生成的
角标编号），要接进引用体系得**自己解析、自己落库、自己编号**——
所以它走的是「独立的一次模型请求」（见 ``server_search``），而不是
加进主循环的 tools。

它还有两个代价排在最后：一次额外的模型调用（比前两个贵），以及
结果只有标题与链接——正文要再抓一次网页才有（所以它落库前会抓一遍）。

## 为什么 Tavily 优先于 Firecrawl（即使两者都配了）

Tavily 是**已经在用**的 provider。切换 provider 会改变：

- 搜索结果的排序与覆盖面
- 落库的正文长度（Firecrawl 能给全文，Tavily 给摘要）
- 已有的错误分类与重试行为

这些都会改变用户看到的结果。所以「配了 Tavily 就用 Tavily」是
**保持现状**的最小改动。Firecrawl 是**新增能力**，不是替换。

## 错误处理

每个 provider 抛自己的异常，由 ``errors_search.py`` 的分类器按类型分派
（按异常类型判，不按状态码、不按消息关键词——后者在上游改措辞时失效）。

依赖是单向的：

    errors_base  ←  errors_tavily  ←  errors
                ←  errors_search  ←  errors
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Final, cast

import httpx

from app.services.credentials import ResolvedCredentials

logger = logging.getLogger(__name__)

# ── 常量 ──────────────────────────────────────────────────────

# Firecrawl 搜索端点。留这个口子是为了自建部署与测试打桩。
FIRECRAWL_DEFAULT_BASE_URL: Final = "https://api.firecrawl.dev"
FIRECRAWL_SEARCH_PATH: Final = "/v2/search"
"""搜索端点路径。

**v2 不是 v1**——v1 的 search 端点在 2026-12-10 停用（之后返回 410）。
见 :func:`firecrawl_search` 的说明。
"""

# 单次搜索取几条结果。与 Tavily 同量级——5 条够模型判断趋势，
# 再多只是往上下文里塞噪声。
#
# **常量定义在这里而不是 ``tools.py``**：``tools.py`` import 本模块
# （provider 的选择与调用都在那边），所以常量放在更底层的一方，
# 由 ``tools.py`` 反过来 import——依赖是单向的。反过来（``search.py``
# import ``tools.py`` 的常量）会成环。
SEARCH_MAX_RESULTS: Final = 5

# Firecrawl 单次请求的硬超时。Firecrawl 的搜索端点在开启 scrapeOptions
# 时会真的去抓网页，比 Tavily 的纯检索慢——所以比 Tavily 的 15s 宽。
FIRECRAWL_HARD_TIMEOUT_SECONDS: Final = 30.0

# **发给 Firecrawl 的服务端超时**（毫秒）。
#
# ⚠️ **必须 ≤ 客户端超时**。Firecrawl 自己的默认是 60000 ms
# （``scrapeOptions.timeout`` 同值）——比我们的 30 秒长。于是客户端
# 会先断开，而 Firecrawl 那边**还在抓**：
#
# - 抓取是**按页计费**的——白烧掉一整个 scrape job 的额度；
# - 服务端最终会返回 ``success: false``（``SCRAPE_TIMEOUT``），
#   但那时连接早就断了，我们什么也收不到。
#
# 所以把服务端的预算压到客户端之下，让**服务端先放弃**——它会返回一个
# 结构化的错误（带 ``code`` / ``error``），我们能如实报给用户。
FIRECRAWL_SERVER_TIMEOUT_MS: Final = 25_000

# 搜索结果的正文截断长度。单条太长会撑爆一轮上下文。
RESULT_CONTENT_CHARS: Final = 800


class SearchProviderError(Exception):
    """某个搜索 provider 调用失败。

    **不带 provider 名字**——调用方知道是谁失败了吗？不一定。
    分类时按异常链上的实际类型判（``services/errors_search.py``），
    不靠解析异常消息。

    ## 为什么它是「工具层」的异常

    分类器（``errors.classify_tool_error``）按**异常类型**分档，不按
    消息里的关键词。它认 Tavily 的裸异常类与 httpx 的状态码，但**不认**
    本项目自己的异常类——那会全部掉进「工具内部错误，请不要重复调用它」
    的兜底档。

    那一档对「key 无效」是**反的处置**：模型被告知别再试，而真因是
    该换 key。所以本类必须在分类器里被显式认出来（见
    ``errors.py`` 的 ``classify_tool_error``）。
    """


class SearchProviderRateLimitedError(SearchProviderError):
    """provider 限流。值得退避后重试。"""


class SearchProviderAuthFailedError(SearchProviderError):
    """**搜索 provider** 的 key 无效或没权限。**不可重试**——重试一万次也是同样的错。"""


class ServerSearchAuthFailedError(SearchProviderAuthFailedError):
    """**Anthropic 部署 key** 无效——「模型自带搜索」这条路的 key 坏了。

    ## 为什么要单独一类

    子类了 ``SearchProviderAuthFailedError``，所以**旧代码的判据照旧成立**
    （``errors_search.py`` 按类名认异常，见那里的说明）。

    但它要单独报，因为**处置完全不同**：

    - 搜索 provider 的 key 无效 → **这个用户**该去设置页配 key。
      换一把 key 就好，别的用户不受影响。
    - Anthropic 部署 key 无效 → **部署坏了**。主循环自己也要用它，
      所以整个研究流程都是废的——不是「搜索不可用」，是「模型调不动」。

    混在一起报，运维看到「工具 tavily_search 鉴权失败」会以为要去给
    用户配 Tavily key，而真因是部署的 ``ANTHROPIC_API_KEY`` 过期了。
    用户配了十把搜索 key 也没用。
    """


class SearchProviderTimeoutError(SearchProviderError):
    """provider 超时。值得重试。"""


@dataclass(frozen=True, slots=True)
class SearchResult:
    """一条搜索结果。

    与 ``services/web_sources.py`` 的 ``ToolEvidence`` 对齐但**故意不共用**：
    ``ToolEvidence`` 是「已经登记成引用之后」的形态，这里是「刚拿到、
    还没落库」。两者生命周期不同，合并会让落库逻辑与渲染逻辑纠缠。
    """

    title: str
    url: str
    excerpt: str
    """短摘要。"""
    content: str
    """完整正文。空串表示 provider 没给（退回 excerpt）。"""
    published_at: str | None = None
    """发布日期（ISO 8601）。**没有就是没有**——不用检索时间冒充。"""

    @property
    def body(self) -> str:
        """落库用的正文：有完整内容用完整内容，否则用摘要。"""
        return self.content or self.excerpt


@dataclass(frozen=True, slots=True)
class SearchOutcome:
    """一次搜索的结果。"""

    results: tuple[SearchResult, ...] = ()
    provider: str = ""
    """实际用的 provider 名（``tavily`` / ``firecrawl``）。"""


# ── provider 选择 ──────────────────────────────────────────────


def configured_providers(credentials: ResolvedCredentials) -> tuple[str, ...]:
    """这个用户可用的搜索 provider，**按尝试顺序**排好。

    只有**配了 key** 的 provider 才算数——服务端搜索不在这里，
    它由调用方单独处理（见模块 docstring 的「provider 的选择顺序」）。

    返回空元组 = 一个外部 provider 都没有 → 只能走服务端搜索。

    ⚠️ **Tavily 的可用性不在这里判**——它由调用方
    （``services/tools.py`` 的 ``get_tavily_client``）自己判。
    原因见那边的注释：那个模块级名字是既有的打桩点。
    """
    providers: list[str] = []
    if credentials.firecrawl_api_key:
        providers.append("firecrawl")
    return tuple(providers)


# ── Firecrawl ──────────────────────────────────────────────────


async def firecrawl_search(
    query: str,
    max_results: int,
    credentials: ResolvedCredentials,
) -> SearchOutcome:
    """调 Firecrawl 的搜索端点。

    ## 请求体

    ``POST {base_url}/v2/search``，body：

    ```json
    {
      "query": "...",
      "limit": 5,
      "sources": [{"type": "web"}],
      "scrapeOptions": {"formats": [{"type": "markdown"}], "onlyMainContent": true}
    }
    ```

    ``scrapeOptions`` 让 Firecrawl **顺带把网页正文抓回来**——一次请求
    拿到标题 + 摘要 + 全文，不用再发 N 次抓取请求。这比 Tavily 的
    摘要更适合落库后给 critic 做引用校验。

    代价是慢（要真去抓网页），所以超时比 Tavily 宽。

    ## 为什么是 v2

    Firecrawl 的 **v1 端点会在 2026-12-10 停用**（之后返回 HTTP 410）。
    官方迁移文档（``firecrawl-docs/migrate-to-v2.mdx``）原话：

    > The v1 scrape, crawl, batch scrape, search, map, and account
    > endpoints stop working on Thursday, December 10, 2026, 15:00 UTC,
    > and from then on they return HTTP 410.

    v2 的请求形状与 v1 不同（**这两处必须按 v2 写**）：

    - ``sources`` 从字符串数组变成对象数组：``[{"type": "web"}]``
    - ``formats`` 从字符串数组变成对象数组：``[{"type": "markdown"}]``
    - 结果从 ``data`` 移到 ``data.web``（``data.news`` / ``data.images``
      在请求对应 source 时才有）

    ## 错误

    Firecrawl 的错误是普通 HTTP 状态码（httpx 抛 ``HTTPStatusError``），
    与 Tavily 的裸异常类形态完全不同——所以这里把它翻成**本项目自己的**
    异常类（``SearchProviderAuthFailedError`` 等），
    由 ``services/errors_search.py`` 统一分类。

    **410 Gone**：v1 端点已停用。归到「服务不可用」——重试没有意义，
    但要说的是「这个 provider 的端点过期了」而不是笼统的「不可用」。
    """
    key = credentials.firecrawl_api_key
    if not key:
        raise SearchProviderAuthFailedError("FIRECRAWL_API_KEY 未配置")

    base = (credentials.firecrawl_base_url or FIRECRAWL_DEFAULT_BASE_URL).rstrip("/")
    # 接口文档给的地址带 /v2，照着填也要能用。
    url = f"{base.removesuffix('/v2')}{FIRECRAWL_SEARCH_PATH}"
    limit = max(1, min(max_results, SEARCH_MAX_RESULTS))

    # ⚠️ **v2 的形状**：sources 与 formats 都是**对象数组**，不是字符串数组。
    # 按 v1 写（``["web"]`` / ``["markdown"]``）会被拒。
    payload = {
        "query": query,
        "limit": limit,
        "sources": [{"type": "web"}],
        "scrapeOptions": {
            "formats": [{"type": "markdown"}],
            "onlyMainContent": True,
            # 服务端预算压到客户端之下（见 FIRECRAWL_SERVER_TIMEOUT_MS
            # 的注释）——让它自己放弃，我们才拿得到结构化的错误。
            "timeout": FIRECRAWL_SERVER_TIMEOUT_MS,
        },
        "timeout": FIRECRAWL_SERVER_TIMEOUT_MS,
    }

    try:
        async with httpx.AsyncClient(timeout=FIRECRAWL_HARD_TIMEOUT_SECONDS) as client:
            response = await client.post(
                url,
                json=payload,
                headers={
                    "Authorization": f"Bearer {key}",
                    "Content-Type": "application/json",
                },
            )
            response.raise_for_status()
            data = cast("dict[str, Any]", response.json())
    except httpx.TimeoutException as exc:
        # 超时是**可重试**的（网络抖动）——与「响应不是 JSON」（网关挂了，
        # 重试无用）分开。分类器按异常类型分档，两者给同样的处置会让
        # 模型分不清该重试还是该放弃。
        raise SearchProviderTimeoutError(
            f"Firecrawl 搜索超时（超过 {int(FIRECRAWL_HARD_TIMEOUT_SECONDS)} 秒）"
        ) from exc
    except httpx.HTTPStatusError as exc:
        status_code = exc.response.status_code
        if status_code in (401, 403):
            raise SearchProviderAuthFailedError(
                f"Firecrawl 鉴权失败（HTTP {status_code}）：API key 无效或没权限"
            ) from exc
        if status_code == 429:
            raise SearchProviderRateLimitedError("Firecrawl 超出用量上限") from exc
        if status_code == 410:
            # **410 Gone = 端点已停用**（v1 的 search 在 2026-12-10 之后
            # 就是这样）。重试没有意义——但要说明白是「端点过期」，
            # 不是笼统的「服务不可用」，否则排查会往错的方向走。
            raise SearchProviderError(
                "Firecrawl 搜索端点已停用（HTTP 410）——需要改用 v2 端点"
            ) from exc
        raise SearchProviderError(f"Firecrawl 搜索失败（HTTP {status_code}）") from exc
    except httpx.HTTPError as exc:
        raise SearchProviderError(f"Firecrawl 搜索失败：{type(exc).__name__}") from exc
    except ValueError as exc:
        # 响应不是 JSON——Firecrawl 前面挂了网关，或返回了 HTML 错误页。
        raise SearchProviderError("Firecrawl 返回的不是 JSON") from exc

    # ⚠️ **必须看 ``success``**——Firecrawl 的错误是 **HTTP 200 + success:false**。
    #
    # 官方错误文档（``/api-reference/errors``）明说：
    #
    # > ``success`` | boolean | **Always ``false`` on errors.**
    #
    # 错误体长这样（``success`` / ``code`` / ``error`` / ``jobId``）——
    # 字段都是字符串或布尔，形状见官方文档的 Errors 页。
    #
    # 不看它的话，Firecrawl 服务端失败（超时、引擎全挂）会被当成
    # 「空结果」——返回 ok=True + 「没有搜到相关结果。」，模型于是
    # 跟用户说「网上没有相关资料」，而真因是 Firecrawl 挂了。
    # **一个自信的错答案**，比一条错误横幅更坏。
    if data.get("success") is False:
        code = str(data.get("code") or "")
        message = str(data.get("error") or "")
        detail = "；".join(part for part in (code, message) if part)
        raise SearchProviderError(f"Firecrawl 搜索失败（{detail or '服务端返回 success=false'}）")

    return SearchOutcome(results=_parse_firecrawl(data), provider="firecrawl")


def _parse_firecrawl(data: dict[str, Any]) -> tuple[SearchResult, ...]:
    """从 Firecrawl 的响应里取出结果。

    ## 响应形状（v2）

    ```json
    {"success": true, "data": {"web": [
        {"url": "...", "title": "...", "description": "...",
         "markdown": "...", "metadata": {...}}
    ]}}
    ```

    ⚠️ **``success`` 是必填字段**（官方错误文档：「Always ``false`` on
    errors」）——失败时它是 ``false`` 且带 ``code`` / ``error``。
    那个检查在 ``firecrawl_search`` 里做（HTTP 200 也可能是失败），
    这里只解析成功的响应体。

    ## 形状有多种变体

    - v2 的结果在 ``data.web``（请求了 news/images 才有那两组）
    - ``data`` 直接是数组的形状也认（v1 与某些部署是那样）
    - 正文可能叫 ``markdown`` / ``content`` / ``description``
    - 日期可能在 ``metadata.publishedDate`` 或顶层 ``publishedDate``

    全部按「取到就用、取不到就跳过」处理——**不认识就当没有**，
    不用猜某个键名一定存在。

    ## 为什么这么保守

    形状认错了会**静默丢掉整批结果**——模型收到空列表，用户看到
    「搜不到任何东西」，而日志里什么异常都没有。所以每个字段都
    独立兜底，取不到就用空串而不是抛异常。
    """
    raw_data = data.get("data")
    items: list[dict[str, Any]] = []
    if isinstance(raw_data, list):
        items = [item for item in raw_data if isinstance(item, dict)]
    elif isinstance(raw_data, dict):
        for key in ("web", "news", "images"):
            group = raw_data.get(key)
            if isinstance(group, list):
                items.extend(item for item in group if isinstance(item, dict))

    results: list[SearchResult] = []
    for item in items:
        url = _first_str(item, "url")
        if not url:
            # 没有 URL 的结果没法去重、没法落成公开来源——跳过。
            continue
        title = _first_str(item, "title") or url
        description = _first_str(item, "description")
        markdown = _first_str(item, "markdown") or _first_str(item, "content")
        metadata = item.get("metadata")
        meta = metadata if isinstance(metadata, dict) else {}
        published = (
            _first_str(item, "publishedDate")
            or _first_str(meta, "publishedDate")
            or _first_str(meta, "published_at")
            or None
        )
        results.append(
            SearchResult(
                title=title,
                url=url,
                excerpt=description[:RESULT_CONTENT_CHARS],
                content=markdown[:RESULT_CONTENT_CHARS] if markdown else "",
                published_at=published,
            )
        )
    return tuple(results)


def _first_str(data: dict[str, Any], key: str) -> str:
    """取一个字符串字段；不是字符串或不存在时返回空串。"""
    value = data.get(key)
    return value.strip() if isinstance(value, str) else ""


__all__ = [
    "FIRECRAWL_DEFAULT_BASE_URL",
    "RESULT_CONTENT_CHARS",
    "SEARCH_MAX_RESULTS",
    "SearchOutcome",
    "SearchProviderAuthFailedError",
    "SearchProviderError",
    "SearchProviderRateLimitedError",
    "SearchProviderTimeoutError",
    "SearchResult",
    "ServerSearchAuthFailedError",
    "configured_providers",
    "firecrawl_search",
]
