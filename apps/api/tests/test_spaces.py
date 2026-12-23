"""研究空间（BE-9）：接口、归属、按空间检索、落盘。"""

from collections.abc import AsyncIterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import (
    DocumentChunk,
    Report,
    Source,
    SourceGroup,
    SourceStatus,
    SourceType,
    Space,
    SpaceSource,
    User,
)
from app.services import agent as agent_mod
from app.services import bm25, grouping, retriever, storage, tools, vectorstore
from app.services.agent_tools import _build_user_prompt
from app.services.citation import ReferenceTable
from app.services.credentials import ResolvedCredentials
from app.services.ingest import ensure_index_tables
from app.services.spaces import ResearchScope, active_source_ids
from app.services.stream import DoneEvent
from tests.conftest import turn_chunks
from tests.test_reports import _auth, _user
from tests.test_retriever import _patch_embed, _vec


# ── helpers ───────────────────────────────────────────────
async def _space(db: AsyncSession, user: User, name: str = "课题", **fields: Any) -> Space:
    space = Space(user_id=user.id, name=name, **fields)
    db.add(space)
    await db.commit()
    return space


async def _source(db: AsyncSession, user: User, title: str = "资料", **fields: Any) -> Source:
    source = Source(
        **{
            "user_id": user.id,
            "title": title,
            "source_type": SourceType.TEXT,
            "status": SourceStatus.INDEXED,
            **fields,
        }
    )
    db.add(source)
    await db.commit()
    return source


async def _versions(db: AsyncSession, user: User) -> tuple[Source, Source]:
    """同一份资料的两个版本，旧的已归档、新的生效。"""
    group = SourceGroup(user_id=user.id)
    db.add(group)
    await db.commit()
    old = await _source(db, user, "旧版", group_id=group.id, version_no=1, is_active=False)
    new = await _source(db, user, "新版", group_id=group.id, version_no=2, is_active=True)
    return old, new


async def _bind(db: AsyncSession, space: Space, *sources: Source) -> None:
    db.add_all([SpaceSource(space_id=space.id, source_id=s.id) for s in sources])
    await db.commit()


async def _report(db: AsyncSession, user: User, session_id: str, **fields: Any) -> Report:
    report = Report(
        user_id=user.id, question="问题", content="正文", session_id=session_id, **fields
    )
    db.add(report)
    await db.commit()
    return report


# ── 增删改查 ───────────────────────────────────────────────
async def test_create_read_update_delete(db_session: AsyncSession, client: TestClient) -> None:
    _auth(client, await _user(db_session, "crud@space.test"))

    created = client.post("/api/v1/spaces", json={"name": "  电池  ", "description": "固态"})
    assert created.status_code == 201
    body = created.json()
    assert (body["name"], body["description"], body["instructions"]) == ("电池", "固态", "")
    assert (body["source_ids"], body["report_count"], body["source_count"]) == ([], 0, 0)

    url = f"/api/v1/spaces/{body['id']}"
    patched = client.patch(url, json={"instructions": "先给结论"}).json()
    assert patched["instructions"] == "先给结论"
    assert (patched["name"], patched["description"]) == ("电池", "固态"), "没传的字段不能动"

    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404


@pytest.mark.parametrize(
    "payload",
    [
        {"name": "   "},
        {"name": "字" * 61},
        {"name": "好", "description": "字" * 501},
        {"name": "好", "instructions": "字" * 2001},
        {"name": None},
    ],
)
async def test_length_limits(
    db_session: AsyncSession, client: TestClient, payload: dict[str, Any]
) -> None:
    user = await _user(db_session, "limits@space.test")
    space = await _space(db_session, user)
    _auth(client, user)

    assert client.post("/api/v1/spaces", json=payload).status_code == 422
    assert client.patch(f"/api/v1/spaces/{space.id}", json=payload).status_code == 422


