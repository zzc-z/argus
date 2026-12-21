"""按模型名决定请求参数：思考开关、思考深度、输出上限。

各家的 Anthropic 兼容接口收的参数不一样（见 ``docs/design/CUSTOM-MODELS-PLAN.md`` §2.3）：
``thinking: adaptive`` 有的不收，``effort: medium`` 也有的不收，``low`` 与 ``high`` 是各家
都收的两档。所以 Claude 保持原来的参数，其它模型只用这两档、不发 ``thinking``。

**不能 import ``app`` 里的其它模块**：``llm.py`` 已经在 import ``credentials.py``，
这里要能被它们任意一个引用而不形成循环。
"""

from __future__ import annotations

from typing import Any

# Claude 主循环的思考深度：adaptive thinking 下由 effort 控制（low / medium / high / xhigh / max）。
# 取 medium：对应原先 2048 预算「思考够用、正文够写」的折中；Sonnet 5 不传时默认 high。
THINKING_EFFORT = "medium"

# 非 Claude 模型短调用的输出下限。多数家把思考算在 ``max_tokens`` 里，
# 原来的 1024 / 2048 会被思考吃光、正文为空。
_MIN_SHORT_CALL_TOKENS = 8000


def is_claude_model(model: str) -> bool:
    """名字里含 claude 就算（不分大小写），OpenRouter 的 ``anthropic/claude-*`` 也算。"""
    return "claude" in model.lower()


def main_turn_params(model: str) -> dict[str, Any]:
    """主循环一轮的思考参数。非 Claude 不带 ``thinking`` 键，连 ``disabled`` 也不发。"""
    if is_claude_model(model):
        return {
            "thinking": {"type": "adaptive", "display": "summarized"},
            "output_config": {"effort": THINKING_EFFORT},
        }
    return {"output_config": {"effort": "high"}}


def short_call_params(model: str, max_tokens: int) -> dict[str, Any]:
    """拆解、核对、校验、改写这类短调用的参数。``max_tokens`` 是 Claude 用的上限。"""
    if is_claude_model(model):
        return {"max_tokens": max_tokens}
    return {
        "max_tokens": max(max_tokens, _MIN_SHORT_CALL_TOKENS),
        "output_config": {"effort": "low"},
    }
