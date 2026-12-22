"""找出已经失效的链接：搜索结果交给模型之前，先用程序访问一遍。

搜索服务的索引会过期：2026-12-21 有份报告 6 次引用同一个页面，用户点开是 410 Gone。
模型看不出链接是死的，程序访问一次就知道，所以失效的在这里剔除，模型看不到也就不会引用。

**只有 404 / 410 算失效**。403 / 429 多半是反爬，用户的浏览器打得开；超时与连接失败说明不了
页面在不在。这些一律保留。

**用 GET 不用 HEAD**：实测 wiki.lib00.com 对 HEAD 回 404、对 GET 回 200。只读响应头，不下载正文。
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Iterable
from typing import Final

import httpx

from app.config import get_settings
from app.services.fetcher import (
    MAX_REDIRECTS,
    USER_AGENT,
    FetchError,
    ensure_public,
    redirect_target,
)

logger = logging.getLogger(__name__)

# 每条链接（含跳转）的总时限。各条并发，所以整次检查最多多等这么久。
# 实测并发 15 条时 p90 为 4.48 秒；查不完的按「没查成」保留。
LINK_CHECK_TIMEOUT_SECONDS: Final = 5.0

_GONE_STATUSES: Final = frozenset({404, 410})

# 单条链接没查成的正常情况。ValueError 覆盖畸形网址（urlsplit 与 IDNA 编码都抛它）。
_UNCHECKED: Final = (FetchError, httpx.HTTPError, httpx.InvalidURL, TimeoutError, ValueError)


async def find_dead_links(urls: Iterable[str]) -> frozenset[str]:
    """返回 ``urls`` 里确认已失效的那些。没查成的不算失效。"""
    targets = list(dict.fromkeys(url for url in urls if url))
    if not targets:
        return frozenset()

    async with httpx.AsyncClient(
        timeout=LINK_CHECK_TIMEOUT_SECONDS,
        follow_redirects=False,
        headers={"User-Agent": USER_AGENT},
    ) as client:
        results = await asyncio.gather(
            *(
                asyncio.wait_for(_final_status(client, url), LINK_CHECK_TIMEOUT_SECONDS)
                for url in targets
            ),
            return_exceptions=True,
        )

    failures: list[Exception] = []
    for result in results:
        if isinstance(result, _UNCHECKED):
            failures.append(result)
        elif isinstance(result, BaseException):
            raise result
    if len(failures) == len(targets):
        # 一条都没查成 = 这道检查没生效，不能悄无声息。
        logger.warning(
            "%d 条搜索结果链接都没查成，未做失效过滤（首个原因：%s %s）。"
            "若本机代理把域名解析到 198.18.x，设 LINK_CHECK_ALLOW_FAKE_IP=true",
            len(targets),
            type(failures[0]).__name__,
            failures[0],
        )

    dead = frozenset(
        url for url, status in zip(targets, results, strict=True) if status in _GONE_STATUSES
    )
    if dead:
        logger.info("剔除 %d 条已失效的搜索结果链接：%r", len(dead), sorted(dead))
    return dead


async def _final_status(client: httpx.AsyncClient, url: str) -> int:
    """跟完跳转后的状态码。每一跳都先确认目标不是内网。"""
    allow_fake_ip = get_settings().link_check_allow_fake_ip
    for _hop in range(MAX_REDIRECTS + 1):
        await ensure_public(url, allow_fake_ip=allow_fake_ip)
        async with client.stream("GET", url) as resp:
            if not resp.is_redirect:
                return resp.status_code
            url = redirect_target(resp)
    raise FetchError("重定向次数过多")