async def test_list_counts_order_and_isolation(
    db_session: AsyncSession, client: TestClient
) -> None:
    """计数各算各的（多个版本算一份），有变动的排前面，看不到别人的。"""
    user = await _user(db_session, "list@space.test")
    other = await _user(db_session, "other@space.test")
    first = await _space(db_session, user, "先建")
    second = await _space(db_session, user, "后建")
    await _space(db_session, other, "别人的")
    old, new = await _versions(db_session, user)
    await _bind(db_session, first, old, new, await _source(db_session, user))
    await _report(db_session, user, "s1", space_id=first.id)
    await _report(db_session, user, "s2", space_id=first.id)
    await _report(db_session, user, "s3")
    _auth(client, user)

    body = client.get("/api/v1/spaces").json()
    assert body["total"] == 2
    assert [(s["name"], s["report_count"], s["source_count"]) for s in body["items"]] == [
        ("后建", 0, 0),
        ("先建", 2, 2),
    ]

    # created_at 只精确到秒，手动把两者拉回过去再触发一次变动。
    for space in (first, second):
        space.updated_at = space.updated_at.replace(year=2020)
    await db_session.commit()
    client.delete(f"/api/v1/spaces/{first.id}/sources/{new.id}")
    assert [s["name"] for s in client.get("/api/v1/spaces").json()["items"]] == ["先建", "后建"]


async def test_foreign_ids_are_404(db_session: AsyncSession, client: TestClient) -> None:
    """空间、资料、报告里任一个不是自己的都是 404，且什么都没写进去。"""
    user = await _user(db_session, "me@space.test")
    other = await _user(db_session, "them@space.test")
    mine, theirs = await _space(db_session, user), await _space(db_session, other)
    my_source, their_source = await _source(db_session, user), await _source(db_session, other)
    web_source = await _source(db_session, user, source_type="web")
    my_report = await _report(db_session, user, "s1", title="原名")
    _auth(client, user)

    base = f"/api/v1/spaces/{theirs.id}"
    assert client.get(base).status_code == 404
    assert client.patch(base, json={"name": "改"}).status_code == 404
    assert client.delete(base).status_code == 404
    assert client.put(f"{base}/sources/{my_source.id}").status_code == 404
    assert client.delete(f"{base}/sources/{their_source.id}").status_code == 404
    for source in (their_source, web_source):
        url = f"/api/v1/spaces/{mine.id}/sources/{source.id}"
        assert client.put(url).status_code == 404
    moved = client.patch(
        f"/api/v1/reports/{my_report.id}", json={"title": "新名", "space_id": theirs.id}
    )
    assert moved.status_code == 404

    assert (await db_session.scalars(select(SpaceSource))).all() == []
    await db_session.refresh(my_report)
    assert (my_report.space_id, my_report.title) == (None, "原名")


async def test_delete_space_keeps_reports_and_sources(
    db_session: AsyncSession, client: TestClient
) -> None:
    user = await _user(db_session, "keep@space.test")
    space, source = await _space(db_session, user), await _source(db_session, user)
    await _bind(db_session, space, source)
    report = await _report(db_session, user, "s1", space_id=space.id)
    _auth(client, user)

    assert client.delete(f"/api/v1/spaces/{space.id}").status_code == 204

    await db_session.refresh(report)
    assert report.space_id is None
    assert await db_session.scalar(select(Source.id)) == source.id
    assert (await db_session.scalars(select(SpaceSource))).all() == []


# ── 绑定资料 ───────────────────────────────────────────────
async def test_bind_is_idempotent(db_session: AsyncSession, client: TestClient) -> None:
    user = await _user(db_session, "bind@space.test")
    space, source = await _space(db_session, user), await _source(db_session, user)
    _auth(client, user)
    url = f"/api/v1/spaces/{space.id}/sources/{source.id}"

    assert client.put(url).json()["source_ids"] == [source.id]
    assert client.put(url).json()["source_ids"] == [source.id]
    assert client.delete(url).json()["source_ids"] == []
    assert client.delete(url).json()["source_ids"] == []


