"""联网搜索 provider 的错误码与异常分类。

## 为什么单独一个模块

搜索 provider 的错误形态**是它们自己的事**：Tavily 抛裸 ``Exception``
子类，Firecrawl 走 httpx（带状态码），本项目的 ``services/search.py``
抛自己的异常类。三种形态各不相同。

把这层知识塞进通用的 ``errors.py``，那个文件就同时装着「怎么分类」
与「各 provider 怎么报错」两件事——换掉一个 provider 要动的地方也多一处。

依赖是单向的：

    errors_base  ←  errors_tavily  ←  errors
                ←  errors_search  ←  errors

## 判据

异常类型，不看状态码、不看消息里的关键词。按关键词会在上游改措辞时
失效——那正是本项目 CR 历史上报过的「静默失败」类型。
"""

from __future__ import annotations

from app.services.errors_base import (
    TOOL_AUTH_FAILED,
    TOOL_DEPLOY_AUTH_FAILED,
    TOOL_RATE_LIMITED,
    TOOL_TIMEOUT,
    TOOL_UNAVAILABLE,
    Classified,
    cause_chain,
)


def find_search_error(exc: BaseException) -> BaseException | None:
    """找出异常链上的搜索 provider 错误类。认不出来返回 None。

    沿 cause 链找：provider 的异常可能被我们的代码包过一层。

    **故意不 import ``services/search.py``**——那会造成循环导入
    （``search`` 要用本模块的错误码来分类，本模块又要认它的异常类）。
    所以这里按**类名**认，而不是 import 进来 isinstance 判。

    类名匹配是这里的取舍：它避开了循环导入，代价是改名要同步改这里。
    认不出来的异常类会掉进「工具内部错误」兜底档——那是安全的
    （不会给出错误的处置建议）。
    """
    for item in cause_chain(exc):
        if type(item).__name__ in _SEARCH_ERROR_NAMES:
            found: BaseException = item
            return found
    return None


# 本项目搜索层的异常类名。见 ``find_search_error`` 的说明——按类名认
# 是为了避开 ``search`` ↔ ``errors_search`` 的循环导入。
_SEARCH_ERROR_NAMES = frozenset(
    {
        "ServerSearchAuthFailedError",
        "SearchProviderAuthFailedError",
        "SearchProviderRateLimitedError",
        "SearchProviderTimeoutError",
        "SearchProviderError",
    }
)


def classify_search_error(exc: BaseException, tool_name: str) -> Classified:
    """搜索 provider 的错误 → 分类。

    ## 为什么每一档的可重试性不同

    - **鉴权失败**：key 无效。重试一万次也是同样的错 → 不可重试。
      让模型别再试，它就会改用已有信息作答，而不是烧掉轮次上限。
    - **限流**：等会儿就好了 → 可重试。
    - **超时**：网络抖动 → 可重试。
    - **其它**：provider 内部的问题 → 不可重试（重试会耗尽轮次上限）。

    ## 为什么按**类名**判而不是 isinstance

    本模块**故意不 import** ``services/search.py``（那会成环，见
    ``find_search_error`` 的说明）。所以这里拿到的 ``exc`` 是从异常链上
    按名字找到的**具体那个**异常——``ServerSearchAuthFailedError``
    与它的父类 ``SearchProviderAuthFailedError`` 是两个不同的名字，
    分得开。
    """
    name = type(exc).__name__
    message = str(exc)

    if name == "ServerSearchAuthFailedError":
        # **部署级**的 Anthropic key 无效——不是用户配的搜索 key。
        #
        # 处置完全不同：这一档是运维去换 ``ANTHROPIC_API_KEY``，而
        # 下面那档是用户去设置页配搜索 key。报错了方向就废了。
        return Classified(
            TOOL_DEPLOY_AUTH_FAILED,
            "模型自带搜索鉴权失败：部署的 Anthropic API key 无效或无权限，请检查 ANTHROPIC_API_KEY。",
            preview="部署 API key 无效",
            retryable=False,
        )
    if name == "SearchProviderAuthFailedError":
        return Classified(
            TOOL_AUTH_FAILED,
            f"工具 {tool_name} 鉴权失败：{message}",
            preview=f"{tool_name} key 无效",
            retryable=False,
        )
    if name == "SearchProviderRateLimitedError":
        return Classified(
            TOOL_RATE_LIMITED,
            f"工具 {tool_name} 被限流，请稍后重试",
            preview=f"{tool_name} 被限流",
        )
    if name == "SearchProviderTimeoutError":
        return Classified(
            TOOL_TIMEOUT,
            f"工具 {tool_name} 执行超时",
            preview=f"{tool_name} 超时",
        )
    # 走到这里 = 普通的 provider 失败（网络错、响应形状不对等）。
    #
    # 归到「不可用」而不是「内部错误」：它是**外部服务**的问题，
    # 换个查询词或过一会儿可能就好了。报成「不要重复调用它」会让
    # 模型直接放弃这次检索，而那不是用户的真实处境。
    return Classified(
        TOOL_UNAVAILABLE,
        f"工具 {tool_name} 暂时无法连接外部搜索服务。请稍后重试，或改用其他方式回答。",
        preview="外部服务不可用",
    )


__all__ = ["classify_search_error", "find_search_error"]
