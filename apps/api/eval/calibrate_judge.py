"""Judge 一致率校准：量化 Critic 的真阳性率 / 真负率 / Cohen's κ。

## 为什么需要这个

``verify_citations`` 输出的「通过率」是一个**没有分母校准的数字**。

业界的警告很直接（Hamel, *The Unreliability of LLM Judges*）：

    "if an error occurs in 5% of examples, a judge that always predicts Pass
     still has 95% agreement while detecting none of the errors."

也就是说——**只看「一致率」会被骗**。一个永远说「有据支撑」的 judge
一致率可以高达 95%，却一条错误都没抓到。

所以这里算的是：

- **TPR**（真阳性率）：该判无据的，判出来了多少 —— **漏判是致命的**
  （编造的数字混进报告，用户看不出来）
- **TNR**（真阴性率）：该判有据的，判对了多少 —— 误伤方向是「质疑
  用户自己写的结论」，比漏判糟得多
- **Cohen's κ**：剔除「碰巧一致」后的真实一致性。基准：> 0.7 可接受，
  > 0.8 好

## 怎么跑

    cd apps/api
    uv run python -m eval.calibrate_judge              # 全量
    uv run python -m eval.calibrate_judge --repeat 3   # 每条跑 3 次看方差

## 会暴露什么

1. **判��准吗** —— κ 与 TPR/TNR
2. **稳吗** —— 同一输入跑 N 次的判定是否一致（非确定性）
3. **顺序有影响吗** —— 打乱判定顺序后判定是否改变（position bias）

第 3 条尤其重要：``JUDGE_PROMPT`` 里要求「逐条独立判定」，但那只是
**一句请求**，不是保证。实测才知道模型听不听。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.services.credentials import (
    ResolvedCredentials,
    resolve_credentials,
    resolve_env_credentials,
)
from app.services.faithfulness import (
    _parse_verdicts,
)
from app.services.llm import get_anthropic_client
from eval.golden import GoldenCase, GoldenSet, load_golden_set

# 校准用哪个用户的凭据。用户行的 key 是明文存的，独立进程能解开；
# 共享默认行是加密的，脚本进程解不开（2026-12-08 实测）。
CALIBRATION_USER_ID = 2


@dataclass
class CaseOutcome:
    """一条 golden 样例的判定结果。"""

    case_id: str
    category: str
    expected: dict[tuple[int, int], bool]
    actual: dict[tuple[int, int], bool]
    skipped: bool = False
    reason: str = ""


def _cohen_kappa(pairs: Sequence[tuple[bool, bool]]) -> float:
    """Cohen's κ —— 剔除「碰巧一致」后的真实一致性。

    κ = (Po - Pe) / (1 - Pe)
      Po = 实际一致的比例
      Pe = 随机猜的一致比例（按两类的边缘分布算）
    """
    if not pairs:
        return 0.0
    total = len(pairs)
    observed = sum(1 for e, a in pairs if e == a) / total
    expected_count = sum(1 for e, _ in pairs if e)
    actual_count = sum(1 for _, a in pairs if a)
    p_e = (expected_count / total) * (actual_count / total) + (1 - expected_count / total) * (
        1 - actual_count / total
    )
    if math.isclose(p_e, 1.0):
        # 两类里有一类从不出现 → 随机猜也有 100% 一致率，κ 无定义。
        # 返回 1.0 表示「无从区分」，由调用方结合 TPR/TNR 一起看。
        return 1.0
    return (observed - p_e) / (1 - p_e)


def _wilson_interval(successes: int, total: int, z: float = 1.96) -> tuple[float, float]:
    """Wilson 置信区间。

    小样本下不要用正态近似的置信区间——它会给出越界或过窄的结果。
    """
    if total == 0:
        return 0.0, 0.0
    p = successes / total
    denominator = 1 + z**2 / total
    centre = (p + z**2 / (2 * total)) / denominator
    margin = z * math.sqrt(p * (1 - p) / total + z**2 / (4 * total**2)) / denominator
    return max(0.0, centre - margin), min(1.0, centre + margin)


async def _judge_once(
    client: Any,
    case: GoldenCase,
    order: Sequence[tuple[int, int]] | None = None,
    deterministic: bool = True,
) -> dict[tuple[int, int], bool]:
    """跑一次判定，返回 ``{(脚注号, 变体序号): 是否支撑}``。

    ``order`` 指定待判项的顺序——用于测 position bias（同一批内容，
    打乱顺序后判定是否改变）。

    ``deterministic`` 为真时**先跑确定性通道**（数字比对），命中确定性的
    条目不进 LLM——这与生产走的 ``verify_citations`` 一致。

    ## 为什么默认要带确定性通道

    2026-12-08：g021（原文 92.2 billion 写成 92.2 亿）三次重跑判错两次，
    查下来是**解析器**把「92.2 billion」读成裸数，判定通道直接放行、压根
    没问模型。修了解析器（``numeric_check`` 认得英文数量词）后，
    这一类由代码判，模型不再 involvement。

    但如果校准只测 LLM，量出来的仍是「模型判得准不准」，**测不到生产
    实际的行为**——生产是「代码先判，判不出才问模型」。所以默认两条
    都要走；``--llm-only`` 单独量模型那一半。
    """
    from app.services.citation import extract_cited_sentences

    sentences = extract_cited_sentences(case.report_text)
    verifiable = [n for n in sorted(sentences) if n in case.sources]

    items: list[tuple[int, int]] = []
    for n in verifiable:
        for variant_index in range(len(sentences[n])):
            items.append((n, variant_index))
    if order is not None:
        items = [it for it in order if it in set(items)]

    if not items:
        return {}

    # 按 order 重排句子与原文，构造 prompt
    ordered_sentences: dict[int, list[str]] = {}
    for n in verifiable:
        ordered_sentences[n] = list(sentences[n])

    # _build_user_prompt 按 (n, variant) 顺序输出；要测顺序效应就得能重排。
    # 这里直接自己拼，顺序由 order 决定。
    source_block = "\n\n".join(f"### 原文 {n}\n{case.sources[n]}" for n in sorted(case.sources))
    sentence_blocks = []
    for n, variant_index in items:
        tag = (
            n if variant_index == 0 else (f"{n}b" if variant_index == 1 else f"{n}b{variant_index}")
        )
        sentence_blocks.append(
            f"### 句子 {tag}（对应「原文 {n}」）\n{ordered_sentences[n][variant_index]}"
        )
    prompt = "\n\n".join(sentence_blocks) + "\n\n" + source_block

    from app.services.faithfulness import JUDGE_PROMPT

    request: dict[str, Any] = {
        "model": _critic_model(),
        "max_tokens": max(2048, len(items) * 300),
        "system": JUDGE_PROMPT,
        "messages": [{"role": "user", "content": prompt}],
    }
    async with client.messages.stream(**request) as stream:
        final = await stream.get_final_message()

    content = final.model_dump(exclude_none=True)["content"]
    raw = "".join(b.get("text", "") for b in content if b.get("type") == "text")

    expected_ids = set(items)
    verdicts = _parse_verdicts(raw, expected_ids)
    judged = {key: ok for key, (ok, _) in verdicts.items()}

    if not deterministic:
        return judged

    # ── 确定性通道：数字比对 ──
    #
    # 命中确定性的条目**不进 LLM**（生产也是这样，见
    # ``faithfulness.verify_citations``）。这里为了测 position bias 才把
    # 它们问了一遍模型——所以要把模型的结果**覆盖掉**。
    from app.services.faithfulness import _numeric_detail

    for footnote, variant_index in items:
        sentence = ordered_sentences[footnote][variant_index]
        detail = _numeric_detail(sentence, case.sources)
        if detail:
            judged[(footnote, variant_index)] = False
    return judged


def _critic_model() -> str:
    from app.config import get_settings

    settings = get_settings()
    return settings.anthropic_critic_model or settings.anthropic_complex_model


async def _run_case(
    client: Any, case: GoldenCase, *, deterministic: bool = True
) -> CaseOutcome:
    expected = {(v.footnote, v.variant): v.verdict == "supported" for v in case.expected_verdicts}
    try:
        actual = await _judge_once(client, case, deterministic=deterministic)
    except Exception as exc:
        return CaseOutcome(
            case_id=case.id,
            category=case.category,
            expected=expected,
            actual={},
            skipped=True,
            reason=f"调用失败：{exc}",
        )
    return CaseOutcome(
        case_id=case.id,
        category=case.category,
        expected=expected,
        actual=actual,
    )


async def _resolve_credentials(user_id: int = CALIBRATION_USER_ID) -> ResolvedCredentials:
    """解析出能用的 Anthropic 凭据。

    按**用户**去库里解析（用户行的 key 没有加密，能解开），解析不到再退回
    环境变量层。

    为什么用户行能解开而默认行不能：用户行是明文存的，默认行是加密的
    （共享给所有用户的那把 key），而解密用的 ``CREDENTIALS_ENCRYPTION_KEY``
    只在服务进程里有。脚本是独立进程，所以共享默认行用不了。
    """
    from app.db import get_sessionmaker

    async with get_sessionmaker()() as db:
        creds = await resolve_credentials(db, user_id)
    if creds.anthropic_api_key:
        return creds
    env = resolve_env_credentials()
    if env.anthropic_api_key:
        return env
    raise SystemExit(
        f"用户 {user_id} 与环境变量里都没有可用的 ANTHROPIC_API_KEY。"
        "用 --user-id 换一个配了 key 的用户。"
    )


async def calibrate(
    golden: GoldenSet,
    repeat: int = 1,
    check_order: bool = True,
    credentials: ResolvedCredentials | None = None,
    user_id: int = CALIBRATION_USER_ID,
    deterministic: bool = True,
) -> dict[str, Any]:
    """跑完整轮校准，产出指标。

    ``credentials`` 给定时用它；不给则按**用户**去库里解析（凭据按用户
    独立存，见 ``app/services/credentials.py``），解析不到再退回环境变量。

    为什么不是只用环境变量：部署的 key 存在共享默认行里，而那一行是**加密**
    的，脚本进程解不开（``CREDENTIALS_ENCRYPTION_KEY`` 只在服务进程里）。
    所以只用环境变量时，脚本会报「未配置」——2026-12-08 实测。
    """
    creds = credentials or await _resolve_credentials(user_id)
    client = get_anthropic_client(creds)

    outcomes: list[CaseOutcome] = []
    for case in golden.cases:
        for _ in range(repeat):
            outcomes.append(await _run_case(client, case, deterministic=deterministic))

    # ── 逐条比对 ──
    #
    # 混淆矩阵的定义（**别弄反**）：
    #   TP = 期望无据，实际也判无据  → 正确抓到
    #   FN = 期望无据，实际判成有据  → **漏判**（危险：编造的数字混进报告）
    #   TN = 期望有据，实际也判有据  → 正确放过
    #   FP = 期望有据，实际判成无据  → **误伤**（质疑用户自己写的结论）
    #
    # 「模型没给判定」**既不是 FP 也不是 FN** —— 它是「未判定」，单独统计。
    # 把它算进 FN 会让「漏判率」虚高（实际上模型只是没回答，不是答错）。
    pairs: list[tuple[bool, bool]] = []
    per_category: dict[str, dict[str, int]] = {}
    for out in outcomes:
        bucket = per_category.setdefault(
            out.category,
            {"total": 0, "correct": 0, "tp": 0, "fn": 0, "tn": 0, "fp": 0, "unjudged": 0},
        )
        for key, expected_ok in out.expected.items():
            actual_ok = out.actual.get(key)
            bucket["total"] += 1
            if actual_ok is None:
                bucket["unjudged"] += 1
                continue
            bucket["correct"] += 1 if expected_ok == actual_ok else 0
            pairs.append((expected_ok, actual_ok))
            if not expected_ok and not actual_ok:
                bucket["tp"] += 1
            elif not expected_ok and actual_ok:
                bucket["fn"] += 1
            elif expected_ok and actual_ok:
                bucket["tn"] += 1
            else:
                bucket["fp"] += 1

    total = len(pairs)
    tp = sum(1 for e, a in pairs if not e and not a)
    fn = sum(1 for e, a in pairs if not e and a)
    tn = sum(1 for e, a in pairs if e and a)
    fp = sum(1 for e, a in pairs if e and not a)
    unjudged = sum(1 for out in outcomes for key in out.expected if out.actual.get(key) is None)

    tpr = tp / (tp + fn) if (tp + fn) else 0.0
    tnr = tn / (tn + fp) if (tn + fp) else 0.0
    kappa = _cohen_kappa(pairs)

    # ── 非确定性：同一输入跑 N 次判定是否一致 ──
    stability: dict[str, Any] = {}
    if repeat > 1:
        by_case: dict[str, list[CaseOutcome]] = {}
        for out in outcomes:
            by_case.setdefault(out.case_id, []).append(out)
        unstable = []
        for case_id, outs in by_case.items():
            keys = [tuple(sorted(o.actual.items())) for o in outs]
            if len(set(keys)) > 1:
                unstable.append(case_id)
        stability = {
            "repeat": repeat,
            "unstable_cases": unstable,
            "stable_ratio": 1 - len(unstable) / len(by_case) if by_case else 0.0,
        }

    # ── position bias：打乱顺序后判定是否改变 ──
    order_sensitivity: dict[str, Any] = {}
    if check_order:
        changed: list[str] = []
        for case in golden.cases:
            from app.services.citation import extract_cited_sentences

            sentences = extract_cited_sentences(case.report_text)
            items = [
                (n, vi)
                for n in sorted(sentences)
                if n in case.sources
                for vi in range(len(sentences[n]))
            ]
            if len(items) < 2:
                continue
            baseline = await _judge_once(client, case, deterministic=deterministic)
            reversed_order = await _judge_once(
                client, case, order=list(reversed(items)), deterministic=deterministic
            )
            for key in set(baseline) & set(reversed_order):
                if baseline[key] != reversed_order[key]:
                    changed.append(f"{case.id}:{key}")
                    break
        order_sensitivity = {
            "cases_checked": sum(
                1
                for c in golden.cases
                if len(
                    [
                        (n, vi)
                        for n in sorted(extract_cited_sentences(c.report_text))
                        if n in c.sources
                        for vi in range(len(extract_cited_sentences(c.report_text)[n]))
                    ]
                )
                >= 2
            ),
            "changed": changed,
        }

    return {
        "dataset": golden.name,
        "cases": len(golden.cases),
        "repeat": repeat,
        "judged_items": total,
        "unjudged_items": unjudged,
        "tpr": tpr,
        "tnr": tnr,
        "tpr_ci": _wilson_interval(tp, tp + fn) if (tp + fn) else (0.0, 0.0),
        "tnr_ci": _wilson_interval(tn, tn + fp) if (tn + fp) else (0.0, 0.0),
        "cohen_kappa": kappa,
        "confusion": {"tp": tp, "fn": fn, "tn": tn, "fp": fp, "unjudged": unjudged},
        "per_category": per_category,
        "per_case": _per_case_records(outcomes),
        "stability": stability,
        "order_sensitivity": order_sensitivity,
        "failures": _failure_records(outcomes),
    }


def _per_case_records(outcomes: Sequence[CaseOutcome]) -> list[dict[str, Any]]:
    """逐条判定结果。

    没有它就只有汇总数字：**哪一条判错了**看不到。2026-12-08 g021/g022 里
    有一条判错，汇总里表现为「numeric_magnitude_error 类 1 TP 1 FN」，但
    不知道是 g021 漏判（危险）还是 g022 误伤（次要）——两者的严重度完全不同。
    """
    records: list[dict[str, Any]] = []
    for out in outcomes:
        expected_verdicts = {
            f"{footnote}:{variant}": expected
            for (footnote, variant), expected in out.expected.items()
        }
        actual_verdicts = {
            f"{footnote}:{variant}": actual for (footnote, variant), actual in out.actual.items()
        }
        records.append(
            {
                "case_id": out.case_id,
                "category": out.category,
                "expected": expected_verdicts,
                "actual": actual_verdicts,
                "correct": out.expected == out.actual and not out.skipped,
                "skipped": out.skipped,
                "reason": out.reason,
            }
        )
    return records


def _failure_records(outcomes: Sequence[CaseOutcome]) -> list[dict[str, str]]:
    """调用失败的条目：**为什么失败**要落进结果文件。

    2026-12-08 实测：中转站连不上时 28 条全部是 Connection error，脚本却以
    退出码 0 结束，失败原因只记在内存里——结果 JSON 里看不出「一个判定都没
    拿到」和「判定都拿到了」的区别。
    """
    return [
        {"case_id": out.case_id, "category": out.category, "reason": out.reason}
        for out in outcomes
        if out.skipped and out.reason
    ]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Judge 一致率校准")
    parser.add_argument("--repeat", type=int, default=1, help="每条跑几次（测非确定性）")
    parser.add_argument("--no-order-check", action="store_true", help="跳过 position bias 检查")
    parser.add_argument("--out", type=Path, default=None, help="结果写到这个 JSON 文件")
    parser.add_argument("--user-id", type=int, default=CALIBRATION_USER_ID, help="用哪个用户的凭据")
    parser.add_argument(
        "--llm-only",
        action="store_true",
        help="只测模型判定，不带确定性通道（默认带——生产走的是「代码先判、判不出才问模型」）",
    )
    args = parser.parse_args(argv)

    golden = load_golden_set()
    result = asyncio.run(
        calibrate(
            golden,
            repeat=args.repeat,
            check_order=not args.no_order_check,
            user_id=args.user_id,
            deterministic=not args.llm_only,
        )
    )

    out_path = args.out or Path(__file__).parent / "reports" / "judge_calibration.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"数据集：{result['dataset']}（{result['cases']} 条）")
    print(f"判定条目：{result['judged_items']}（未判定 {result['unjudged_items']}）")
    print(f"TPR（该判无据的，判出来了多少）：{result['tpr']:.1%}  ← 漏判最危险")
    print(f"TNR（该判有据的，没误伤多少）：{result['tnr']:.1%}")
    print(f"Cohen's κ：{result['cohen_kappa']:.3f}  （>0.7 可接受，>0.8 好）")
    print(f"混淆：{result['confusion']}")
    if result["stability"]:
        print(
            f"稳定性（{result['stability']['repeat']} 次重跑）：{result['stability']['stable_ratio']:.1%}"
        )
        if result["stability"]["unstable_cases"]:
            print(f"  不稳定的条目：{result['stability']['unstable_cases']}")
    if result["order_sensitivity"]:
        print(f"顺序敏感：{result['order_sensitivity']['changed']}")
    print(f"\n结果写入：{out_path}")

    # **一个判定都没拿到 → 失败退出**，不装作跑完了。
    #
    # 2026-12-08：中转站连不上时 28 条全是 Connection error，脚本以退出码 0
    # 结束。上面那些 TPR 0%、TNR 0% 全是「没数据」，不是「模型判得差」——
    # 退出码 0 让人以为校准通过了。
    if result["judged_items"] == 0:
        failures = result.get("failures") or []
        print(f"\n!! 一个判定都没拿到（{len(failures)} 条调用失败），校准无效", file=sys.stderr)
        for failure in failures[:5]:
            print(f"   {failure['case_id']}: {failure['reason']}", file=sys.stderr)
        if len(failures) > 5:
            print(f"   ……还有 {len(failures) - 5} 条", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