async def test_binding_follows_the_active_version(
    db_session: AsyncSession, client: TestClient
) -> None:
    """绑的是旧版 → 用生效的新版；用新版的 id 移出，整份资料都出去。"""
    user = await _user(db_session, "version@space.test")
    space = await _space(db_session, user)
    old, new = await _versions(db_session, user)
    ungrouped = await _source(db_session, user, "没归组、没绑过")
    await _bind(db_session, space, old)
    _auth(client, user)

    url = f"/api/v1/spaces/{space.id}"
    assert client.get(url).json()["source_ids"] == [new.id], f"{ungrouped.id} 不该混进来"
    client.put(f"{url}/sources/{new.id}")
    assert client.delete(f"{url}/sources/{new.id}").json()["source_ids"] == []


async def test_deleting_the_bound_version_keeps_the_source_in_space(
    db_session: AsyncSession, client: TestClient
) -> None:
    """删掉当初绑的旧版，仍在用的新版不能跟着从空间里消失。"""
    user = await _user(db_session, "handover@space.test")
    space, both = await _space(db_session, user), await _space(db_session, user, "两版都绑")
    old, new = await _versions(db_session, user)
    await _bind(db_session, space, old)
    await _bind(db_session, both, old, new)
    _auth(client, user)

    assert client.delete(f"/api/v1/sources/{old.id}").status_code == 204
    for target in (space, both):
        assert client.get(f"/api/v1/spaces/{target.id}").json()["source_ids"] == [new.id]


@pytest.mark.parametrize("as_new_version", [False, True], ids=["普通上传", "上传为新版本"])
async def test_reuploading_a_failed_source_keeps_it_in_space(
    db_session: AsyncSession,
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    as_new_version: bool,
) -> None:
    """处理失败的资料重传同一文件：旧行作废、换成新行，空间绑定要跟过去。"""
    from app.gateway import sources as sources_gateway

    monkeypatch.setattr(sources_gateway, "_schedule_ingest", lambda *_: None)
    monkeypatch.setattr(storage, "save_upload", lambda *_: "stored")
    user = await _user(db_session, "retry@space.test")
    space, removed = await _space(db_session, user), await _space(db_session, user, "没绑过")
    body = "同一份文件".encode()
    failed = await _source(
        db_session, user, status=SourceStatus.FAILED, content_hash=grouping.content_hash(body)
    )
    other = await _source(db_session, user, "别的资料")
    await _bind(db_session, space, failed)
    _auth(client, user)

    url = f"/api/v1/sources/{other.id}/versions" if as_new_version else "/api/v1/sources"
    created = client.post(url, files={"file": ("a.txt", body, "text/plain")})
    assert created.status_code == 201, created.text

    # 新版本要用户手动切换才生效，切换之前是同组的旧版在用。
    expected = other.id if as_new_version else created.json()["id"]
    assert await active_source_ids(db_session, space.id, user.id) == [expected]
    assert await active_source_ids(db_session, removed.id, user.id) == []


# ── 报告移到空间 ───────────────────────────────────────────
async def test_move_report_between_spaces(db_session: AsyncSession, client: TestClient) -> None:
    """只传 space_id 不动标题，只传 title 不动空间，null = 移出。"""
    user = await _user(db_session, "move@space.test")
    space = await _space(db_session, user)
    report = await _report(db_session, user, "s1", title="原名")
    await _report(db_session, user, "s2")
    _auth(client, user)
    url = f"/api/v1/reports/{report.id}"

    moved = client.patch(url, json={"space_id": space.id}).json()
    assert (moved["space_id"], moved["title"]) == (space.id, "原名")
    renamed = client.patch(url, json={"title": "新名"}).json()
    assert (renamed["space_id"], renamed["title"]) == (space.id, "新名")

    listed = client.get("/api/v1/reports", params={"space_id": space.id}).json()
    assert ([r["id"] for r in listed["items"]], listed["total"]) == ([report.id], 1)

    assert client.patch(url, json={"space_id": None}).json()["space_id"] is None


# ── 检索 ──────────────────────────────────────────────────
async def _indexed(
    db: AsyncSession, engine: AsyncEngine, items: list[tuple[Source, str, float]]
) -> list[DocumentChunk]:
    rows = [
        DocumentChunk(source_id=s.id, chunk_index=i, content=text, page=1)
        for i, (s, text, _) in enumerate(items)
    ]
    db.add_all(rows)
    await db.commit()
    await ensure_index_tables(engine)
    await bm25.index_chunks(engine, [(r.id, r.content) for r in rows])
    await vectorstore.upsert_embeddings(
        engine, [(r.id, _vec(cos)) for r, (_, _, cos) in zip(rows, items, strict=True)]
    )
    return rows


