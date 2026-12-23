"""存疑句「修正」（TODO-backend BE-22）的服务层测试。

改写与复核都换成替身：这里测的是**定位、格式校验、替换、结论重算**，
不是模型改得好不好。
"""

from __future__ import annotations

from dataclasses import replace
from types import SimpleNamespace
from typing import Any

import pytest

from app.services import doubt_fix
from app.services.credentials import resolve_env_credentials
from app.services.doubt_fix import DoubtNotFixableError, DoubtNotFoundError, fix_doubt
from app.services.faithfulness import FaithfulnessReport, JudgeTruncated, Unsupported

_CREDS = resolve_env_credentials()

_CONTENT = "## 结论\n\n- 甲公司营收翻倍且利润创新高[1]。乙公司持平[2]。\n- 丙说法[1]。"
_SOURCES = {1: "甲公司营收翻倍。丙说法成立。", 2: "乙公司营收持平。"}


def _verdict(*unsupported: dict[str, object]) -> dict[str, object]:
    return {
        "checked": 3,
        "supported": 3 - len(unsupported),
        "unsupported": list(unsupported),
        "missing": [],
        "skipped": False,
        "reason": "",
    }


_DOUBT_1 = {
    "footnote": 1,
    "variant": 0,
    "sentence": "- 甲公司营收翻倍且利润创新高[1]。",
    "reason": "原文没提利润",
    "channel": "llm",
}
_DOUBT_3 = {
    "footnote": 1,
    "variant": 1,
    "sentence": "- 丙说法[1]。",
    "reason": "R",
    "channel": "llm",
}


async def _passing(*_args: Any) -> FaithfulnessReport:
    return FaithfulnessReport(checked=1, supported=1, unsupported=[], missing=[], skipped=False)


async def _failing(_client: Any, text: str, *_args: Any) -> FaithfulnessReport:
    return FaithfulnessReport(
        checked=1,
        supported=0,
        unsupported=[Unsupported(footnote=1, variant=0, sentence=text, reason="仍不符")],
        missing=[],
        skipped=False,
    )


def _rewrite_to(text: str) -> Any:
    calls: list[dict[str, object]] = []

    async def rewrite(_client: Any, _creds: Any, **kwargs: object) -> str:
        calls.append(kwargs)
        return text

    rewrite.calls = calls  # type: ignore[attr-defined]
    return rewrite


async def _fix(**overrides: Any) -> doubt_fix.FixOutcome:
    params: dict[str, Any] = {
        "content": _CONTENT,
        "faithfulness": _verdict(_DOUBT_1, _DOUBT_3),
        "sources": _SOURCES,
        "footnote": 1,
        "variant": 0,
    }
    return await fix_doubt(object(), _CREDS, **{**params, **overrides})  # type: ignore[arg-type]


