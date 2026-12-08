"""检索评测脚本（``eval/retrieval_eval.py``）自身的校验。

**不需要 API key**：嵌入打桩成「未配置」，检索只走 BM25。测的是评测基础设施
没坏——数据集能加载、原文匹配不被 PDF 断行骗过、三档分类分得对。真实的召回率
要对开发库跑脚本才知道。
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import DocumentChunk, Source, SourceStatus, SourceType, User
from app.services import bm25, citation
from app.services.credentials import resolve_env_credentials
from app.services.ingest import ensure_index_tables
from eval.retrieval_eval import (
    Case,
    Fact,
    _user_chunks,
    classify,
    evidence_chunk_ids,
    load_cases,
    normalize,
    run_case,
)

# ── 数据集 ────────────────────────────────────────────────────


def test_research_dataset_loads_and_every_case_has_scorable_facts() -> None:
    """每题至少一条事实带原文片段——否则这题对检索评测没有意义。"""
    cases = load_cases()
    assert len(cases) == 10
    for case in cases:
        assert any(f.evidence for f in case.facts), f"{case.id} 没有一条可计分的事实"


@pytest.mark.parametrize(
    ("patch", "message"),
    [
        ({"search_queries": []}, "search_queries"),
        ({"key_facts": [{"fact": "x", "evidence": [""]}]}, "evidence"),
        ({"key_facts": [{"fact": "x"}]}, "evidence"),
    ],
)
def test_load_cases_rejects_malformed_rows(tmp_path: Path, patch: dict[str, Any], message: str) -> None:
    row = {"id": "x1", "search_queries": ["q"], "key_facts": [{"fact": "f", "evidence": ["e"]}]} | patch
    path = tmp_path / "bad.jsonl"
    path.write_text(json.dumps(row, ensure_ascii=False) + "\n", encoding="utf-8")
    with pytest.raises(ValueError, match=message):
        load_cases(path)


# ── 原文匹配与分类 ────────────────────────────────────────────


def test_evidence_matching_ignores_pdf_line_breaks() -> None:
    """PDF 解析会把「智能计算中心（个）30 40 50」拆成一格一行；原样比较会漏。"""
    fact = Fact(fact="f", evidence=("智能计算中心（个）304050",))
    chunks = [(1, normalize("2\n智能计算中心（个）\n30\n40\n50\n")), (2, normalize("别的内容"))]
    assert evidence_chunk_ids(fact, chunks) == {1}


@pytest.mark.parametrize(
    ("evidence", "referenced", "recalled", "has_evidence", "expected"),
    [
        (set(), set(), set(), False, "no_evidence"),
        (set(), set(), set(), True, "not_in_db"),
        ({1}, {1}, {1}, True, "hit"),
        ({1}, {2}, {1, 2}, True, "dropped"),
        ({1}, {2}, {2}, True, "miss"),
    ],
)
def test_classify(
    evidence: set[int], referenced: set[int], recalled: set[int], has_evidence: bool, expected: str
) -> None:
    assert classify(evidence, referenced, recalled, has_evidence=has_evidence) == expected


# ── 端到端：真实 local_search + 引用表 ────────────────────────


async def _seed(db: AsyncSession, engine: AsyncEngine, contents: list[str]) -> int:
    user = User(email="retrieval-eval@t.local", display_name="t")
    db.add(user)
    await db.flush()
    source = Source(user_id=user.id, title="资料", source_type=SourceType.TEXT, status=SourceStatus.INDEXED)
    db.add(source)
    await db.flush()
    chunks = [DocumentChunk(source_id=source.id, chunk_index=i, content=c, page=1) for i, c in enumerate(contents)]
    db.add_all(chunks)
    await db.commit()
    await ensure_index_tables(engine)
    await bm25.index_chunks(engine, [(c.id, c.content) for c in chunks])
    return user.id


async def test_run_case_tells_dropped_from_hit_and_miss(
    shared_db: tuple[AsyncSession, AsyncEngine], monkeypatch: pytest.MonkeyPatch
) -> None:
    """引用表满了之后再检索到的原文，要判成「丢弃」而不是「没召回」。

    这正是 2026-12-08 Q6 的形态：先搜一份资料把表占满，再搜另一份时全被丢掉。
    把表的容量压到 1 来造这个场景，不依赖两个常量当前的取值。

    反例实现：不单独跑 retrieve 记召回 → 第二条会被判成 miss，这条会红。
    """

    async def _no_embed(texts: list[str], _credentials: Any = None) -> list[list[float]]:
        from app.services.embedder import EmbeddingNotConfiguredError

        raise EmbeddingNotConfiguredError("未配置")

    monkeypatch.setattr("app.services.embedder.embed_texts", _no_embed)
    monkeypatch.setattr(citation, "MAX_REFERENCES", 1)
    db, engine = shared_db
    user_id = await _seed(db, engine, ["医保接口说明 字段定义", "结算清单 对账口径", "门诊统筹 报销比例"])
    case = Case(
        id="t1",
        category="t",
        search_queries=("医保", "结算"),
        facts=(
            Fact(fact="医保", evidence=("医保接口说明",)),
            Fact(fact="结算", evidence=("结算清单",)),
            Fact(fact="门诊", evidence=("门诊统筹",)),
        ),
    )

    result = await run_case(
        case,
        db=db,
        engine=engine,
        user_id=user_id,
        credentials=resolve_env_credentials(),
        chunks=await _user_chunks(db, user_id),
    )

    assert [f.status for f in result.facts] == ["hit", "dropped", "miss"]
    assert result.semantic_ran is False
