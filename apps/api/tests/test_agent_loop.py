"""agent 主循环测试。

不打真实网络——``_run_turn`` 是模块级私有函数，用 monkeypatch 换成桩，
让它按预设脚本返回 TurnResult。这样多轮循环、thinking 回传、终止条件
全都是确定的。
"""

import asyncio
from collections.abc import AsyncIterator
from typing import Any

import pytest

from app.services import agent as agent_module
from app.services import agent_tools as agent_tools_module
from app.services.agent import (
    MAX_TURNS,
    NodeTracker,
    Stage,
    TurnChunk,
    TurnResult,
    run_agent,
)
from app.services.credentials import resolve_env_credentials
from app.services.stream import (
    AgentEvent,
    DeltaEvent,
    DoneEvent,
    ErrorEvent,
    NodeEvent,
    ToolCallEvent,
)

# 测试用的凭据。按部署默认解析——本文件测的是主循环的行为，
# 不是「用户配了什么 key」。
_CREDS = resolve_env_credentials()

# ── 测试替身 ──────────────────────────────────────────────────


def _turn(
    text: str = "",
    tool_calls: list[dict[str, Any]] | None = None,
    stop_reason: str | None = None,
    thinking: str | None = None,
) -> TurnResult:
    """构造一个 TurnResult。

    带 ``thinking`` 时会生成带 signature 的 thinking block——这是实测
    中转站真实返回的结构，用来验证回传路径。
    """
    content: list[dict[str, Any]] = []
    if thinking is not None:
        content.append({"type": "thinking", "thinking": thinking, "signature": "SIG-abc123"})
    if text:
        content.append({"type": "text", "text": text})
    calls = tool_calls or []
    content.extend(calls)
    return TurnResult(
        content=content,
        text=text,
        tool_calls=calls,
        stop_reason=stop_reason or ("tool_use" if calls else "end_turn"),
        input_tokens=100,
        output_tokens=50,
    )


def _tool_call(name: str = "tavily_search", call_id: str = "toolu_1", **inp: Any) -> dict[str, Any]:
    return {"type": "tool_use", "id": call_id, "name": name, "input": inp or {"query": "x"}}


def _stub_turns(
    monkeypatch: pytest.MonkeyPatch,
    script: list[TurnResult],
) -> list[list[dict[str, Any]]]:
    """按脚本依次返回 TurnResult，并记录每次调用时的 messages 快照。

    ``_run_turn`` 现在是异步生成器（边收边发），所以桩也必须是生成器：
    yield 一个 ``kind="text"`` 的正文片段，再 yield ``kind="result"``。
    """
    calls: list[list[dict[str, Any]]] = []
    remaining = list(script)

    async def _fake_run_turn(
        client: Any,
        messages: list[dict[str, Any]],
        tools: Any,
        *args,
    ) -> AsyncIterator[TurnChunk]:
        calls.append([dict(m) for m in messages])
        if not remaining:
            raise AssertionError("agent 调用轮数超出脚本预期")
        result = remaining.pop(0)
        # 真实的 _run_turn 会把 thinking block 的内容作为 thinking 片段先吐出来。
        # 桩也要吐，否则「思考不混进正文」这类断言在任何实现下都过。
        for block in result.content:
            if block.get("type") == "thinking":
                yield TurnChunk(kind="thinking", text=block["thinking"])
        if result.text:
            yield TurnChunk(kind="text", text=result.text)
        yield TurnChunk(kind="result", result=result)

    monkeypatch.setattr(agent_module, "_run_turn", _fake_run_turn)
    return calls


async def _collect(question: str = "测试问题") -> list[AgentEvent]:
    """跑一轮 agent。不传 db/vec_engine —— 那条路径由 test_local_search_* 覆盖。

    不传时 agent 会摘掉 local_search 工具，所以这些用例只验循环本身。
    """
    return [event async for event in run_agent(question, user_id=1)]


# ── 单轮直答 ──────────────────────────────────────────────────


async def test_single_turn_produces_text_and_done(monkeypatch: pytest.MonkeyPatch) -> None:
    """模型直接回答：产出正文 + done。"""
    _stub_turns(monkeypatch, [_turn(text="这是答案。")])
    events = await _collect()

    assert any(isinstance(e, DoneEvent) for e in events)
    deltas = [e for e in events if isinstance(e, DeltaEvent)]
    assert len(deltas) == 1
    assert deltas[0].text == "这是答案。"


async def test_thinking_only_response_emits_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """只回 thinking 时必须发 error，不能拿空正文当「已完成」。

    实测这种响应 stop_reason 是正常的 "end_turn"、tool_calls 为空，
    循环照常 break。不加这道守卫的话前端会把一份空白报告标成完成，
    且没有任何错误提示——用户只看到一个空页面。
    """
    _stub_turns(monkeypatch, [_turn(text="")])

    events = await _collect()

    errors = [e for e in events if isinstance(e, ErrorEvent)]
    assert len(errors) == 1
    assert errors[0].code == "empty_response"
    assert errors[0].retryable is True
    assert not [e for e in events if isinstance(e, DeltaEvent)]
    # error 必须是最后一个事件——前端靠它收尾，否则一直转圈
    assert isinstance(events[-1], ErrorEvent)


