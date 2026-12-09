"""正文开头的过程叙述（开场白）——识别与剥除。

## 为什么要有这个模块

2026-12-08 研究测试 v1：10 份报告里 **6 份**的开头是英文过程叙述
（「I'll research this for you.」「I'll start by searching the user's
private materials…」）。中文报告夹一句英文，像调试输出。

提示词已经明令禁止（``agent_turn.SYSTEM_PROMPT``：「**第一句必须是
中文结论**。不要用英文开场，也不要用"I'll research…"这类叙述句开头」），
用户提示词里也加了一条（``agent_tools.OUTPUT_FORMAT_INSTRUCTION``），
但模型**仍然会写**——尤其是刚调完工具的那一轮，它把「最终回答」当成
「我要去查一下」的延续。

所以再补一道代码。

## 为什么剥除而不是过滤整段

只剥**开头那一句**，且只在它后面紧跟着正文结构时剥：

- 剥「I'll research this for you.」这种**独立成句**的过程叙述
- **不剥**正文里的任何内容

判据是「这句话后面紧跟的是正文开头」。真实报告的正文都以 ``## 结论``
或 ``# 结论`` 开头（设计稿的要求），而开场白总是浮在最前面。

## 为什么不用「按前缀列表删」

前缀列表（「I'll research」「Let me」「我来查」）会误伤：用户真要英文
报告时，正文首句完全可能是「Let me analyze the pricing structure…」。
所以判据是**结构**（后面是不是正文），不是**字面**（是不是那句话）。

## 为什么剥的是「这一轮的文本」而不是整篇

开场白总是**最终轮**的第一句。前面几轮的文字是过程叙述（走 reset 机制
清掉）或正文的一部分，不该被这个判据碰。
"""

from __future__ import annotations

import re

# 正文开头的结构标记。设计稿要求报告以「## 结论」开头（见
# ``docs/design/handoff`` 的研究页画板），但模型不总是照做——正文也
# 可能直接以书名号（「《算力基础设施…》设定的目标是：」）或表格开头。
#
# 判据是「剥掉之后剩下的是**正文**」，不是「剩下的有多正式」——
# 所以这里列的是**正文的典型开头**，不是「必须有的格式」。
_BODY_MARKERS = ("## ", "# ", "**", "|", "《", "「", "据", "根据", "该", "它", "在")

# 常见的英文过程叙述句式。**只用来确认「这确实是一句过程叙述」**——
# 判据的主体是「后面是不是正文」，这里是辅助。
_PROCESS_PATTERNS = (
    r"i(?:'ll| will)\s+(?:research|look|check|analyz|explor|search|dig|start|begin)",
    r"let\s+me\s+(?:research|look|check|analyz|explor|search|dig|start|begin)",
    r"i(?:'ll| will)\s+(?:first|now)\s+",
    r"i(?:'m| am)\s+going\s+to\s+",
    r"我(?:来|先|要)?(?:查|看|搜|检索|分析|研究)一?下",
    r"让我(?:来|先)?(?:查|看|搜|检索|分析|研究)",
)

# 句子结束：一个英文句号或中文句号。
#
# **不要求后面跟空白**——模型常写成「I'll research this for you.# 结论」
# （句号后直接接 Markdown 标题），要求空白会漏掉这���。真正的判据是
# 「剥掉之后剩下的以正文结构开头」，那一条已经够严了。
_SENTENCE_END = re.compile(r"(?<=[.!?。！？])")

_PROCESS_RE = re.compile("|".join(_PROCESS_PATTERNS), re.IGNORECASE)


