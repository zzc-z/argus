"""模型自带搜索：Anthropic 服务端 ``web_search`` 工具。

## 为什么单独一个模块

这是**第三级**搜索 provider——前两级（Tavily / Firecrawl）我们自己对
外发 HTTP 请求、拿到结果自己落库自己编号。它不一样：模型直接调用
Anthropic 的服务端工具，结果**内联**在响应里。

## 为什么它不能直接接进引用体系

服务端搜索的结果不走 argus 的 ``tool_result`` 通道，所以：

- **模型看不到 argus 生成的角标编号** ``[n]``
- 结果**不会落成 ``document_chunks`` 行** → 不成为可引用的来源
  （前端角标点不动，用户核不了出处）
- ``encrypted_content`` 不可读，只能原样回传给模型

所以这里的做法是：**单独发一次模型请求**，只要搜索结果，
把它解析出来**自己落库、自己编号**，再作为普通文本喂回主循环。

## 为什么用「独立调用」而不是「加进主循环的 tools」

加进主循环的 tools 会让服务端工具的结果与 argus 自己的工具结果
混在同一个 ``content`` 数组里。那会带来两个真问题：

1. **引用编号对不上**——服务端结果没有 ``[n]``，模型在正文里写
   ``[3]`` 时可能指的是服务端结果，而引用表里 3 号是另一条。
2. **重置语义被破坏**——argus 的「流被掐断后整轮重发」靠
   ``reset_keep_chars`` 精确控制。服务端工具的 ``encrypted_content``
   必须原样回传，混入自定义工具的回合会让重发逻辑难以保证正确。

独立调用把这两件事隔开了：它有自己的请求、自己的响应、自己的落库，
主循环只看到一个普通的 ``tool_result``。

## 哪些模型能用（2026-11-29 实测，中转站 d.llmapi.pro）

| 模型 | 结果 |
|---|---|
| ``claude-sonnet-5`` | ✅ 8 条 |
| ``claude-haiku-5-5`` | ❌ 0 条 |
| ``claude-opus-5-5`` | ❌ 0 条 |

**失败的样子**：HTTP 200、**不抛异常**、响应里**没有**
``web_search_tool_result`` 块，模型回一句「当前环境未提供 web_search
工具，无法调用」。

所以**不能靠「工具声明被接受」判断可用**——必须检查响应块。
本模块用**固定的搜索模型**（``config.py`` 的
``search_model``，默认 ``claude-sonnet-5``）而不是主循环用的模型，
就是为了避开这个限制。

## 工具版本

``web_search_20260209``（动态过滤版）比 ``web_search_20250305``
**便宜得多**——同一查询 out tokens 5 vs 62，因为动态过滤在模型侧
筛掉了冗余结果。但它对模型有要求。

⚠️ **实测中转站的限制比官方文档更严**：官方说动态过滤版只支持
Opus 5.5/5、Sonnet 5.5/5，而实测 ``claude-sonnet-5``（不在官方名单里）
反而能用。所以这里**两个版本都做**，失败时退回基础版——而不是按
模型名硬编码分支（那份名单对中转站不成立）。
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import replace
from typing import Any, Final, cast

import anthropic

from app.models.source import SourceType
from app.services.credentials import ResolvedCredentials
from app.services.fetcher import fetch_for_ingest
from app.services.llm import get_anthropic_client
from app.services.parser import HtmlParser
from app.services.search import (
    SearchProviderError,
    SearchProviderRateLimitedError,
    SearchProviderTimeoutError,
    SearchResult,
    ServerSearchAuthFailedError,
)

logger = logging.getLogger(__name__)

# 服务端搜索工具的版本。**按可用性降序**排列，第一个失败试下一个。
#
# 新版（动态过滤）在模型侧先筛一遍结果，进上下文的是筛过的——
# 实测同一查询 out tokens 5 vs 62。
WEB_SEARCH_TOOL_TYPES: Final = ("web_search_20260209", "web_search_20250305")

# 一次搜索最多用几次服务端搜索。服务端搜索是**按次计费**的
# （Anthropic 侧有 per-search 费用），所以给个上限。
MAX_SEARCH_USES: Final = 3

# 服务端搜索的请求超时。它要真的去访问网络，比普通模型调用慢。
SERVER_SEARCH_TIMEOUT_SECONDS: Final = 60.0

# 抓到的结果条数上限。与其它 provider 的 ``SEARCH_MAX_RESULTS`` 同量级。
MAX_RESULTS: Final = 5

# 抓回来的正文截断长度。与 ``services/tools.py`` 的同名常量同值——
# **这里独立定义而不是 import**：``tools.py`` 已经 import 本模块，
# 反向 import 会成环。两处要一起改（都在「给模型看多少正文」这件事上）。
EXCERPT_CHARS: Final = 200
"""短摘要的长度——给 Analyst 核对用。"""
CONTENT_CHARS: Final = 800
"""完整正文的长度——落库与 critic 校验用。"""

# 抓网页正文的**整体**超时。
#
# ``fetcher`` 的 20 秒是每一跳的，而它最多跟 5 跳重定向——一条极慢的
# URL 能让整批抓取拖到 100 秒。搜索那一步有 60 秒预算，抓正文这阶段
# 原本是裸的，于是 agent 的工具调用会挂到研究流程的空闲计时器把它取消。
FETCH_BODIES_TIMEOUT_SECONDS: Final = 30.0


async def server_search(
    query: str,
    credentials: ResolvedCredentials,
    *,
    model: str,
) -> tuple[SearchResult, ...]:
    """用 Anthropic 服务端搜索查一次，返回解析后的结果。

    ## 为什么是「独立的一次模型请求」

    服务端工具的结果内联在响应里，不走 argus 的 ``tool_result`` 通道。
    主循环看不到它。要把它接进引用体系，就得自己解析、自己落库、
    自己编号——那正好是一次独立调用能做的事（见模块 docstring）。

    ## 为什么提示词要「不要写回答」

    我们要的是**搜索结果**，不是答案。模型顺手写一段总结就是
    白烧的 output tokens——实测同一查询 out tokens 5（新版，模型只调
    工具不说话）对 62（基础版，模型顺手写了几百字总结）。

    ## 失败的样子（重要）

    **HTTP 200 且不抛异常**，但响应里没有 ``web_search_tool_result``
    块——那是「这个模型/这条线路没有服务端搜索」。本函数把那种情况
    归成 ``SearchProviderError``，让调用方能退到别的 provider。

    这与「服务端搜索真的没找到结果」要分开：后者**有**
    ``web_search_tool_result`` 块，只是列表是空的。
    """
    client = get_anthropic_client(credentials)

    last_error: str = "服务端搜索没有返回结果"
    for tool_type in WEB_SEARCH_TOOL_TYPES:
        try:
            content = await _request_search(client, query, model, tool_type)
        except anthropic.AuthenticationError as exc:
            # **key 无效**——不可重试，要说清楚「换 key」而不是「稍后重试」。
            #
            # 抛具体的子类而不是基类：分类器按异常类型分档，基类会掉进
            # 「暂时不可用、可重试」那一档，模型于是反复重试一把坏 key
            # 直到轮次耗尽。
            #
            # 抛的是 ``ServerSearchAuthFailedError`` 而不是通用的
            # ``SearchProviderAuthFailedError``：这把 key 是**部署级**的
            # Anthropic key，不是用户配的搜索 key——坏了是部署坏了，
            # 该让运维去换 ``ANTHROPIC_API_KEY``，而不是让用户去设置页
            # 配 Tavily（见那个类的说明）。
            raise ServerSearchAuthFailedError(
                f"服务端搜索鉴权失败：{exc}"
            ) from exc
        except anthropic.PermissionDeniedError as exc:
            raise ServerSearchAuthFailedError(
                f"服务端搜索没有权限：{exc}"
            ) from exc
        except anthropic.RateLimitError as exc:
            raise SearchProviderRateLimitedError(
                f"服务端搜索被限流：{exc}"
            ) from exc
        except (anthropic.APIStatusError, anthropic.APIConnectionError, anthropic.APITimeoutError) as exc:
            # 版本不兼容（400）/ 这条线路不支持该工具（404）/ 网络问题
            # → 试下一个版本。
            #
            # **只捕这几类**：它们是「这个版本用不了」的真实形态。
            # 别的异常（我们自己的 bug、代码写错）不该被当成「换个版本
            # 也许能行」——那会把真 bug 藏起来。
            last_error = f"{type(exc).__name__}: {exc}"
            logger.info(
                "服务端搜索 %s 不可用，试下一个版本：%s",
                tool_type,
                type(exc).__name__,
            )
            continue

        if not _has_result_block(content):
            # **没有结果块** = 这条线路/这个模型没有服务端搜索。
            # 换另一个工具版本试——不同版本的后端可能不同。
            last_error = "服务端搜索没有返回结果块"
            continue

        results = _parse_results(content)
        if results:
            # **补正文**——服务端搜索只给标题与链接，不补的话落库会
            # 全部跳过（正文为空），模型拿不到任何可引用来源。
            return await _fetch_bodies(results)
        # **有结果块但列表是空的** = 「真的没搜到」，不是「不可用」。
        #
        # 这两件事必须分开：前者该如实告诉模型「网上没有相关资料」，
        # 后者该说「搜索服务不可用、等会儿再试」。混成一句的话，
        # 模型会把「线路不支持」说成「网上没有」，给用户一个自信的错答案。
        #
        # 这里**不再试下一个工具版本**——结果块存在说明服务端搜索是通的，
        # 换个版本也只是同样的空结果。
        return ()

    raise SearchProviderError(f"服务端搜索不可用（{last_error}）")


def _has_result_block(content: list[dict[str, Any]]) -> bool:
    """响应里有没有 ``web_search_tool_result`` 块。

    ## 为什么必须单独判

    两种「没有结果」要分开：

    - **没有这个块** → 这条线路/这个模型**没有服务端搜索**。实测
      （中转站 llmapi.pro）：``claude-haiku-5-5`` 与
      ``claude-opus-5-5`` 收到工具声明后回一句「当前环境未提供
      web_search 工具」，响应里**没有**这个块。→ 服务不可用。
    - **有这个块但列表是空的** → 服务是通的，**真的没搜到**。→ 如实
      告诉模型「没搜到」。

    混成一句的话，模型会把「线路不支持」说成「网上没有相关资料」——
    一个自信的错答案，比一条错误横幅更坏。
    """
    return any(block.get("type") == "web_search_tool_result" for block in content)


async def _request_search(
    client: Any,
    query: str,
    model: str,
    tool_type: str,
) -> list[dict[str, Any]]:
    """发一次带服务端搜索工具的请求，返回响应里的 content 块。

    **只要工具结果**：提示词明确说「不要写回答」，但模型可能不听——
    那时它的文字是多余的，我们只用 ``web_search_tool_result`` 块。

    ## 超时（必须有）

    这个调用比普通模型调用慢（服务端要真的去访问网络），而且**挂住
    不会自己结束**——没有超时的话，中转站不返回时整轮研究的 tool 调用
    就停在那里，SSE 流不结束也不发 error 帧：用户看到「转圈转不完」。

    同一层的 Tavily 路径有 ``asyncio.wait_for``、Firecrawl 路径有
    ``httpx`` 的 timeout——只有这里漏了。
    """
    try:
        response = await asyncio.wait_for(
            client.messages.create(
                model=model,
                max_tokens=1024,
                tools=[
                    {"type": tool_type, "name": "web_search", "max_uses": MAX_SEARCH_USES}
                ],
                messages=[
                    {
                        "role": "user",
                        "content": (
                            f"用 web_search 搜索：{query}\n\n"
                            "只需要调用搜索工具拿到结果，不要写任何回答。"
                        ),
                    }
                ],
            ),
            timeout=SERVER_SEARCH_TIMEOUT_SECONDS,
        )
    except TimeoutError as exc:
        # 超时是**可重试**的（网络抖动），与「key 无效」分开。
        raise SearchProviderTimeoutError(
            f"服务端搜索超时（超过 {int(SERVER_SEARCH_TIMEOUT_SECONDS)} 秒）"
        ) from exc
    return cast("list[dict[str, Any]]", response.model_dump(exclude_none=True)["content"])


def _parse_results(content: list[dict[str, Any]]) -> tuple[SearchResult, ...]:
    """从响应块里取出搜索结果。

    ## 两种「没有结果」要分开

    - **没有 ``web_search_tool_result`` 块** → 这个模型/线路没有服务端
      搜索（实测 Haiku 与 Opus 就是这样）。返回空元组，调用方据此退到
      别的 provider。
    - **有块但列表是空的** → 真的没搜到。这时应该告诉用户「没搜到」，
      而不是「服务不可用」。

    ## 结果块里的字段

    ``web_search_result`` 块有 ``title`` / ``url`` / ``page_age`` /
    ``encrypted_content``。``encrypted_content`` 不可读——它是给模型
    回传用的密文，与我们要的「标题 + 链接」无关。

    ## 服务端搜索**不给正文**，所以这里要自己抓

    结果只有标题与链接。而 ``web_sources.register_web_sources`` 会
    跳过正文为空的结果（``if not content.strip(): continue``）——
    于是**一条都落不了库**，模型拿不到任何可引用来源。

    所以这里为每条结果抓一次网页正文（与 Firecrawl 的
    ``scrapeOptions`` 同一个效果），抓不到才退回标题。
    """
    results: list[SearchResult] = []
    for block in content:
        if block.get("type") != "web_search_tool_result":
            continue
        inner = block.get("content")
        if not isinstance(inner, list):
            # 错误对象（例如 ``max_uses_exceeded``）——不是结果。
            continue
        for item in inner:
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or "")
            if not url:
                # 没有 URL 的结果没法去重、没法落成公开来源。
                continue
            title = str(item.get("title") or url)
            results.append(
                SearchResult(
                    title=title,
                    url=url,
                    # 服务端搜索只给标题与链接。正文由 ``_fetch_bodies``
                    # 补上；抓不到时用标题兜底（见那里的说明）。
                    excerpt="",
                    content="",
                    published_at=_published_at(item),
                )
            )
    return tuple(results[:MAX_RESULTS])


async def _fetch_bodies(results: tuple[SearchResult, ...]) -> tuple[SearchResult, ...]:
    """给没有正文的结果抓网页正文。

    ## 为什么必须抓

    服务端搜索的结果只有标题与链接，而落库会跳过正文为空的结果——
    不抓的话**一条都成不了可引用来源**（用户看到「搜到了，但角标点不动、
    没有出处」）。

    ## 抓不到怎么办

    **丢掉这一条**（不落库）。

    为什么不用标题冒充正文：critic 校验的是「正文里的结论能不能从
    原文得到」。拿标题当原文，等于**用标题证明标题**——而标题常常
    与结论几乎一字不差，于是校验「通过」，可事实上原文根本没抓到。
    用户点开角标看到的是同一句话，无法核实。**这比不落库更坏。**

    丢掉是安全的：模型只看得到**已登记成功**的条目
    （``render_web_evidence(entries)`` 只渲染登记成功的那些），
    所以没登记的结果不会出现在证据块里，模型无从引用一个不存在的
    角标。

    ## 并发抓 + 整体超时

    最多 5 条结果，串行抓最坏 5×20 秒。并发后是最坏 20 秒。

    ⚠️ **整体还要套一个超时**：``fetcher`` 的 20 秒是**每一跳**的
    超时，而它最多跟 5 跳重定向——一条恶意/极慢的 URL 能让整批抓取
    拖到 100 秒。服务端搜索的 60 秒预算只管**搜索那一步**
    （``_request_search`` 返回后就没预算了），抓正文这阶段是裸的。

    不套超时的话：agent 的工具调用会挂在那里，直到研究流程的 180 秒
    空闲计时器把整轮研究取消——**报告全丢**。
    """
    if not results:
        return results

    try:
        bodies = await asyncio.wait_for(
            asyncio.gather(
                *(_fetch_one(r.url) for r in results),
                return_exceptions=True,
            ),
            timeout=FETCH_BODIES_TIMEOUT_SECONDS,
        )
    except TimeoutError:
        # 抓正文整体超时——这次搜索没有可引用的来源。
        #
        # 报「超时」而不是「没有结果」：真的没搜到与抓不动是两回事，
        # 前者不该重试，后者该。
        raise SearchProviderTimeoutError(
            f"抓取网页正文超时（超过 {int(FETCH_BODIES_TIMEOUT_SECONDS)} 秒）"
        ) from None

    kept: list[SearchResult] = []
    for result, body in zip(results, bodies, strict=True):
        if isinstance(body, BaseException):
            # 抓取失败（超时 / 403 / 站点挂了）——丢掉这条。
            logger.info("服务端搜索结果抓取失败，跳过：%s", type(body).__name__)
            continue
        cleaned = body.strip()
        if not cleaned:
            # 抓回来了但提不出正文（页面是 JS 渲染的、或正文提取失败）。
            logger.info("服务端搜索结果没有正文，跳过")
            continue
        kept.append(
            replace(
                result,
                excerpt=cleaned[:EXCERPT_CHARS],
                content=cleaned[:CONTENT_CHARS],
            )
        )
    return tuple(kept)


async def _fetch_one(url: str) -> str:
    """抓一个网页的正文。失败抛异常（由调用方兜住）。"""
    raw = await fetch_for_ingest(url, SourceType.HTML)
    blocks = HtmlParser().parse(raw)
    return "\n\n".join(block.text for block in blocks)


def _published_at(item: dict[str, Any]) -> str | None:
    """发布日期。**没有就是没有**——不用检索时间冒充。

    服务端搜索的 ``page_age`` 实测为空字符串，所以这里通常返回 None。
    留着这个字段是为了将来中转站支持了就能直接用。
    """
    age = item.get("page_age")
    if isinstance(age, str) and age.strip():
        return age.strip()
    return None


__all__ = [
    "MAX_RESULTS",
    "MAX_SEARCH_USES",
    "SERVER_SEARCH_TIMEOUT_SECONDS",
    "WEB_SEARCH_TOOL_TYPES",
    "server_search",
]