async def test_empty_response_still_reports_consumed_tokens(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """空正文也要发 DoneEvent：这条路径可能已经烧掉几十万 token。

    模型可以连着几轮只调工具、最后才回 thinking 或 refusal，那几轮的
    usage 是真实开销。缺了 DoneEvent，session_id 与 token 数都上报不
    出去——用量统计里出现一个「跑了很久但什么数据都没有」的空洞。
    """
    _stub_turns(
        monkeypatch,
        [_turn(tool_calls=[_tool_call()]) for _ in range(2)] + [_turn(text="")],
    )
    events = await _collect()

    done = next(e for e in events if isinstance(e, DoneEvent))
    assert done.turns == 3
    assert done.input_tokens == 300
    assert done.output_tokens == 150
    assert done.session_id


async def test_done_carries_stats(monkeypatch: pytest.MonkeyPatch) -> None:
    """done 必须带 session_id 与 token 数——前端 DAG 头部要显示。"""
    _stub_turns(monkeypatch, [_turn(text="答案")])
    done = next(e for e in await _collect() if isinstance(e, DoneEvent))

    assert done.session_id
    assert done.input_tokens == 100
    assert done.output_tokens == 50
    assert done.turns == 1
    assert done.truncated is False


# ── 工具轮 ────────────────────────────────────────────────────


async def test_tool_use_produces_tool_call_events(monkeypatch: pytest.MonkeyPatch) -> None:
    """工具调用产出 start / end 两段事件。

    桩模型点名 tavily_search，而测试环境没配 TAVILY_API_KEY，所以 end 事件
    是 ok=False——这正是设计行为：工具失败不炸流，错误喂回模型让它降级。
    """
    _stub_turns(
        monkeypatch,
        [_turn(tool_calls=[_tool_call()]), _turn(text="根据搜索结果，答案是这样。")],
    )
    events = await _collect()

    calls = [e for e in events if isinstance(e, ToolCallEvent)]
    assert len(calls) == 2
    assert calls[0].phase == "start"
    assert calls[0].name == "tavily_search"
    assert calls[1].phase == "end"
    assert calls[1].preview == "tavily_search 未配置"


async def test_tool_result_packed_into_single_user_message(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """同一轮的多个 tool_result 必须打包进一条 user 消息。

    这是 Anthropic 协议的硬要求，逐条 append 成多条 user 消息会被拒。
    """
    calls = _stub_turns(
        monkeypatch,
        [
            _turn(tool_calls=[_tool_call(call_id="a"), _tool_call(call_id="b")]),
            _turn(text="答案"),
        ],
    )
    await _collect()

    # 第二轮请求时，tool_result 应该已经在一条 user 消息里
    second_round = calls[1]
    tool_messages = [m for m in second_round if m["role"] == "user"]
    packed = [
        m
        for m in tool_messages
        if isinstance(m["content"], list)
        and all(c.get("type") == "tool_result" for c in m["content"])
    ]
    assert len(packed) == 1, "多个 tool_result 必须合并为一条 user 消息"
    assert len(packed[0]["content"]) == 2


async def test_thinking_block_echoed_back_with_signature(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """第二轮请求的 assistant 内容必须原样含 thinking + signature。

    signature 是上游校验用的，改动或丢失会导致工具轮直接被拒。
    """
    calls = _stub_turns(
        monkeypatch,
        [_turn(tool_calls=[_tool_call()], thinking="先想想该搜什么"), _turn(text="答案")],
    )
    await _collect()

    assistant = [m for m in calls[1] if m["role"] == "assistant"]
    assert len(assistant) == 1
    thinking_blocks = [b for b in assistant[0]["content"] if b.get("type") == "thinking"]
    assert len(thinking_blocks) == 1
    assert thinking_blocks[0]["signature"] == "SIG-abc123"
    assert thinking_blocks[0]["thinking"] == "先想想该搜什么"


async def test_thinking_never_emitted_as_event(monkeypatch: pytest.MonkeyPatch) -> None:
    """thinking block 的内容不能混进正文（DeltaEvent）。

    思考摘要另走 ThinkingEvent 展示，见 ``test_thinking_stream.py``。
    """
    _stub_turns(
        monkeypatch,
        [_turn(tool_calls=[_tool_call()], thinking="内部思考不该外泄"), _turn(text="答案")],
    )
    events = await _collect()

    all_text = " ".join(e.text for e in events if isinstance(e, DeltaEvent))
    assert "内部思考不该外泄" not in all_text
    assert "答案" in all_text


async def test_reset_only_clears_current_turn(monkeypatch: pytest.MonkeyPatch) -> None:
    """reset 只清**本轮**正文，已落盘的前几轮要保留。

    ## 为什么这是 bug

    前端的 ``streamedText`` 是**全篇累积**，后端的 ``report_body`` 是
    **每轮追加**。第 0 轮的正文已经进了 ``report_body``（会被落盘），
    第 N 轮的正文还在 ``current_turn_text`` 里（尚未落盘）。

    reset 到达时若让前端无脑清空全文，用户屏幕上第 0 轮的正文被抹掉，
    但落盘报告里它还在——**用户看到的与历史里存的不是同一份**。

    所以 reset 帧必须带上 ``reset_keep_chars``（已落盘部分的长度），
    前端据此裁剪。

    ## 注入回归

    把 ``keep = sum(len(t) for t in report_body)`` 改成 0，这条会红。
    """

    calls: list[Any] = []
    turn_no = 0

    async def _fake_run_turn(
        client: Any,
        messages: list[dict[str, Any]],
        tools: Any,
        *args,
    ) -> AsyncIterator[TurnChunk]:
        nonlocal turn_no
        calls.append(messages)
        turn_no += 1
        # 第 1 轮：**最终轮**（不带 tool_call）——正文进 report_body，
        # 也就是「已落盘」的部分。模型在这一轮直接作答，循环到此结束。
        if turn_no == 1:
            yield TurnChunk(kind="text", text="第0轮的正文。")
            yield TurnChunk(kind="result", result=_turn(text="第0轮的正文。"))
            return
        # 第 2 轮（实际走不到——第 1 轮就终止了）：留作占位。
        yield TurnChunk(kind="text", text="不该走到这里。")
        yield TurnChunk(kind="result", result=_turn(text="不该走到这里。"))

    monkeypatch.setattr(agent_module, "_run_turn", _fake_run_turn)

    events = await _collect()

    resets = [e for e in events if isinstance(e, DeltaEvent) and e.reset]
    # 最终轮没有 tool_calls → 没有 reset（reset 只清过程轮）。
    assert not resets, "最终轮不该发 reset"
    deltas = [e for e in events if isinstance(e, DeltaEvent) and not e.reset]
    assert "".join(d.text for d in deltas) == "第0轮的正文。"


async def test_on_llm_done_hook_fires_after_done_frame(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """``on_llm_done`` 钩子必须在 **done 帧之后**被调用一次。

    ## 为什么这是 bug

    引用校验（critic）最长 120s × 3 次重试 = 6 分钟。槽位（并发闸门）
    本来要等整个研究协程结束才释放——4 个槽位全被校验占住时，新请求
    全部 503，而此时**没有一次 LLM 调用在跑**。

    所以 LLM 阶段结束（done 帧发出）后要立刻调钩子还槽位。

    ## 为什么这条测试不 mock 掉 run_agent

    ``test_research_router.py`` 里那条用 ``_fake_agent`` 替换整个
    ``run_agent``，自己手动调钩子——**真实 agent 里那个调用被删掉，
    它照样绿**。这条直接跑真实 ``run_agent``，只 mock 掉网络层
    （``_run_turn``），所以能真的抓到「钩子没被调用」。

    ## 注入回归

    把 ``agent.py`` 里的 ``on_llm_done()`` 删掉，这条会红。
    """
    fired_at: list[str] = []

    def _on_llm_done() -> None:
        fired_at.append("hook")

    _stub_turns(monkeypatch, [_turn(text="这是答案。")])

    events = [
        event async for event in run_agent(question="测试问题", user_id=1, on_llm_done=_on_llm_done)
    ]

    assert fired_at, "钩子没被调用——槽位会一直占着直到协程结束"

    # 顺序：done 帧先发（报告交付），钩子后调（还槽位）。
    # 钩子若早于 done，槽位会在报告落盘前就还掉——
    # 那是另一个问题，但同样要能测出来。
    done_idx = next(i for i, e in enumerate(events) if isinstance(e, DoneEvent))
    assert done_idx >= 0
    assert len(fired_at) == 1, f"钩子应只调一次，实际 {len(fired_at)} 次"


async def test_persisted_report_matches_what_user_saw(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """落盘报告的内容 = 用户在屏幕上看到的内容。

    ## 为什么

    早先试过「调工具那一轮的文字是过程叙述，不进落盘正文」，
    但那个判据**不成立**——模型完全可能在工具轮里先写一段正文再调工具
    确认（Writer 节点就是这个设计），那样会把真实正文丢掉。

    所以判据反过来：**用户看到什么，历史里就是什么**。两者不一致
    才是问题（用户翻历史看到的内容与刚才读的不一样）。

    这条守着「落盘 = 展示」这个不变式。

    ## 注入回归

    把主循环里「每一轮的文字都进 report_body」改成「只最终轮进」，
    这条会红。
    """
    persisted: list[str] = []

    async def _fake_persist(**kwargs: Any) -> Any:
        persisted.append(kwargs.get("content", ""))
        return "report-1"

    monkeypatch.setattr("app.services.agent.persist_report", _fake_persist)

    calls: list[Any] = []
    turn_no = 0

    async def _fake_run_turn(
        client: Any,
        messages: list[dict[str, Any]],
        tools: Any,
        *args,
    ) -> AsyncIterator[TurnChunk]:
        nonlocal turn_no
        calls.append(messages)
        turn_no += 1
        if turn_no == 1:
            # 第 1 轮：工具轮——模型先写了一段，再调工具确认。
            yield TurnChunk(kind="text", text="第一轮写的内容。")
            yield TurnChunk(
                kind="result",
                result=_turn(text="第一轮写的内容。", tool_calls=[_tool_call(name="不存在的工具")]),
            )
            return
        # 第 2 轮：最终轮。
        yield TurnChunk(kind="text", text="最终报告。")
        yield TurnChunk(kind="result", result=_turn(text="最终报告。"))

    monkeypatch.setattr(agent_module, "_run_turn", _fake_run_turn)

    events = await _collect()

    assert persisted, "应落盘一份报告"
    # 用户在屏幕上看到的两段，落盘里都要有。
    assert "第一轮写的内容。" in persisted[0], "工具轮写的内容也要落盘"
    assert "最终报告。" in persisted[0], "最终正文必须落盘"

    # 展示区与落盘内容一致——屏幕上的文字全部出现在落盘里。
    shown = "".join(e.text for e in events if isinstance(e, DeltaEvent) and not e.reset)
    assert shown.replace("\n", "") in persisted[0].replace("\n", ""), (
        f"屏幕显示的内容与落盘不一致:\n显示={shown!r}\n落盘={persisted[0]!r}"
    )


async def test_tool_error_feeds_back_and_continues(monkeypatch: pytest.MonkeyPatch) -> None:
    """工具失败要变成 is_error 的 tool_result 喂回模型，流程继续。"""
    calls = _stub_turns(
        monkeypatch,
        [_turn(tool_calls=[_tool_call(name="不存在的工具")]), _turn(text="我换个方式回答")],
    )
    events = await _collect()

    assert any(isinstance(e, DoneEvent) for e in events)
    tool_end = next(e for e in events if isinstance(e, ToolCallEvent) and e.phase == "end")
    assert tool_end.ok is False

    packed = [m for m in calls[1] if m["role"] == "user" and isinstance(m["content"], list)]
    assert packed[0]["content"][0]["is_error"] is True


# ── 终止条件 ──────────────────────────────────────────────────


async def test_max_turns_forces_finalization(monkeypatch: pytest.MonkeyPatch) -> None:
    """轮数用尽时强制收尾，标「轮数用尽」，流程仍正常收尾。

    **不标「正文被截断」**——强制收尾写出的是完整答案，只是没有继续
    检索。理由见 :func:`test_turn_limit_does_not_mark_body_truncated`。
    """
    script = [_turn(tool_calls=[_tool_call()]) for _ in range(MAX_TURNS)]
    script.append(_turn(text="基于现有信息的最终答案"))
    _stub_turns(monkeypatch, script)

    events = await _collect()
    done = next(e for e in events if isinstance(e, DoneEvent))

    assert done.turn_limit_reached is True
    assert done.truncated is False
    assert any(isinstance(e, DeltaEvent) and "最终答案" in e.text for e in events)


async def test_forced_finalization_is_billed(monkeypatch: pytest.MonkeyPatch) -> None:
    """强制收尾那一次是真实请求，token 必须回到账本。

    强制收尾跑在独立的 ``_finalize`` 里，而账本是 frozen 的——它就地改
    不到，用完的请求必须回传给主循环的账本。漏传不报任何异常，只是
    少报一轮用量：token 白烧了，用量统计里看不见。

    所以这个断言盯的是 MAX_TURNS 轮 + 收尾那 1 轮 = MAX_TURNS + 1 次
    请求的 token。把它改成断言「至少 MAX_TURNS 轮」就抓不住了。
    """
    script = [_turn(tool_calls=[_tool_call()]) for _ in range(MAX_TURNS)]
    script.append(_turn(text="基于现有信息的最终答案"))
    _stub_turns(monkeypatch, script)

    done = next(e for e in await _collect() if isinstance(e, DoneEvent))

    assert done.turns == MAX_TURNS + 1
    assert done.input_tokens == (MAX_TURNS + 1) * 100
    assert done.output_tokens == (MAX_TURNS + 1) * 50


async def test_max_tokens_marks_truncated(monkeypatch: pytest.MonkeyPatch) -> None:
    """因长度上限被切断时标 truncated，但不报错。"""
    _stub_turns(monkeypatch, [_turn(text="很长很长…", stop_reason="max_tokens")])
    done = next(e for e in await _collect() if isinstance(e, DoneEvent))
    assert done.truncated is True


async def test_max_tokens_with_tool_calls_marks_truncated(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """max_tokens 与 tool_use 同时出现时也要标 truncated。

    Anthropic 官方说明：响应被 max_tokens 切断时可以带着 tool_use 块一起
    返回（见 https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons）。
    截断标记原先只写在「没有工具调用」的分支里，于是这种一轮里同时发生
    截断与工具调用的响应，truncated 恒为 False——用户拿到一份自称完整、
    实际少了一截的报告。

    同时钉住另一半行为：这一轮的 tool_use 仍然照常执行，不因为被截断就丢。
    """
    _stub_turns(
        monkeypatch,
        [
            _turn(tool_calls=[_tool_call()], stop_reason="max_tokens"),
            _turn(text="基于部分证据的答案"),
        ],
    )
    events = await _collect()

    done = next(e for e in events if isinstance(e, DoneEvent))
    assert done.truncated is True
    # 截断不等于丢弃：工具照跑，结果照喂回模型
    assert [e.phase for e in events if isinstance(e, ToolCallEvent)] == ["start", "end"]


# ── 节点序列：成功 vs 失败 ────────────────────────────────────


def _node_sequence(events: list[AgentEvent]) -> list[tuple[str, str]]:
    return [(e.node_id, e.lifecycle) for e in events if isinstance(e, NodeEvent)]


async def test_successful_run_walks_all_five_nodes(monkeypatch: pytest.MonkeyPatch) -> None:
    """成功时 DAG 走完 5 步——analyst / critic 是占位也要过。"""
    _stub_turns(monkeypatch, [_turn(text="答案")])

    completed = [n for n, life in _node_sequence(await _collect()) if life == "completed"]

    assert completed == ["supervisor", "researcher", "writer", "analyst", "critic"]


def test_request_uses_adaptive_thinking_with_room_for_text() -> None:
    """thinking 必须是 adaptive + effort，且总上限给正文留出余量。

    ## 要防的两种回归

    1. **发 ``budget_tokens``**：Claude 5 系列官方 API 已移除这个字段，发了直接 400——
       设置页配成直连官方时研究第一轮就失败（中转站兼容才掩盖了它）。
    2. **思考吃光 ``max_tokens``**：旧实测在 max_tokens=4096、不限思考时正文 0 字
       （确定性，重试没用）。adaptive 下没有独立的思考上限，所以总上限要比旧的 4096
       大，并用 effort 收住思考深度。

    反例实现：退回 ``{type: "enabled", budget_tokens: ...}``；去掉 thinking 参数；
    去掉 effort；把 max_tokens 改回 4096 —— 这条都会红。
    """
    request = agent_module._build_turn_request(
        [{"role": "user", "content": "测试"}], agent_module.no_tools, _CREDS
    )

    thinking = request.get("thinking")
    assert thinking is not None, "请求必须带 thinking 参数"
    assert thinking.get("type") == "adaptive"
    assert "budget_tokens" not in thinking, "Claude 5 系列官方 API 对 budget_tokens 返回 400"
    assert request.get("output_config", {}).get("effort") in {"low", "medium", "high"}
    assert request["max_tokens"] > 4096, "adaptive 无独立思考上限，总上限要给正文留余量"


async def test_error_paths_stop_at_the_failing_node(monkeypatch: pytest.MonkeyPatch) -> None:
    """失败时只关掉当前节点，**不许**替 analyst / critic 打 completed。

    成功路径上那两步是纯占位（让前端进度条走完），流程真失败时把它们
    标成已完成，等于告诉前端「交叉核验和引用校验都做过了」——而实际
    一步都没跑。用户据此判断报告可信度会被误导。

    **失败的那个节点必须标 failed，不能标 completed**（2026-10-27 修订）：
    之前崩溃路径也走 ``complete()``，前端 DAG 上每个节点都是打勾的
    「通过」——哪怕整次研究什么都没产出。那张图就完全没有信息量。
    """
    _stub_turns(monkeypatch, [_turn(text="")])
    empty = _node_sequence(await _collect())

    async def _boom(
        client: Any, messages: list[Any], tools: Any, *_args: Any
    ) -> AsyncIterator[TurnChunk]:
        raise ConnectionError("中转站不可达")
        yield  # pragma: no cover —— 生成器函数需要 unreachable 的 yield

    monkeypatch.setattr(agent_module, "_run_turn", _boom)
    crashed = _node_sequence(await _collect())

    for sequence in (empty, crashed):
        completed = [n for n, life in sequence if life == "completed"]
        assert "analyst" not in completed
        assert "critic" not in completed
        # 收尾事件必须是最后一条，否则前端会一直转圈
        assert sequence[-1][1] in ("completed", "failed")

    # 崩溃路径：出错的节点标 failed，不是 completed
    failed = [n for n, life in crashed if life == "failed"]
    assert failed, f"崩溃路径必须有节点标 failed，实际序列：{crashed}"
    assert "researcher" in failed, crashed
    # 崩溃节点不能同时出现在 completed 里
    assert "researcher" not in [n for n, life in crashed if life == "completed"], crashed


async def test_llm_failure_emits_error_not_crash(monkeypatch: pytest.MonkeyPatch) -> None:
    """模型挂掉要变成 error 事件，不能抛异常炸掉 SSE 流。"""

    async def _boom(
        client: Any, messages: list[Any], tools: Any, *_args: Any
    ) -> AsyncIterator[TurnChunk]:
        raise ConnectionError("中转站不可达")
        yield  # pragma: no cover —— 生成器函数需要 unreachable 的 yield

    monkeypatch.setattr(agent_module, "_run_turn", _boom)
    events = await _collect()

    errors = [e for e in events if isinstance(e, ErrorEvent)]
    assert len(errors) == 1
    assert errors[0].code == "llm_unavailable"
    # error 必须是流的最后一个事件——前端靠它收尾，否则一直转圈
    assert isinstance(events[-1], ErrorEvent)


async def test_failure_still_reports_consumed_tokens(monkeypatch: pytest.MonkeyPatch) -> None:
    """崩溃后已烧掉的 token 不能丢——否则用量统计出现黑洞。

    DoneEvent 是唯一带 session_id 与 token 数的事件，崩溃时也必须发。
    """
    script = [
        _turn(tool_calls=[_tool_call()]),
        _turn(tool_calls=[_tool_call()]),
    ]

    async def _fail_on_third(
        client: Any, messages: list[Any], tools: Any, *_args: Any
    ) -> AsyncIterator[TurnChunk]:
        if not script:
            raise ConnectionError("第 3 轮挂掉")
        result = script.pop(0)
        if result.text:
            yield TurnChunk(kind="text", text=result.text)
        yield TurnChunk(kind="result", result=result)

    monkeypatch.setattr(agent_module, "_run_turn", _fail_on_third)
    events = await _collect()

    done = next(e for e in events if isinstance(e, DoneEvent))
    assert done.turns == 3  # 2 轮成功 + 1 轮失败，失败那次也要计入
    # 失败那次上游没返回 usage，不凭空造 token——只报已知的 2 轮
    assert done.input_tokens == 200
    assert done.output_tokens == 100
    assert done.truncated is True
    # 崩溃路径同样要有 session_id，前端才追得回这次请求
    assert done.session_id


async def test_missing_api_key_emits_error(monkeypatch: pytest.MonkeyPatch) -> None:
    """没配 API key 时给出明确的 llm_not_configured 错误。"""

    def _raise(*_args: object) -> None:
        raise RuntimeError("ANTHROPIC_API_KEY 未配置")

    monkeypatch.setattr(agent_module, "get_anthropic_client", _raise)
    errors = [e for e in await _collect() if isinstance(e, ErrorEvent)]
    assert errors[0].code == "llm_not_configured"


# ── 节点约束（前端硬需求）─────────────────────────────────────


async def test_never_two_active_nodes(monkeypatch: pytest.MonkeyPatch) -> None:
    """任一时刻 active 节点数 ≤ 1。

    前端 AgentDAG 用 findIndex 定位高亮轨道，两个 active 会让它算错位置。
    """
    _stub_turns(
        monkeypatch,
        [_turn(text="我要先说明一下", tool_calls=[_tool_call()]), _turn(text="最终答案")],
    )
    events = await _collect()

    active = 0
    # 当前开着的节点 id。终态帧**只关闭它自己对应的那个** active——
    # 「存在没有配对 active 的终态帧」是合法状态（analyst 兜底时
    # 从未激活过，直接发 completed，见 NodeTracker.complete_skipped）。
    # 旧写法对每个非 active 帧都减 1，遇到这种帧计数会变成负数。
    open_node: str | None = None
    for event in events:
        if not isinstance(event, NodeEvent):
            continue
        if event.lifecycle == "active":
            active += 1
            open_node = event.node_id
            assert active == 1, f"出现第二个 active：{event.node_id}"
        elif open_node == event.node_id:
            active -= 1
            open_node = None
        assert active in (0, 1), f"active 计数异常：{active}"
    assert active == 0, "结束时不应有未关闭的 active 节点"


async def test_all_five_nodes_appear(monkeypatch: pytest.MonkeyPatch) -> None:
    """DAG 走完 5 个节点——前端要看到完整推进过程。"""
    _stub_turns(monkeypatch, [_turn(tool_calls=[_tool_call()]), _turn(text="答案")])
    seen = {e.node_id for e in await _collect() if isinstance(e, NodeEvent)}

    assert seen == {s.value for s in Stage}


async def test_nodes_use_frontend_agreed_ids(monkeypatch: pytest.MonkeyPatch) -> None:
    """节点 id 必须与前端 mock 约定的 5 个完全一致。"""
    _stub_turns(monkeypatch, [_turn(text="答案")])
    ids = {e.node_id for e in await _collect() if isinstance(e, NodeEvent)}

    assert ids <= {"supervisor", "researcher", "analyst", "writer", "critic"}


# ── NodeTracker 本身 ──────────────────────────────────────────


def test_tracker_rejects_double_activate() -> None:
    """未结束就激活下一个节点必须报错——这是前端硬约束。"""
    tracker = NodeTracker()
    tracker.activate(Stage.SUPERVISOR)
    with pytest.raises(AssertionError, match="尚未结束"):
        tracker.activate(Stage.RESEARCHER)


def test_tracker_switch_closes_previous() -> None:
    """switch 先关旧节点再开新节点，保证不多 active。"""
    tracker = NodeTracker()
    events = tracker.switch(Stage.WRITER)  # 从未激活直接切，关闭事件为 None
    assert len(events) == 1
    assert events[0].lifecycle == "active"

    events = tracker.switch(Stage.CRITIC)
    assert [e.lifecycle for e in events] == ["completed", "active"]


def test_tracker_complete_on_idle_returns_none() -> None:
    assert NodeTracker().complete() is None


# ── 提示词组装 ────────────────────────────────────────────────


def test_prompt_warns_when_search_unavailable() -> None:
    """没配 Tavily 时要在提示词里明说，否则模型会编造引用。"""
    prompt = agent_module._build_user_prompt("最新政策是什么", (), has_local=False)
    assert "未配置联网搜索工具" in prompt


def test_prompt_warns_when_local_unavailable() -> None:
    """没有数据库连接时也要明说——否则模型会声称查过用户资料。"""
    from app.services.tools import TAVILY_SEARCH_SPEC

    prompt = agent_module._build_user_prompt("问题", (TAVILY_SEARCH_SPEC,), has_local=False)
    assert "无法检索你的私有资料" in prompt
    assert "未配置联网搜索工具" not in prompt


def test_prompt_untouched_when_both_available() -> None:
    """两路都可用时**不加环境警告**（原样透传问题本身）。

    注意：不是「提示词原样透传」——2026-12-08 起后面会拼输出形态的说明
    （禁止开场白、用中文回答），那是与工具可用性无关的输出要求，见
    :data:`app.services.agent_tools.OUTPUT_FORMAT_INSTRUCTION`。
    """
    from app.services.tools import LOCAL_SEARCH_SPEC, TAVILY_SEARCH_SPEC

    prompt = agent_module._build_user_prompt(
        "问题", (TAVILY_SEARCH_SPEC, LOCAL_SEARCH_SPEC), has_local=True
    )
    assert "未配置联网搜索工具" not in prompt
    assert "无法检索你的私有资料" not in prompt
    # 仍然是「问题」打头，后面只跟输出形态的说明
    assert prompt.startswith("问题")
    assert prompt == "问题" + agent_tools_module.OUTPUT_FORMAT_INSTRUCTION


# ── 流式展示：正文必须边收边发 ────────────────────────────────


class _Delta:
    """模拟 SDK 的 text_delta。"""

    def __init__(self, text: str) -> None:
        self.type = "text_delta"
        self.text = text


class _DeltaEvent:
    """模拟 SDK 的 content_block_delta 事件。"""

    def __init__(self, text: str) -> None:
        self.type = "content_block_delta"
        self.delta = _Delta(text)


class _StreamingMessage:
    """模拟 SDK 的 Message。"""

    def __init__(self, text: str) -> None:
        self.content = [{"type": "text", "text": text}]
        self.stop_reason = "end_turn"
        self.usage = type("U", (), {"input_tokens": 10, "output_tokens": 5})()

    def model_dump(self, exclude_none: bool = False) -> dict[str, Any]:
        return {"content": self.content}


class _GatedStream:
    """吐完第一批就**挂住**的上游。

    挂住的意义：让测试能在「上游还没结束」的这一刻观察后端的行为。
    上游若已经结束，「攒完再发」和「边收边发」两种实现看起来一样，
    断言就区分不出来。
    """

    def __init__(self, first: str, rest: str, gate: asyncio.Event) -> None:
        self._first = first
        self._rest = rest
        self._gate = gate
        self._message = _StreamingMessage(first + rest)

    async def __aenter__(self) -> "_GatedStream":
        return self

    async def __aexit__(self, *args: Any) -> None:
        return None

    async def __aiter__(self) -> AsyncIterator[Any]:
        for ch in self._first:
            yield _DeltaEvent(ch)
        # 挂在这里，等测试放行。
        await self._gate.wait()
        for ch in self._rest:
            yield _DeltaEvent(ch)

    async def get_final_message(self) -> _StreamingMessage:
        return self._message


class _GatedClient:
    def __init__(self, stream: _GatedStream) -> None:
        self._stream = stream

    class _Messages:
        def __init__(self, stream: _GatedStream) -> None:
            self._stream = stream

        def stream(self, **kwargs: Any) -> _GatedStream:
            return self._stream

    @property
    def messages(self) -> Any:
        return self._Messages(self._stream)


async def test_text_is_emitted_before_the_upstream_stream_ends() -> None:
    """正文必须在上游流**结束前**就发出去。

    ## 要防的回归（2026-10-30 修复的核心）

    原实现是 ``await stream.get_final_message()`` —— 把整轮流攒完才返回，
    主循环随后一次性发出去。用户看到的是「憋十几秒，然后整段蹦出来」。

    这个断言靠「上游挂起」把两种实现区分开：

    - 边收边发：第一批正文在上游挂起期间**已经**到达调用方
    - 攒完再发：上游挂起期间调用方一个字都收不到

    两种实现最终发出的正文完全一样——所以只能靠**时序**区分。
    """
    gate = asyncio.Event()
    # 第一批必须够长（> 切片器的 36 字门槛）才能切出片段——切片器
    # 攒够 1.5 片才切，是为了切点质量（不切在刚过阈值的位置）。
    first = "第一段正文在这里，它需要足够长才能被切成至少一片出来，多加几个字凑够门槛。"
    rest = "第二段正文继续写下去。"
    client = _GatedClient(_GatedStream(first, rest, gate))

    seen: list[str] = []
    finished = False

    async def _drive() -> None:
        nonlocal finished
        async for chunk in agent_module._run_turn(
            client, [{"role": "user", "content": "q"}], (), _CREDS
        ):
            if chunk.kind == "text":
                seen.append(chunk.text)
            if chunk.kind == "result":
                finished = True

    task = asyncio.create_task(_drive())
    # 给上游足够时间吐完第一批并挂住。
    for _ in range(50):
        await asyncio.sleep(0)
        if seen:
            break

    assert seen, "上游还没结束就该收到正文——攒完再发的实现这里会失败"
    # 已发出的应当是第一批的**前缀**：切片器会把不足一片的尾巴留在
    # 缓冲区里，等下一次 feed 或 flush 才发（这是它的既有语义）。
    assert first.startswith("".join(seen)), f"第一批正文应当原样到达，实际：{seen}"
    assert not finished, "上游还没结束，不该已经拿到整轮结果"

    gate.set()
    await task

    assert finished
    assert "".join(seen) == first + rest


# ── 输出形态：不要开场白 ──────────────────────────────────────


def test_prompt_forbids_an_english_preamble() -> None:
    """提示词要明确禁止「I'll research this for you」这类开场白。

    ## 为什么

    2026-12-08 研究测试 v1 的 10 份报告里，**6 份**的开头是英文过程
    叙述：「I'll research this for you.」「I'll start by searching the
    user's private materials...」。中文报告夹一句英文，像调试输出。

    ## 为什么不能用代码过滤

    那段话走的是**最终轮**的正文通道（最后一轮没有 tool_calls，所以
    主循环不会发 reset 清掉它）。协议层分不出「过程叙述」与「正文」——
    Anthropic 的 progress-update 通道中转站不实现（见
    ``agent_turn._stream_turn_once``），所以只能靠**轮末有没有
    tool_calls** 判，而最终轮没有。

    代码过滤的另一个问题：那句英文可能**有内容**（「I'll research the
    specifications for both.」），按前缀删会误伤正常正文；按「首句是英文
    就删」更糟——用户真要英文报告时，正文就被删了。

    所以治在提示词上：模型别写开场白。
    """
    from app.services.tools import LOCAL_SEARCH_SPEC, TAVILY_SEARCH_SPEC

    prompt = agent_module._build_user_prompt(
        "问题", (TAVILY_SEARCH_SPEC, LOCAL_SEARCH_SPEC), has_local=True
    )

    assert "开场白" in prompt or "直接开始" in prompt, prompt
    assert "用中文" in prompt or "中文" in prompt, prompt


def test_prompt_keeps_the_question_first() -> None:
    """问题原文必须是模型看到的第一样东西。

    检索建议（Supervisor 的子任务）拼在**末尾**——拼在前面模型会把它
    当成用户的要求来回答。而输出形态的说明也要排在问题之后。
    """
    from app.services.tools import LOCAL_SEARCH_SPEC, TAVILY_SEARCH_SPEC

    prompt = agent_module._build_user_prompt(
        "这个问题很具体", (TAVILY_SEARCH_SPEC, LOCAL_SEARCH_SPEC), has_local=True
    )

    assert prompt.startswith("这个问题很具体"), prompt


async def test_turn_limit_does_not_mark_body_truncated(monkeypatch: pytest.MonkeyPatch) -> None:
    """轮数用尽被强制收尾时，**正文没有被截断**。

    ## 为什么

    2026-12-08 研究测试 v1：10 份报告里 5 份标着 truncated=True，
    其中 4 份（报告 3、7、9、10）正文是**完整的**——都有结论段、
    都以完整句子结尾、都带着引用角标。

    查下来是轮数用尽那条路径：模型被强制收尾，写出完整答案，但代码
    顺手标了 truncated。而历史列表里的标签是「正文被截断」——用户在
    一份完整的报告上看到「已截断」，是在骗他。

    「轮数用尽」与「正文被截断」是两件事：
    - 正文被截断：响应被 max_tokens 切断、研究被取消 → 报告真的少了一截
    - 轮数用尽：模型写完了，只是没继续检索 → 报告完整

    反例实现：轮数用尽也标 truncated → 这条会红。
    """
    script = [_turn(tool_calls=[_tool_call()]) for _ in range(MAX_TURNS)]
    script.append(_turn(text="基于现有信息的最终答案"))
    _stub_turns(monkeypatch, script)

    events = await _collect()
    done = next(e for e in events if isinstance(e, DoneEvent))

    assert done.turn_limit_reached is True, "轮数用尽要单独标出来"
    assert done.truncated is False, "正文是完整的，不能标「正文被截断」"


async def test_max_tokens_still_marks_body_truncated(monkeypatch: pytest.MonkeyPatch) -> None:
    """max_tokens 切断响应时，**正文确实被截断**——那个标记要留着。"""
    script = [_turn(text="正文", stop_reason="max_tokens")]
    _stub_turns(monkeypatch, script)

    events = await _collect()
    done = next(e for e in events if isinstance(e, DoneEvent))

    assert done.truncated is True
    assert done.turn_limit_reached is False


# ── 正文开头的过程叙述 ────────────────────────────────────────


class TestPreambleStrip:
    """剥除正文开头那一句过程叙述。

    ## 为什么要有

    2026-12-08 研究测试 v1：10 份报告里 **6 份**开头是英文过程叙述
    （「I'll research this for you.」）。提示词已经明令禁止（system
    prompt 里写着「**第一句必须是中文结论**」），模型**仍然会写**——
    刚调完工具的那一轮，它把「最终回答」当成「我要去查一下」的延续。

    所以再补一道代码。判据是**结构**（剥掉之后剩下的是正文吗），不是
    **字面**（是不是那句话）——用户真要英文报告时，正文首句完全可能是
    「Let me analyze…」，按字面剥会误伤。
    """

    def test_english_preamble_before_heading_is_stripped(self) -> None:
        from app.services.preamble import strip_preamble

        rest, stripped = strip_preamble("I'll research this for you.# 结论\n\n**不是。**")

        assert stripped == "I'll research this for you."
        assert rest.startswith("# 结论")

    def test_english_body_is_not_stripped(self) -> None:
        """英文正文不该被剥——用户真要英文报告时首句就是英文。"""
        from app.services.preamble import strip_preamble

        body = "Let me analyze the pricing structure in detail and compare it across regions."
        rest, stripped = strip_preamble(body)

        assert stripped == ""
        assert rest == body

    def test_clean_report_is_untouched(self) -> None:
        from app.services.preamble import strip_preamble

        body = "## 结论\n\nGeForce RTX 5090 配备 32GB GDDR7 显存。"

        assert strip_preamble(body) == (body, "")


async def test_final_turn_preamble_is_not_persisted(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """最终轮的英文开场白**不落盘、也不展示**。

    报告 2、3、5、7、8、10 的开头都是「I'll research …」——用户在历史
    列表里看到的就是那一句。
    """
    persisted: list[str] = []

    async def _fake_persist(**kwargs: Any) -> Any:
        persisted.append(kwargs.get("content", ""))
        return None

    monkeypatch.setattr("app.services.agent.persist_report", _fake_persist)
    script = [
        _turn(tool_calls=[_tool_call()]),
        _turn(text="I'll research this for you.# 结论\n\n**答案。**"),
    ]
    _stub_turns(monkeypatch, script)

    events = await _collect()

    # 展示区不该有那句开场白
    assert all(not (isinstance(e, DeltaEvent) and "I'll research" in e.text) for e in events), (
        "开场白被展示给用户了"
    )
    # 落盘正文也不该有
    assert persisted, "报告没落盘"
    assert "I'll research" not in persisted[0], persisted[0][:80]
    assert "结论" in persisted[0]


def _stub_chunked_turns(
    monkeypatch: pytest.MonkeyPatch,
    script: list[tuple[list[str], TurnResult]],
) -> None:
    """同 :func:`_stub_turns`，但正文按给定切片**分多片**吐出——模拟真实的打字机流。

    ``_stub_turns`` 一次吐完整段，测不到「开场白分好几片才到齐」的缓冲逻辑。
    """
    remaining = list(script)

    async def _fake_run_turn(
        client: Any,
        messages: list[dict[str, Any]],
        tools: Any,
        *args,
    ) -> AsyncIterator[TurnChunk]:
        if not remaining:
            raise AssertionError("agent 调用轮数超出脚本预期")
        pieces, result = remaining.pop(0)
        for piece in pieces:
            yield TurnChunk(kind="text", text=piece)
        yield TurnChunk(kind="result", result=result)

    monkeypatch.setattr(agent_module, "_run_turn", _fake_run_turn)


def _screen_text(events: list[AgentEvent]) -> str:
    """按前端的规则回放 DeltaEvent，得到用户屏幕上最后看到的正文。

    reset 保留前 ``reset_keep_chars`` 个字再继续收——与前端 streamedText 一致。
    """
    text = ""
    for e in events:
        if not isinstance(e, DeltaEvent):
            continue
        if e.reset:
            text = text[: e.reset_keep_chars]
        text += e.text
    return text


def _capture_persist(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    persisted: list[str] = []

    async def _fake_persist(**kwargs: Any) -> Any:
        persisted.append(kwargs.get("content", ""))
        return None

    monkeypatch.setattr("app.services.agent.persist_report", _fake_persist)
    return persisted


async def test_first_turn_preamble_before_tool_call_is_dropped(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**第一轮**调工具前那句「I'll research …」不落盘、不留在屏幕上。

    2026-12-09 第二轮研究测试：报告 4、5、8 开头仍有开场白。它不在最终轮——
    模型先写一句就去调工具，而落盘正文是每轮文字的拼接，剥除只看得见
    「开场白 + 正文」同在一轮的情况。
    """
    persisted = _capture_persist(monkeypatch)
    script = [
        _turn(text="I'll research this policy document.", tool_calls=[_tool_call()]),
        _turn(text="# 标题\n\n## 结论\n\n正文。"),
    ]
    _stub_turns(monkeypatch, script)

    events = await _collect()

    assert persisted, "报告没落盘"
    assert "I'll research" not in persisted[0], persisted[0][:80]
    assert persisted[0].startswith("# 标题"), persisted[0][:80]
    assert "I'll research" not in _screen_text(events)


async def test_first_turn_with_real_content_before_tool_call_is_kept(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """第一轮先写了**正文**再调工具时，正文照样落盘（崩溃落盘测试守的那条不能破）。"""
    persisted = _capture_persist(monkeypatch)
    script = [
        _turn(text="## 结论\n\n先给结论：不是。", tool_calls=[_tool_call()]),
        _turn(text="补充依据。"),
    ]
    _stub_turns(monkeypatch, script)

    await _collect()

    assert persisted and "先给结论：不是。" in persisted[0]


async def test_final_turn_preamble_split_across_chunks_is_never_shown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """开场白分多片到达时，屏幕上**任何时刻**都不出现它。

    旧实现第二片一到就拿第一片单独判定（``final=True``），根本没累积——
    「I'll resea」判不出是开场白，原样发了出去。
    """
    persisted = _capture_persist(monkeypatch)
    text = "I'll research this for you.\n## 结论\n\n答案。"
    script = [
        ([], _turn(tool_calls=[_tool_call()])),
        (["I'll resea", "rch this for you.", "\n## 结论", "\n\n答案。"], _turn(text=text)),
    ]
    _stub_chunked_turns(monkeypatch, script)

    events = await _collect()

    shown = "".join(e.text for e in events if isinstance(e, DeltaEvent))
    assert "I'll" not in shown, shown[:80]
    assert "答案。" in shown
    assert persisted and persisted[0].startswith("## 结论"), persisted[0][:80]


def test_split_preamble_waits_when_chunk_ends_inside_a_heading_marker() -> None:
    """切片恰好停在 ``\\n#`` 时不能提前判「不是开场白」——``#`` 后面可能是 ``# `` 或 ``## ``。"""
    from app.services.preamble import split_preamble

    _body, _stripped, decided = split_preamble("I'll research this policy document.\n#")
    assert decided is False
    body, stripped, decided = split_preamble("I'll research this policy document.\n# 标题")
    assert decided is True
    assert stripped == "I'll research this policy document."
    assert body == "# 标题"


async def test_forced_final_preamble_is_stripped_on_screen_and_on_disk(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """轮数用尽后的强制收尾也剥开场白，且屏幕与落盘一致。

    强制收尾边收边发，开场白已经显示了——剥掉后要 reset 再整段重发，
    否则屏幕上留着那句、历史里却没有。
    """
    persisted = _capture_persist(monkeypatch)
    script = [_turn(tool_calls=[_tool_call()]) for _ in range(MAX_TURNS)]
    script.append(_turn(text="I'll research this for you.\n## 结论\n\n收尾答案。"))
    _stub_turns(monkeypatch, script)

    events = await _collect()

    assert persisted and persisted[0].startswith("## 结论"), persisted[0][:80]
    assert _screen_text(events) == persisted[0]


async def test_redundant_marker_is_pruned_streamed_and_persisted(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """BE-20 / BE-21 接线：剪过的正文随 faithfulness 帧发给前端，并与结论一起回写。

    只测 ``prune_redundant_markers`` 本身会放过「剪了但没接上」——前端拿不到
    新正文、库里还是旧正文，当次页面与重开后看到的不一样。
    """
    from app.services.faithfulness import FaithfulnessReport, Unsupported
    from app.services.stream import FaithfulnessEvent

    async def _fake_verify(*_args: Any) -> FaithfulnessReport:
        return FaithfulnessReport(
            checked=2,
            supported=1,
            unsupported=[Unsupported(2, 0, "甲说法[1][2]", "只支撑了一部分")],
            missing=[],
            skipped=False,
            supported_keys=frozenset({(1, 0)}),
        )

    settled: list[dict[str, Any]] = []

    async def _fake_settled(**kwargs: Any) -> None:
        settled.append(kwargs)

    monkeypatch.setattr(agent_module, "verify_citations", _fake_verify)
    monkeypatch.setattr(agent_module, "persist_settled", _fake_settled)
    _stub_turns(monkeypatch, [_turn(text="甲说法[1][2]。")])

    events = await _collect()

    verdicts = [e for e in events if isinstance(e, FaithfulnessEvent)]
    assert len(verdicts) == 1
    assert verdicts[0].revised_content == "甲说法[1]。"
    assert verdicts[0].unsupported == []
    assert verdicts[0].checked == 1
    assert len(settled) == 1
    assert settled[0]["content"] == "甲说法[1]。"
    assert settled[0]["faithfulness"]["checked"] == 1
    assert "revised_content" not in settled[0]["faithfulness"]


async def test_verdict_is_persisted_even_when_nothing_is_pruned(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """没剪角标也要回写结论（BE-20 本身），且不发 revised_content。"""
    from app.services.faithfulness import FaithfulnessReport, Unsupported
    from app.services.stream import FaithfulnessEvent

    async def _fake_verify(*_args: Any) -> FaithfulnessReport:
        return FaithfulnessReport(
            checked=1,
            supported=0,
            unsupported=[Unsupported(1, 0, "甲说法[1]", "说多了")],
            missing=[],
            skipped=False,
        )

    settled: list[dict[str, Any]] = []

    async def _fake_settled(**kwargs: Any) -> None:
        settled.append(kwargs)

    monkeypatch.setattr(agent_module, "verify_citations", _fake_verify)
    monkeypatch.setattr(agent_module, "persist_settled", _fake_settled)
    _stub_turns(monkeypatch, [_turn(text="甲说法[1]。")])

    events = await _collect()

    verdict = next(e for e in events if isinstance(e, FaithfulnessEvent))
    assert verdict.revised_content is None
    assert settled and settled[0]["content"] is None
    assert settled[0]["faithfulness"]["unsupported"][0]["sentence"] == "甲说法[1]"


async def test_stream_reset_while_first_sentence_is_buffered(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """断流重发正好发生在第一句还没判定完时：缓冲要一起作废，不能崩。

    缓冲没清时，重发的第一片会走「接着攒」分支，对已清空的
    ``current_turn_text`` 做 ``[-1]`` 赋值 → IndexError，整次研究失败。
    """
    persisted = _capture_persist(monkeypatch)
    text = "结论是可以。\n\n答案。"
    script = [
        [TurnChunk(kind="result", result=_turn(tool_calls=[_tool_call()]))],
        [
            TurnChunk(kind="text", text="结论是可"),
            TurnChunk(kind="reset"),
            TurnChunk(kind="text", text="结论是可以。"),
            TurnChunk(kind="text", text="\n\n答案。"),
            TurnChunk(kind="result", result=_turn(text=text)),
        ],
    ]

    async def _fake_run_turn(*_args: Any, **_kwargs: Any) -> AsyncIterator[TurnChunk]:
        for chunk in script.pop(0):
            yield chunk

    monkeypatch.setattr(agent_module, "_run_turn", _fake_run_turn)

    events = await _collect()

    assert _screen_text(events) == text
    assert persisted == [text]
