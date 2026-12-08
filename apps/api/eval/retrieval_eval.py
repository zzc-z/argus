"""检索评测：研究会用到的原文，有没有进到模型拿到的证据里。

## 为什么有这个东西

2026-12-08 的手工研究测试里，Q6 报告写「未检索到 Lost in the Middle 论文」，
而那份资料明明已经索引了 151 片。只看报告分不清是哪一层丢的：没检索到？
检索到了但被丢掉？还是模型没用？这个脚本只测前两层，不调大模型。

## 怎么测

数据集 ``datasets/research_v1.jsonl`` 里每题带：

- ``search_queries``：模仿 agent 的检索序列（agent 会按关键词分几次搜）
- 每条关键事实的 ``evidence``：几段原文片段，出现在哪个切片里，哪个切片就是
  「这条事实的原文」。按片段匹配而不写死 chunk id，换一个库也能用；比较前
  去掉所有空白（PDF 解析会在句中断行）

每题新建一张引用表，按顺序调**真实的** ``local_search`` 工具（与生产同一条
路径，多次检索共用一张引用表），然后给每条事实分一档：

- ``hit``：原文切片进了证据（拿到了编号）
- ``dropped``：某次检索召回了它，但没进证据（引用表满了被丢掉）
- ``miss``：没有任何一次检索召回它
- ``no_evidence``：数据集没给原文片段（联网事实、行为题），不计分
- ``not_in_db``：给了片段但库里找不到，说明数据集与库对不上，**大声报出来**

## 用法

需要能连上嵌入服务：启动时先探一次，连不上直接退出（``--allow-keyword-only`` 强制只测关键词匹配）。
建议对开发库的**副本**跑（工具层只读，但没必要冒险）::

    cp argus.db /tmp/argus-eval.db
    DATABASE_URL=sqlite+aiosqlite:////tmp/argus-eval.db \\
        uv run python -m eval.retrieval_eval --user-id 2
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import DocumentChunk
from app.services import retriever
from app.services.citation import ReferenceTable
from app.services.credentials import (
    ResolvedCredentials,
    resolve_credentials,
    resolve_env_credentials,
)
from app.services.tools import LOCAL_SEARCH_TOP_K, ToolContext, execute_tool

EVAL_DIR = Path(__file__).parent
DEFAULT_DATASET = EVAL_DIR / "datasets" / "research_v1.jsonl"

FactStatus = Literal["hit", "dropped", "miss", "no_evidence", "not_in_db"]
SCORED: frozenset[FactStatus] = frozenset({"hit", "dropped", "miss"})


@dataclass(frozen=True)
class Fact:
    fact: str
    evidence: tuple[str, ...]


@dataclass(frozen=True)
class Case:
    id: str
    category: str
    search_queries: tuple[str, ...]
    facts: tuple[Fact, ...]


@dataclass(frozen=True)
class FactResult:
    fact: str
    status: FactStatus


@dataclass(frozen=True)
class CaseResult:
    case_id: str
    facts: tuple[FactResult, ...]
    semantic_ran: bool
    """每次检索都算出了查询向量。False = 至少一次只做了关键词匹配。"""


def load_cases(path: Path = DEFAULT_DATASET) -> tuple[Case, ...]:
    """读并校验数据集。数据集笔误会让评测结果没意义，而这件事本身不会报错，所以早报。"""
    cases: list[Case] = []
    seen: set[str] = set()
    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not raw.strip():
            continue
        data = json.loads(raw)
        where = f"{path.name}:{lineno}"
        case_id = str(data.get("id", "")).strip()
        if not case_id or case_id in seen:
            raise ValueError(f"{where} id 缺失或重复：{case_id!r}")
        seen.add(case_id)
        queries = data.get("search_queries")
        if (
            not isinstance(queries, list)
            or not queries
            or not all(isinstance(q, str) and q.strip() for q in queries)
        ):
            raise ValueError(f"{where}（{case_id}）search_queries 必须是非空字符串列表")
        facts = data.get("key_facts")
        if not isinstance(facts, list) or not facts:
            raise ValueError(f"{where}（{case_id}）缺 key_facts")
        parsed: list[Fact] = []
        for fact in facts:
            evidence = fact.get("evidence")
            if not isinstance(evidence, list) or not all(
                isinstance(e, str) and e.strip() for e in evidence
            ):
                raise ValueError(
                    f"{where}（{case_id}）事实 {fact.get('fact')!r} 的 evidence 必须是字符串列表"
                )
            parsed.append(Fact(fact=str(fact["fact"]), evidence=tuple(evidence)))
        cases.append(
            Case(
                id=case_id,
                category=str(data.get("category", "")),
                search_queries=tuple(queries),
                facts=tuple(parsed),
            )
        )
    return tuple(cases)


def normalize(text: str) -> str:
    """去掉所有空白。PDF 解析会在句中、数字间断行，原样比较会漏。"""
    return re.sub(r"\s+", "", text)


def evidence_chunk_ids(fact: Fact, chunks: Iterable[tuple[int, str]]) -> set[int]:
    """含任一原文片段的切片 id。``chunks`` 是 (id, 已 normalize 的正文)。"""
    needles = [normalize(e) for e in fact.evidence]
    return {cid for cid, body in chunks if any(n in body for n in needles)}


def classify(
    evidence_ids: set[int], referenced: set[int], recalled: set[int], *, has_evidence: bool
) -> FactStatus:
    if not has_evidence:
        return "no_evidence"
    if not evidence_ids:
        return "not_in_db"
    if evidence_ids & referenced:
        return "hit"
    if evidence_ids & recalled:
        return "dropped"
    return "miss"


async def _user_chunks(db: AsyncSession, user_id: int) -> list[tuple[int, str]]:
    """当前用户**生效**资料的全部切片——与检索的候选范围一致（旧版本不进检索）。"""
    source_ids = await retriever._user_source_ids(db, user_id)
    rows = await db.execute(
        select(DocumentChunk.id, DocumentChunk.content).where(
            DocumentChunk.source_id.in_(source_ids)
        )
    )
    return [(cid, normalize(body)) for cid, body in rows.all()]


async def run_case(
    case: Case,
    *,
    db: AsyncSession,
    engine: AsyncEngine,
    user_id: int,
    credentials: ResolvedCredentials,
    chunks: list[tuple[int, str]],
) -> CaseResult:
    """按检索序列调真实的 local_search，再单独跑一遍 retrieve 记下「召回过什么」。

    第二遍 retrieve 用同样的参数（同一个查询、``LOCAL_SEARCH_TOP_K`` 条），
    只为区分「召回了但被引用表丢掉」与「根本没召回」。
    """
    ctx = ToolContext(
        db=db,
        vec_engine=engine,
        user_id=user_id,
        citations=ReferenceTable(),
        credentials=credentials,
    )
    recalled: set[int] = set()
    semantic_ran = True
    for query in case.search_queries:
        outcome = await execute_tool("local_search", {"query": query}, ctx)
        if not outcome.ok:
            raise RuntimeError(f"{case.id} 的检索「{query}」失败：{outcome.content}")
        vector = await retriever.query_vector_for(query, credentials)
        semantic_ran = semantic_ran and vector is not None
        hits = await retriever.retrieve(
            db,
            engine,
            query,
            user_id,
            credentials,
            limit=LOCAL_SEARCH_TOP_K,
            query_vector=vector,
            query_vector_given=True,
        )
        recalled |= {h.chunk.id for h in hits}
    referenced = {r.chunk_id for r in ctx.citations.all}
    results = tuple(
        FactResult(
            fact=f.fact,
            status=classify(
                evidence_chunk_ids(f, chunks), referenced, recalled, has_evidence=bool(f.evidence)
            ),
        )
        for f in case.facts
    )
    return CaseResult(case_id=case.id, facts=results, semantic_ran=semantic_ran)


def summarize(results: Iterable[CaseResult]) -> dict[str, int]:
    counts: dict[str, int] = {"hit": 0, "dropped": 0, "miss": 0, "no_evidence": 0, "not_in_db": 0}
    for case in results:
        for fact in case.facts:
            counts[fact.status] += 1
    return counts


def _print_report(results: list[CaseResult]) -> None:
    mark = {"hit": "✓", "dropped": "丢弃", "miss": "✗", "no_evidence": "-", "not_in_db": "!!"}
    for case in results:
        flag = "" if case.semantic_ran else "  ⚠ 只做了关键词匹配"
        print(f"\n{case.case_id}{flag}")
        for fact in case.facts:
            print(f"  [{mark[fact.status]}] {fact.fact}")
    counts = summarize(results)
    scored = sum(counts[s] for s in SCORED)
    rate = counts["hit"] / scored if scored else 0.0
    print(
        f"\n证据召回率 {counts['hit']}/{scored} = {rate:.0%}"
        f"（召回了却被丢弃 {counts['dropped']}，没召回 {counts['miss']}）"
    )
    if counts["not_in_db"]:
        print(
            f"!! {counts['not_in_db']} 条事实的原文片段在库里找不到：数据集与库对不上，这几条不计分"
        )
    if not all(c.semantic_ran for c in results):
        print("!! 有检索没算出查询向量（嵌入服务不可用）：语义检索没跑，结果只代表关键词匹配")


async def _main(
    user_id: int, dataset: Path, *, env_credentials: bool, allow_keyword_only: bool
) -> list[CaseResult]:
    from app.db import get_sessionmaker
    from app.services.vectorstore import get_vector_engine

    cases = load_cases(dataset)
    engine = get_vector_engine()
    async with get_sessionmaker()() as db:
        credentials = (
            resolve_env_credentials() if env_credentials else await resolve_credentials(db, user_id)
        )
        # 嵌入连不上时每次调用要等连接超时加重试（十几秒），整套跑下来十几分钟，
        # 结果还只代表关键词匹配——中文问题对英文资料几乎必然 0 分。先探一次，早退。
        if not allow_keyword_only and await retriever.query_vector_for("ping", credentials) is None:
            raise SystemExit(
                "嵌入服务不可用（没配 key 或连不上），语义检索跑不了。"
                "修好再跑；确实只想测关键词匹配，加 --allow-keyword-only"
            )
        chunks = await _user_chunks(db, user_id)
        return [
            await run_case(
                c, db=db, engine=engine, user_id=user_id, credentials=credentials, chunks=chunks
            )
            for c in cases
        ]


def _write_json(results: list[CaseResult], out: Path) -> None:
    payload = {
        "summary": summarize(results),
        "cases": [
            {
                "id": r.case_id,
                "semantic_ran": r.semantic_ran,
                "facts": [{"fact": f.fact, "status": f.status} for f in r.facts],
            }
            for r in results
        ],
    }
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="检索评测：关键事实的原文有没有进证据")
    parser.add_argument("--user-id", type=int, required=True, help="资料所属用户")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument(
        "--env-credentials",
        action="store_true",
        help="用环境变量里的嵌入配置，不读该用户在设置页存的凭据",
    )
    parser.add_argument(
        "--allow-keyword-only", action="store_true", help="嵌入服务不可用时也照跑（只测关键词匹配）"
    )
    parser.add_argument("--out", type=Path, help="把结果写成 JSON")
    args = parser.parse_args()
    results = asyncio.run(
        _main(
            args.user_id,
            args.dataset,
            env_credentials=args.env_credentials,
            allow_keyword_only=args.allow_keyword_only,
        )
    )
    _print_report(results)
    if args.out:
        _write_json(results, args.out)


if __name__ == "__main__":
    main()
