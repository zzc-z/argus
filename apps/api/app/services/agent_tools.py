"""工具执行与检索上下文。

## 为什么独立成模块

主循环只管「什么时候调工具」，这一层管「怎么调、调完把什么交给模型」。
两者各自都够长，合在一个文件里会超 800 行。

## 一条硬约束

``execute_tool`` 保证不抛异常——工具失败会变成 ok=False 的 tool_result
喂回模型，让它自己决定重试还是换路径，用户至少还能拿到答案。
"""

from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator
from typing import Any, cast

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.models.source import Source
from app.services.citation import Reference, ReferenceTable
from app.services.credentials import ResolvedCredentials
from app.services.spaces import ResearchScope
from app.services.stages import Plan
from app.services.stream import AgentEvent, ReferenceEvent, ToolCallEvent
from app.services.tools import ToolContext, ToolSpec, execute_tool

logger = logging.getLogger(__name__)


# ── 工具执行 ──────────────────────────────────────────────────


async def _run_tools(
    tool_calls: list[dict[str, Any]],
    sink: list[dict[str, Any]],
    context: ToolContext | None,
    collected_refs: list[Reference],
) -> AsyncIterator[AgentEvent]:
    """执行一轮里模型要的所有工具，产出 start/end 事件并往 sink 累积结果。

    execute_tool 保证不抛异常——工具失败会变成 ok=False 的 tool_result
    喂回模型，让它自己决定重试还是换路径，用户至少还能拿到答案。

    sink 与 context 都由调用方持有而不是模块级全局：SSE 是并发的，两个
    用户同时提问时全局变量会让 tool_result 互相污染，模型拿到别人的
    搜索结果。context 里的引用表同理——共用一个表会让两个请求串号。
    """
    for call in tool_calls:
        call_id = str(call.get("id", ""))
        name = str(call.get("name", ""))
        tool_input = cast("dict[str, Any]", call.get("input") or {})

        yield ToolCallEvent(
            call_id=call_id,
            phase="start",
            name=name,
            tool_input=tool_input,
        )

        started = time.monotonic()
        outcome = await execute_tool(name, tool_input, context)
        elapsed_ms = int((time.monotonic() - started) * 1000)

        yield ToolCallEvent(
            call_id=call_id,
            phase="end",
            name=name,
            ok=outcome.ok,
            elapsed_ms=elapsed_ms,
            preview=outcome.preview,
            error_code=outcome.error_code,
        )

        if outcome.references:
            # 累积给 critic 用。ReferenceTable 是 **per-request** 的
            # （在 _build_context 里创建一次，循环外），所以跨轮编号稳定，
            # 正文里的 [n] 与它对得上。
            #
            # local_search 返回的是**全量表**（累积会有重复，按 chunk_id
            # 去重后无影响）；联网搜索返回的是**本次新增**的那些——
            # 两种来源都要累积，落盘的 report_sources 才知道有哪些角标
            # 该记。
            collected_refs.extend(outcome.references)
            # 公开来源有 URL（``Source.url``）——前端角标 tooltip 要能
            # 显示它。用户上传的资料没有 URL，传空串。
            urls = await _source_urls(context, {ref.source_id for ref in outcome.references})
            yield ReferenceEvent(
                references=[
                    ref.to_citation(url=urls.get(ref.source_id, "")) for ref in outcome.references
                ],
            )

        sink.append(
            {
                "type": "tool_result",
                "tool_use_id": call_id,
                "content": outcome.content,
                "is_error": not outcome.ok,
            }
        )


# ── 辅助 ──────────────────────────────────────────────────────


def _build_context(
    user_id: int,
    db: AsyncSession | None,
    vec_engine: AsyncEngine | None,
    session_maker: async_sessionmaker[AsyncSession] | None = None,
    credentials: ResolvedCredentials | None = None,
    *,
    space_id: int | None = None,
) -> ToolContext | None:
    """能拿到数据库就建上下文，否则返回 None（对应「无检索上下文」）。

    每次调用新建一个 ``ReferenceTable``：编号是**每个请求独立**的，
    共用会让两个并发请求的 ``[1]`` 指向不同切片。

    ## 为什么 ``vec_engine`` 可以是 None

    只有 ``local_search`` 需要向量引擎。联网搜索结果落成可引用来源
    （见 ``app/services/web_sources.py``）只需要 ``db``——而把
    ``vec_engine`` 设成必填的话，「没有向量引擎」会连累「联网来源不占
    角标号」，那两件事没关系。

    缺向量引擎时 ``local_search`` 自己报「没有检索上下文」，不会崩。

    ``session_maker`` 传给公开来源用——它们要另开短事务落库，不能占着
    主事务的 SQLite 写锁跑完整个研究（见 ``ToolContext.session_maker``）。
    """
    if db is None or credentials is None:
        return None
    return ToolContext(
        db=db,
        vec_engine=vec_engine,
        user_id=user_id,
        citations=ReferenceTable(),
        credentials=credentials,
        session_maker=session_maker,
        space_id=space_id,
    )