async def test_passing_rewrite_replaces_only_that_sentence(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    rewrite = _rewrite_to("甲公司营收翻倍[1]。")
    monkeypatch.setattr(doubt_fix, "_rewrite", rewrite)
    monkeypatch.setattr(doubt_fix, "verify_citations", _passing)

    outcome = await _fix()

    assert outcome.fixed is True
    # 列表符号留着，其余句子一字不动。
    assert outcome.content == "## 结论\n\n- 甲公司营收翻倍[1]。乙公司持平[2]。\n- 丙说法[1]。"
    # 模型看到的是去掉列表符号的句子与这一句引用的原文。
    # 句号后没跟角标时句号不在切出的句子里，模型补的句号要剥掉（不能变成「。。」）。
    assert rewrite.calls[0]["sentence"] == "甲公司营收翻倍且利润创新高[1]"
    assert rewrite.calls[0]["sources"] == {1: _SOURCES[1]}
    # 这一句的存疑去掉、记为有据；别处的存疑保留。
    assert outcome.faithfulness["supported"] == 2
    assert outcome.faithfulness["checked"] == 3
    assert outcome.faithfulness["unsupported"] == [_DOUBT_3]


async def test_rewrite_still_unsupported_changes_nothing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(doubt_fix, "_rewrite", _rewrite_to("甲公司营收翻倍且利润也高[1]。"))
    monkeypatch.setattr(doubt_fix, "verify_citations", _failing)

    outcome = await _fix()

    assert outcome.fixed is False
    assert outcome.content == _CONTENT
    assert outcome.faithfulness == _verdict(_DOUBT_1, _DOUBT_3)
    assert outcome.reason


async def test_truncated_recheck_changes_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    """复核的输出被截断 = 没法确认改得对不对：不改正文、说明原因，不能变成 500。"""

    async def truncated(*_args: Any) -> FaithfulnessReport:
        raise JudgeTruncated("判定输出被截断（max_tokens=8000 不足以容纳 1 条判定）")

    monkeypatch.setattr(doubt_fix, "_rewrite", _rewrite_to("甲公司营收翻倍[1]。"))
    monkeypatch.setattr(doubt_fix, "verify_citations", truncated)

    outcome = await _fix()

    assert outcome.fixed is False
    assert outcome.content == _CONTENT
    assert outcome.faithfulness == _verdict(_DOUBT_1, _DOUBT_3)
    assert "截断" in outcome.reason
    assert "max_tokens" not in outcome.reason


@pytest.mark.parametrize(
    "rewritten",
    [
        "甲公司营收翻倍。",  # 丢了角标
        "甲公司营收翻倍[1][2]。",  # 多了角标
        "甲公司营收翻倍[1]。利润另说[1]。",  # 变成两句
        "",  # 空
    ],
)
async def test_malformed_rewrite_is_rejected_without_reverify(
    monkeypatch: pytest.MonkeyPatch, rewritten: str
) -> None:
    async def must_not_verify(*_args: Any) -> Any:
        raise AssertionError("格式不对就不该再花一次复核")

    monkeypatch.setattr(doubt_fix, "_rewrite", _rewrite_to(rewritten))
    monkeypatch.setattr(doubt_fix, "verify_citations", must_not_verify)

    outcome = await _fix()

    assert outcome.fixed is False
    assert outcome.content == _CONTENT


async def test_numeric_doubt_is_not_fixable() -> None:
    numeric = {**_DOUBT_1, "channel": "numeric"}
    with pytest.raises(DoubtNotFixableError):
        await _fix(faithfulness=_verdict(numeric))


async def test_unknown_doubt_is_not_found() -> None:
    with pytest.raises(DoubtNotFoundError):
        await _fix(footnote=2, variant=0)


async def test_table_row_doubt_is_not_fixable() -> None:
    """表格行没有句号，整行被切成一「句」——改写会把它变成普通句子、表格就坏了。"""
    content = "| 指标 | 值 |\n|---|---|\n| 营收 | 翻倍且创新高[1] |\n"
    row = {**_DOUBT_1, "sentence": "| 营收 | 翻倍且创新高[1] |"}
    with pytest.raises(DoubtNotFixableError):
        await _fix(content=content, faithfulness=_verdict(row))


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        # 段末：原文的句号在角标前、已在切出的句子里，模型写在角标后也要保住句号。
        ("甲成立。[1]\n乙。", "甲收窄[1]。\n乙。"),
        # 段中：同上，且不能与下一句粘成一句（那会被误判成切分变了）。
        ("甲成立。[1]乙继续。", "甲收窄[1]。乙继续。"),
    ],
)
async def test_period_before_marker_style_keeps_one_period(
    monkeypatch: pytest.MonkeyPatch, content: str, expected: str
) -> None:
    monkeypatch.setattr(doubt_fix, "_rewrite", _rewrite_to("甲收窄[1]。"))
    monkeypatch.setattr(doubt_fix, "verify_citations", _passing)
    doubt = {**_DOUBT_1, "sentence": "甲成立。[1]"}

    outcome = await _fix(content=content, faithfulness=_verdict(doubt))

    assert outcome.fixed is True, outcome.reason
    assert outcome.content == expected


# ── 改写请求的参数随模型而定 ──────────────────────────────────


class _FakeMessages:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    async def create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        return SimpleNamespace(content=[SimpleNamespace(type="text", text="改写后[1]。")])


class _FakeClient:
    def __init__(self) -> None:
        self.messages = _FakeMessages()


async def _rewrite_request(model: str) -> dict[str, Any]:
    """真跑一次 ``_rewrite``，取它发出去的请求；模型名在用例里显式给。"""
    client = _FakeClient()
    creds = replace(_CREDS, anthropic_default_model=model)

    result = await doubt_fix._rewrite(
        client,  # type: ignore[arg-type]
        creds,
        sentence="甲[1]",
        reason="R",
        sources={1: "原文"},
    )

    assert result == "改写后[1]。"
    return client.messages.calls[0]


def _params(call: dict[str, Any]) -> dict[str, Any]:
    """去掉 model / system / messages / tools 后剩下的参数部分。"""
    return {k: v for k, v in call.items() if k not in ("model", "system", "messages", "tools")}


async def test_rewrite_non_claude_gets_low_effort_and_8000_tokens() -> None:
    call = await _rewrite_request("glm-5.3")

    assert call["model"] == "glm-5.3"
    assert "thinking" not in call
    assert _params(call) == {"max_tokens": 8000, "output_config": {"effort": "low"}}


async def test_rewrite_claude_params_unchanged() -> None:
    """Claude 的参数与改动前整体相等：只有 max_tokens，多发任何字段都会红。"""
    call = await _rewrite_request("claude-sonnet-5")

    assert _params(call) == {"max_tokens": 1024}