@pytest.mark.parametrize("query", ["能效", "zzzqqqxyz"], ids=["两路都命中", "只有向量路"])
async def test_retrieve_in_space_is_not_crowded_out(
    shared_db: tuple[AsyncSession, AsyncEngine],
    credentials: ResolvedCredentials,
    monkeypatch: pytest.MonkeyPatch,
    query: str,
) -> None:
    """空间外有上百条更近的切片，空间里的那一条照样能召回，且只召回它。

    反例实现：先取 top-k 再按空间筛——那条早被挤掉了，结果是空的。
    """
    db, engine = shared_db
    user = await _user(db, "crowd@space.test")
    space = await _space(db, user)
    inside, outside = await _source(db, user, "里"), await _source(db, user, "外")
    await _bind(db, space, inside)
    noise = [(outside, f"能效 能效 能效 第{i}条", 0.99) for i in range(120)]
    rows = await _indexed(db, engine, [(inside, "空间里关于能效的一条长一些的说明", 0.8), *noise])
    _patch_embed(monkeypatch, [_vec(1.0)])

    got = await retriever.retrieve(
        db, engine, query, user.id, credentials, limit=10, space_id=space.id
    )

    assert [r.chunk.id for r in got] == [rows[0].id]


async def test_space_never_reaches_other_users_sources(db_session: AsyncSession) -> None:
    """就算绑定表里混进了别人的资料，也检索不到——归属条件不能只靠写入时校验。"""
    user = await _user(db_session, "leak@space.test")
    other = await _user(db_session, "victim@space.test")
    space = await _space(db_session, user)
    await _bind(db_session, space, await _source(db_session, other))

    assert await active_source_ids(db_session, space.id, user.id) == []