# 输出形态的说明。排在用户问题**之后**。
#
# ## 为什么要有
#
# 2026-12-08 研究测试 v1 的 10 份报告里，**6 份**的开头是英文过程叙述：
# 「I'll research this for you.」「I'll start by searching the user's
# private materials for this action plan.」。中文报告夹一句英文，像调试输出。
#
# ## 为什么不能用代码过滤
#
# 那段话走的是**最终轮**的正文通道——最后一轮没有 tool_calls，主循环的
# reset 机制不会清掉它。协议层分不出「过程叙述」与「正文」：Anthropic 的
# progress-update 通道中转站不实现（见 ``agent_turn._stream_turn_once``），
# 只能靠「轮末有没有 tool_calls」判，而最终轮正好没有。
#
# 按前缀删也会误伤：那句英文可能带内容（「I'll research the specifications
# for both.」），而用户真要英文报告时，首句英文是正常正文。
#
# 所以治在提示词上——模型别写开场白。
OUTPUT_FORMAT_INSTRUCTION = (
    "\n\n（输出要求："
    "1. 你的**最终回答**要直接以正文开头——不要写任何开场白或过程叙述"
    "（「我来查一下」「I'll research this for you」「让我先看看」这类句子"
    "一律不要写，也不要用它开头）。"
    "2. 用**中文**回答。"
    "3. 引用检索到的内容时在句末标上角标编号。"
    "）"
)


WEB_OFF_INSTRUCTION = (
    "\n\n（注意：用户选择了本次不搜索公开网络。只依据检索到的私有资料回答，"
    "资料里没有的内容如实说明，不要用已有知识补数字。）"
)

# 研究空间的「研究要求」。放在用户消息里而不是 system：它是用户自己写的要求，
# 不该盖过 system 里的引用与防注入规则。
SPACE_INSTRUCTIONS = (
    "\n\n（这个课题的研究要求，写作时遵守；语言与写法跟上面的输出要求冲突时以这里为准，"
    "角标规则不变：\n{instructions}\n）"
)


def _build_user_prompt(
    question: str,
    tools: tuple[ToolSpec, ...],
    has_local: bool,
    plan: Plan | None = None,
    scope: ResearchScope | None = None,
) -> str:
    """拼用户提示词。工具不可用时明说，避免模型编造引用。

    不说的话模型会按「应该联网」的常识去编造引用——用户分不清哪些是
    查到的、哪些是模型想象的。

    ``plan`` 是 Supervisor 的拆解结果。它的子任务拼在**末尾**而不是
    开头：问题原文必须是模型看到的第一样东西，否则它会把「检索建议」
    当成用户的要求来回答。

    ``scope`` 带来两处：用户关掉了公开网络时换一句说明（那是用户的选择，不是
    环境没配好），空间的研究要求拼在输出要求之后。
    """
    scope = scope or ResearchScope()
    names = {spec.name for spec in tools}
    notes: list[str] = []
    if scope.web and "tavily_search" not in names:
        notes.append("未配置联网搜索工具")
    if not has_local:
        notes.append("无法检索你的私有资料")
    body = question
    if notes:
        body = (
            f"{question}\n\n（注意：当前环境{'、'.join(notes)}，"
            "请基于已有知识回答，并说明信息可能不完整。）"
        )
    if not scope.web:
        body += WEB_OFF_INSTRUCTION
    body += OUTPUT_FORMAT_INSTRUCTION
    if scope.instructions:
        body += SPACE_INSTRUCTIONS.format(instructions=scope.instructions)
    if plan is not None:
        body += plan.as_prompt_line()
    return body


async def _source_urls(
    context: ToolContext | None,
    source_ids: set[int],
) -> dict[int, str]:
    """取一批来源的 URL。查不到就不给。

    公开来源（``source_type="web"``）有 URL，用户上传的资料没有。

    **一条查询**而不是每个 source_id 查一次——一轮研究最多 20 条引用（``citation.MAX_REFERENCES``），
    逐个查就是 20 次 SELECT（N+1）。

    查不到不是错误——引用表里的 chunk 可能来自已被删除的资料。
    """
    if context is None or not source_ids:
        return {}
    try:
        rows = (
            await context.db.execute(select(Source.id, Source.url).where(Source.id.in_(source_ids)))
        ).all()
    except Exception:
        logger.warning("取来源 URL 失败", exc_info=True)
        return {}
    return {row_id: url or "" for row_id, url in rows}