def split_preamble(buffer: str, *, final: bool = False) -> tuple[str, str, bool]:
    """判断 buffer 开头是不是过程叙述。

    返回 ``(正文部分, 被剥掉的那句, 是否已判定)``。

    ## 三态而不是两态

    流式场景下，开头那句话往往**分好几片**才到齐（打字机切片）。刚
    收到第一片时既不能判「是开场白」也不能判「不是」——那一片可能只是
    「I'll resear」。

    所以分三态：

    - ``已判定=True``：确认是开场白，正文部分已剥掉
    - ``已判定=True`` 且被剥掉的是空串：确认**不是**开场白，正文部分就是全部
    - ``已判定=False``：还不够，下一片再来

    ``final=True`` 表示「不会再有下一片了」——此时第一句没有结束符也
    算判定完毕（整段都是正文）。流式场景传 False。

    ## 判据（两条都要满足）

    1. 开头那句话**像**过程叙述（:data:`_PROCESS_PATTERNS` 命中）
    2. 剥掉它之后，剩下的**以正文结构开头**（:data:`_BODY_MARKERS`）

    第 2 条是关键：它保证「用户真要英文报告、正文首句是英文」时不会误伤
    ——那种情况下剥掉首句后面就不是正文结构了。
    """
    if not buffer:
        return "", "", False

    # 找第一句的结尾。句号可能紧跟在英文缩写后面（「e.g.」），
    # 所以先试第一句，再逐句往后试。
    for match in _SENTENCE_END.finditer(buffer):
        head = buffer[: match.start()].strip()
        rest = buffer[match.end() :].lstrip()
        # 句号后面若还有字母数字，说明这是缩写里的点（「e.g.」），
        # 不是句子结束。
        if rest[:1].isalnum():
            continue
        if not head or not rest:
            continue
        if not _PROCESS_RE.search(head):
            # 开头这句**不是**过程叙述 → 整段都是正文。
            return buffer, "", True
        if not final and _is_partial_marker(rest):
            # 切片恰好停在标记中间（「\n#」，后面可能是「# 」或「## 」）：
            # 现在判「不是正文结构」就把开场白放出去了，等下一片。
            return buffer, "", False
        if not rest.startswith(_BODY_MARKERS):
            # 像过程叙述，但后面不是正文结构 → 整段都是正文（不误伤）。
            return buffer, "", True
        return rest, head, True

    # 还没看到第一句的结尾。
    #
    # 流式场景：不够判定，等下一片。
    # 一次性场景（``final=True``）：第一句没有结束符 → 整段都是正文。
    # 否则一段没有句号的正文会被永远卡在「不够判定」上。
    return buffer, "", final


def _is_partial_marker(rest: str) -> bool:
    """``rest`` 是某个正文标记的**真前缀**、本身还不构成标记（「#」「##」「*」）。"""
    return not rest.startswith(_BODY_MARKERS) and any(
        marker.startswith(rest) for marker in _BODY_MARKERS
    )


# 一轮里「只有过程叙述」的长度上限。真实样本是一两句（≤ 120 字）；
# 超过这个长度的大段文字不当成过程叙述，宁可留着也不误删正文。
_PROCESS_ONLY_MAX_CHARS = 400


def is_process_only(text: str) -> bool:
    """整段文字**只是**过程叙述（「I'll research this policy document.」），没有正文。

    用在**第一轮调工具前**写的那几句：2026-12-09 第二轮研究测试里，开场白
    不在最终轮，而是模型先写一句就去调工具——那一轮没有「后面紧跟的正文」，
    :func:`split_preamble` 的结构判据用不上。

    判据：每一个非空行都以过程叙述句式开头，且总长不超过上限。
    """
    lines = [line.strip() for line in text.strip().splitlines() if line.strip()]
    if not lines or len(text.strip()) > _PROCESS_ONLY_MAX_CHARS:
        return False
    return all(_PROCESS_RE.match(line) for line in lines)


def strip_preamble(text: str) -> tuple[str, str]:
    """剥掉正文开头那一句过程叙述。

    返回 ``(剥掉后的正文, 被剥掉的那句)``。没剥掉时第二项是空串。

    这是 :func:`split_preamble` 的一次性版本——用在「整段文本已经拿到了」
    的地方（落盘前）。流式场景用 :func:`split_preamble`。
    """
    rest, stripped, _decided = split_preamble(text, final=True)
    return rest, stripped