async def test_local_search_tool_uses_the_space(
    shared_db: tuple[AsyncSession, AsyncEngine],
    credentials: ResolvedCredentials,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """工具这一层真的把空间传下去；空空间如实说空间里没有，不说「相关性没评估」。"""
    db, engine = shared_db
    user = await _user(db, "tool@space.test")
    empty = await _space(db, user)
    await _indexed(db, engine, [(await _source(db, user), "能效提升", 0.95)])

    def context(space_id: int | None) -> tools.ToolContext:
        return tools.ToolContext(
            db=db,
            user_id=user.id,
            citations=ReferenceTable(),
            credentials=credentials,
            vec_engine=engine,
            space_id=space_id,
        )

    _patch_embed(monkeypatch, [_vec(1.0)])
    everywhere = await tools._run_local_search(context(None), {"query": "能效"})
    assert everywhere.references

    in_space = await tools._run_local_search(context(empty.id), {"query": "能效"})
    assert not in_space.references
    assert "研究空间里没有" in in_space.content


async def test_empty_space_is_not_reported_as_unevaluated(
    shared_db: tuple[AsyncSession, AsyncEngine], credentials: ResolvedCredentials
) -> None:
    """用户别处的资料还没建向量，也不影响「这个空间是空的」这个结论。"""
    db, engine = shared_db
    user = await _user(db, "empty@space.test")
    empty = await _space(db, user)
    source = await _source(db, user)
    db.add(DocumentChunk(source_id=source.id, chunk_index=0, content="能效", page=1))
    await db.commit()
    await ensure_index_tables(engine)

    async def reason(space_id: int | None) -> retriever.NoResultReason:
        return await retriever.explain_no_result(
            db, engine, "能效", user.id, credentials, space_id=space_id
        )

    assert await reason(None) is retriever.NoResultReason.NOT_EVALUATED
    assert await reason(empty.id) is retriever.NoResultReason.NO_MATERIAL


# ── 提问 ──────────────────────────────────────────────────
async def test_ask_checks_space_and_passes_scope(
    db_session: AsyncSession, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.gateway import research

    user = await _user(db_session, "ask@space.test")
    other = await _user(db_session, "ask-other@space.test")
    mine = await _space(db_session, user, instructions="先给结论")
    theirs = await _space(db_session, other)
    seen: list[ResearchScope] = []

    async def _fake_agent(question: str, *, scope: ResearchScope, **_: Any) -> AsyncIterator[Any]:
        seen.append(scope)
        yield DoneEvent(session_id="s", elapsed_ms=1, input_tokens=0, output_tokens=0)

    monkeypatch.setattr(research, "run_agent", _fake_agent)
    monkeypatch.setattr(research, "get_anthropic_client", lambda *_: object())
    _auth(client, user)
    free = research._slots._value

    denied = client.post("/api/v1/research/ask", json={"question": "q", "space_id": theirs.id})
    assert denied.status_code == 404
    assert research._slots._value == free, "404 不能占掉并发槽位"

    asked = {"question": "q", "space_id": mine.id, "web": False}
    assert client.post("/api/v1/research/ask", json=asked).status_code == 200
    assert client.post("/api/v1/research/ask", json={"question": "q"}).status_code == 200
    assert seen == [ResearchScope(mine.id, "先给结论", web=False), ResearchScope()]


def test_web_off_removes_the_search_tool(
    credentials: ResolvedCredentials, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tools, "_server_search_available", lambda _c: True)

    def names(web: bool) -> set[str]:
        return {t.name for t in tools.available_tools(credentials=credentials, web=web)}

    assert names(web=True) - names(web=False) == {"tavily_search"}


def test_prompt_carries_instructions_and_web_choice() -> None:
    scope = ResearchScope(space_id=1, instructions="用 {表格} 对比", web=False)
    prompt = _build_user_prompt("问题", (tools.LOCAL_SEARCH_SPEC,), True, scope=scope)

    assert prompt.startswith("问题"), "问题原文必须在最前面"
    assert "用 {表格} 对比" in prompt
    assert "不搜索公开网络" in prompt
    assert "未配置联网搜索" not in prompt, "是用户关掉的，不是没配好"

    plain = _build_user_prompt("问题", (tools.TAVILY_SEARCH_SPEC,), True)
    assert "研究要求" not in plain and "不搜索公开网络" not in plain


@pytest.mark.parametrize("outcome", ["正常", "崩溃", "空间途中被删"])
async def test_run_agent_applies_scope_and_files_the_report(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, outcome: str
) -> None:
    """要求进了提示、联网工具没给模型、报告归入空间；途中删掉空间不能连累报告落盘。"""
    user = await _user(db_session, "run@space.test")
    space = await _space(db_session, user, instructions="先给结论")
    calls: list[tuple[str, set[str]]] = []

    async def _fake_turn(
        client: Any, messages: list[dict[str, Any]], specs: Any, *_args: Any
    ) -> AsyncIterator[agent_mod.TurnChunk]:
        calls.append((messages[0]["content"], {t.name for t in specs}))
        if outcome == "空间途中被删":
            await db_session.delete(space)
            await db_session.commit()
        result = agent_mod.TurnResult(
            text="答案。",
            tool_calls=[],
            content=[],
            stop_reason="end_turn",
            input_tokens=1,
            output_tokens=1,
        )
        for chunk in turn_chunks(result):
            yield chunk
        if outcome == "崩溃":
            raise RuntimeError("中途断开")

    monkeypatch.setattr(agent_mod, "get_anthropic_client", lambda *_: object())
    monkeypatch.setattr(agent_mod, "_run_turn", _fake_turn)
    monkeypatch.setattr(tools, "_server_search_available", lambda _c: True)
    scope = ResearchScope(space.id, space.instructions, web=False)
    events = [
        e async for e in agent_mod.run_agent("问题", user_id=user.id, db=db_session, scope=scope)
    ]

    prompt, names = calls[0]
    assert "先给结论" in prompt
    assert "tavily_search" not in names
    done = next(e for e in events if isinstance(e, DoneEvent))
    saved = await db_session.get(Report, done.report_id)
    assert saved is not None
    assert saved.space_id == (None if outcome == "空间途中被删" else scope.space_id)
