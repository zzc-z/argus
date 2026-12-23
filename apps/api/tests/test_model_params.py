"""按模型名选请求参数的规则。

Claude 的用例一律断言**整体相等**：只断言「有 thinking」抓不到多发了字段。
"""

import pytest

from app.services.model_params import is_claude_model, main_turn_params, short_call_params

_CLAUDE = ["claude-sonnet-5", "anthropic/claude-opus-5.5", "Claude-Haiku-5-5"]
_OTHER = ["glm-5.3", "kimi-k3.1-pro", "deepseek-v4-pro", "openai/gpt-5"]


@pytest.mark.parametrize("model", _CLAUDE)
def test_claude_names_are_recognized(model: str) -> None:
    assert is_claude_model(model) is True


@pytest.mark.parametrize("model", _OTHER)
def test_other_names_are_not_claude(model: str) -> None:
    assert is_claude_model(model) is False


@pytest.mark.parametrize("model", _CLAUDE)
def test_claude_main_turn_params_are_unchanged(model: str) -> None:
    assert main_turn_params(model) == {
        "thinking": {"type": "adaptive", "display": "summarized"},
        "output_config": {"effort": "medium"},
    }


@pytest.mark.parametrize("model", _OTHER)
def test_other_main_turn_only_sends_high_effort(model: str) -> None:
    assert main_turn_params(model) == {"output_config": {"effort": "high"}}


@pytest.mark.parametrize("model", _CLAUDE)
def test_claude_short_call_keeps_max_tokens_only(model: str) -> None:
    assert short_call_params(model, 1024) == {"max_tokens": 1024}


@pytest.mark.parametrize(("asked", "sent"), [(1024, 8000), (8000, 8000), (9000, 9000)])
def test_other_short_call_raises_floor_but_never_lowers(asked: int, sent: int) -> None:
    assert short_call_params("glm-5.3", asked) == {
        "max_tokens": sent,
        "output_config": {"effort": "low"},
    }
