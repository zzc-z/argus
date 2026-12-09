"""去掉「同一句里另有角标被支撑」的那个不被支撑的角标（TODO-backend BE-21）。

## 场景

一句话挂了 ``[12][20]``，校验判 [12] 支撑、[20] 不支撑——细节来自 [12]，
[20]（一行 CHANGELOG）只支撑了一部分。这不是句子说错了，是写作时多挂了
一个来源。用户看到的是一个黄色角标配一句「原文没说这些」，以为整句可疑。

## 只剪这一种

- 同一句**没有**任何被支撑的角标 → 句子本身缺依据，保留存疑给用户判断
  （``faithfulness.py`` 顶部「不阻断、不改写」的原则不变）
- 数字通道（``channel == "numeric"``）判出的 → 数字对不上是内容错，保留

纯代码，不调模型。校验粒度本来就是「角标的每一次出现」（``(footnote, variant)``），
能定位到具体那一处。
"""

from __future__ import annotations

import logging
from dataclasses import replace

from app.services.citation import extract_footnote_numbers, remove_markers, sentence_spans
from app.services.faithfulness import FaithfulnessReport, Unsupported

logger = logging.getLogger(__name__)

# (编号, 变体序号) → (第几句, 这一句里第几次出现)
_Occurrences = dict[tuple[int, int], tuple[int, int]]


def marker_occurrences(text: str, spans: list[tuple[int, int]]) -> _Occurrences:
    """按 ``extract_cited_sentences`` 的编号方式，给每一处角标定位到句子。"""
    variants: dict[int, int] = {}
    result: _Occurrences = {}
    for index, (start, end) in enumerate(spans):
        in_sentence: dict[int, int] = {}
        for number in extract_footnote_numbers(text[start:end]):
            variant = variants.get(number, 0)
            variants[number] = variant + 1
            k = in_sentence.get(number, 0)
            in_sentence[number] = k + 1
            result[(number, variant)] = (index, k)
    return result


def _redundant(report: FaithfulnessReport, occ: _Occurrences) -> list[Unsupported]:
    """该剪的存疑：模型判的，且同一句里另有被支撑的角标。"""
    backed = {occ[key][0] for key in report.supported_keys if key in occ}
    return [
        u
        for u in report.unsupported
        if u.channel == "llm"
        and (u.footnote, u.variant) in occ
        and occ[(u.footnote, u.variant)][0] in backed
    ]


def prune_redundant_markers(
    text: str, report: FaithfulnessReport
) -> tuple[str, FaithfulnessReport]:
    """返回剪过的正文与相应调整过的校验结论；没有可剪的原样返回。

    调整：剪掉的条目从 ``unsupported`` 移除、``checked`` 减去条数（那一处
    角标已经不在正文里了）；剩下的条目 ``sentence`` / ``variant`` 按新正文
    重新对齐——前端靠 ``sentence`` 定位存疑句。
    """
    if report.skipped or not report.unsupported:
        return text, report
    spans = sentence_spans(text)
    occ = marker_occurrences(text, spans)
    dropped = _redundant(report, occ)
    if not dropped:
        return text, report

    drops: dict[int, set[tuple[int, int]]] = {}
    for u in dropped:
        index, k = occ[(u.footnote, u.variant)]
        drops.setdefault(index, set()).add((u.footnote, k))

    new_text = text
    for index in sorted(drops, reverse=True):
        start, end = spans[index]
        new_text = (
            new_text[:start] + remove_markers(new_text[start:end], drops[index]) + new_text[end:]
        )

    new_spans = sentence_spans(new_text)
    if len(new_spans) != len(spans):
        # 剪角标不该改变句子数；对不齐时下面的重新对齐会指错句子，宁可不剪。
        logger.warning("剪角标后句子数变了（%d → %d），放弃剪", len(spans), len(new_spans))
        return text, report

    new_variant = {
        (number, index, k): variant
        for (number, variant), (index, k) in marker_occurrences(new_text, new_spans).items()
    }
    remaining = [
        _realign(
            u, occ, drops=drops, new_variant=new_variant, new_text=new_text, new_spans=new_spans
        )
        for u in report.unsupported
        if u not in dropped
    ]
    return new_text, replace(report, checked=report.checked - len(dropped), unsupported=remaining)


def _realign(
    u: Unsupported,
    occ: _Occurrences,
    *,
    drops: dict[int, set[tuple[int, int]]],
    new_variant: dict[tuple[int, int, int], int],
    new_text: str,
    new_spans: list[tuple[int, int]],
) -> Unsupported:
    """把一条留下的存疑对齐到剪过之后的正文。"""
    index, k = occ[(u.footnote, u.variant)]
    removed_before = sum(
        1 for number, k2 in drops.get(index, set()) if number == u.footnote and k2 < k
    )
    start, end = new_spans[index]
    return replace(
        u,
        variant=new_variant[(u.footnote, index, k - removed_before)],
        sentence=new_text[start:end].strip(),
    )
