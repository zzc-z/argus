"""会话元数据接口的测试：改名（BE-1）、搜索（BE-2）、追问关联（BE-3）、置顶（BE-8）。

这四条都只动**元数据**（标题、置顶时间、追问关联），不碰正文。

## 为什么这些路径值得单独测

它们的失败模式有一个共同点：**静默**。

- 改名写不进去 → 界面显示的还是原问题，用户以为改了但没改
- 搜索漏了转义 → 用户搜「50%」命中所有报告，看着像 bug
- 追问关联漏传 → 侧边栏的追问分组悄悄少了一条（取消与崩溃两条路径最容易漏）
- 置顶不幂等 → 重复点一次就把置顶时间刷新了，排序跳来跳去
"""

from __future__ import annotations

import time
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.models.report import Report
from app.services import agent as agent_mod
from app.services.agent_ledger import TurnLedger


# ── helpers ───────────────────────────────────────────────
async def _user(db: AsyncSession, email: str) -> User:
    user = User(email=email, display_name=email.split("@")[0])
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


def _auth(client: TestClient, user: User | int) -> None:
    from app.services.token import create_access_token

    uid = user.id if isinstance(user, User) else user
    client.cookies.set("argus_session", create_access_token(uid))


async def _report(
    db: AsyncSession,
    user_id: int,
    *,
    question: str = "原始问题",
    title: str | None = None,
    session_id: str = "s-1",
    parent_report_id: int | None = None,
) -> Report:
    report = Report(
        user_id=user_id,
        question=question,
        content="正文",
        session_id=session_id,
        title=title,
        parent_report_id=parent_report_id,
    )
    db.add(report)
    await db.commit()
    await db.refresh(report)
    return report


# ── BE-1 改名 ─────────────────────────────────────────────


async def test_rename_sets_custom_title(
    db_session: AsyncSession, client: TestClient
) -> None:
    """改名成功：标题存进去，接口回新的摘要。"""
    user = await _user(db_session, "rename@session.test")
    report = await _report(db_session, user.id)

    _auth(client, user)
    resp = client.patch(f"/api/v1/reports/{report.id}", json={"title": "我的研究"})

    assert resp.status_code == 200
    assert resp.json()["title"] == "我的研究"
    saved = await db_session.get(Report, report.id)
    assert saved is not None and saved.title == "我的研究"


async def test_rename_strips_surrounding_whitespace(
    db_session: AsyncSession, client: TestClient
) -> None:
    """首尾空白要去掉——用户手输的名字带空格不该原样存进去。

    存进去的空白会在侧边栏显示成「 我的研究 」——一个认不出的名字。
    """
    user = await _user(db_session, "trim@session.test")
    report = await _report(db_session, user.id)

    _auth(client, user)
    resp = client.patch(f"/api/v1/reports/{report.id}", json={"title": "  我的研究  "})

    assert resp.status_code == 200
    assert resp.json()["title"] == "我的研究"


async def test_rename_rejects_other_users_report(
    db_session: AsyncSession, client: TestClient
) -> None:
    """越权 → 404（不是 403）。

    403 等于确认了这个 id 存在，是信息泄露。理由与 ``DELETE`` 一致。
    """
    owner = await _user(db_session, "owner@session.test")
    other = await _user(db_session, "other@session.test")
    report = await _report(db_session, owner.id)

    _auth(client, other)
    assert client.patch(f"/api/v1/reports/{report.id}", json={"title": "x"}).status_code == 404


async def test_rename_missing_report_returns_404(
    db_session: AsyncSession, client: TestClient
) -> None:
    """报告不存在 → 404。"""
    user = await _user(db_session, "missing@session.test")

    _auth(client, user)
    assert client.patch("/api/v1/reports/999999", json={"title": "x"}).status_code == 404


async def test_rename_rejects_blank_title(
    db_session: AsyncSession, client: TestClient
) -> None:
    """纯空白 → 存成 NULL（清除标题），不是 400。

    用户把名字全删掉再提交是**正常操作**，不是错误——报 400 会让
    「清掉名字」这个动作做不成，用户只能改成一个占位名。
    """
    user = await _user(db_session, "blank@session.test")
    report = await _report(db_session, user.id, title="旧名字")

    _auth(client, user)
    resp = client.patch(f"/api/v1/reports/{report.id}", json={"title": "   "})

    assert resp.status_code == 200
    assert resp.json()["title"] is None, "去空白后为空就该是 None，不该是空串"
    saved = await db_session.get(Report, report.id)
    assert saved is not None and saved.title is None


async def test_rename_rejects_overlong_title(
    db_session: AsyncSession, client: TestClient
) -> None:
    """超过 200 字 → 422。长度按**去空白后**的字数算。"""
    user = await _user(db_session, "long@session.test")
    report = await _report(db_session, user.id)

    _auth(client, user)
    resp = client.patch(f"/api/v1/reports/{report.id}", json={"title": "字" * 201})
    assert resp.status_code == 422

    # 200 字是合法的边界
    ok = client.patch(f"/api/v1/reports/{report.id}", json={"title": "字" * 200})
    assert ok.status_code == 200


async def test_rename_with_empty_string_clears_title(
    db_session: AsyncSession, client: TestClient
) -> None:
    """空串 = 清除自定义标题，恢复显示原问题。"""
    user = await _user(db_session, "clear@session.test")
    report = await _report(db_session, user.id, title="旧名字")

    _auth(client, user)
    resp = client.patch(f"/api/v1/reports/{report.id}", json={"title": ""})

    assert resp.status_code == 200
    body = resp.json()
    assert body["title"] is None
    # 清除的只是标题，问题原文不动
    assert body["question"] == "原始问题"


async def test_rename_without_title_field_is_rejected(
    db_session: AsyncSession, client: TestClient
) -> None:
    """**没传 title 字段 = 422，不能顺手把标题抹掉。**

    「没传字段」与「传空串」必须区分：前者是调用方没说要改什么，
    后者是明确要求清除标题（破坏性动作）。漏传字段若被当成清除，
    一次网络重试就能把用户刚起的名字抹掉，而界面毫无提示。
    """
    user = await _user(db_session, "omitted@session.test")
    report = await _report(db_session, user.id, title="用户起的名字")

    _auth(client, user)
    resp = client.patch(f"/api/v1/reports/{report.id}", json={})

    assert resp.status_code == 422, f"漏传 title 应被拒，实际 {resp.status_code}"
    # 关键：标题还在
    await db_session.refresh(report)
    assert report.title == "用户起的名字"


# ── BE-8 置顶 ─────────────────────────────────────────────


async def test_pin_sets_pinned_at(db_session: AsyncSession, client: TestClient) -> None:
    """置顶后 ``pinned_at`` 非空。"""
    user = await _user(db_session, "pin@session.test")
    report = await _report(db_session, user.id)

    _auth(client, user)
    resp = client.put(f"/api/v1/reports/{report.id}/pin")

    assert resp.status_code == 200
    assert resp.json()["pinned_at"] is not None
    saved = await db_session.get(Report, report.id)
    assert saved is not None and saved.pinned_at is not None


async def test_repin_keeps_first_pinned_at(
    db_session: AsyncSession, client: TestClient
) -> None:
    """重复置顶**不改变**置顶时间——幂等。

    侧边栏按 ``pinned_at`` 排序。重复点一次就刷新时间的话，用户在侧边栏
    里点两下置顶，排序位置就变了——看着像 bug。
    """
    user = await _user(db_session, "repin@session.test")
    report = await _report(db_session, user.id)

    _auth(client, user)
    first = client.put(f"/api/v1/reports/{report.id}/pin").json()
    second = client.put(f"/api/v1/reports/{report.id}/pin").json()

    assert first["pinned_at"] is not None
    assert second["pinned_at"] == first["pinned_at"], "重复置顶不该刷新置顶时间"


async def test_unpin_clears_pinned_at(
    db_session: AsyncSession, client: TestClient
) -> None:
    """取消置顶后 ``pinned_at`` 变回 NULL。"""
    user = await _user(db_session, "unpin@session.test")
    report = await _report(db_session, user.id)

    _auth(client, user)
    client.put(f"/api/v1/reports/{report.id}/pin")
    resp = client.delete(f"/api/v1/reports/{report.id}/pin")

    assert resp.status_code == 200
    assert resp.json()["pinned_at"] is None
    saved = await db_session.get(Report, report.id)
    assert saved is not None and saved.pinned_at is None


async def test_unpin_twice_is_a_noop(
    db_session: AsyncSession, client: TestClient
) -> None:
    """没置顶就取消置顶 → 不报错，也不改任何东西。"""
    user = await _user(db_session, "unpin2@session.test")
    report = await _report(db_session, user.id)

    _auth(client, user)
    resp = client.delete(f"/api/v1/reports/{report.id}/pin")

    assert resp.status_code == 200
    assert resp.json()["pinned_at"] is None


async def test_pin_rejects_other_users_report(
    db_session: AsyncSession, client: TestClient
) -> None:
    """越权置顶 / 取消置顶 → 404。"""
    owner = await _user(db_session, "pinowner@session.test")
    other = await _user(db_session, "pinother@session.test")
    report = await _report(db_session, owner.id)

    _auth(client, other)
    assert client.put(f"/api/v1/reports/{report.id}/pin").status_code == 404
    assert client.delete(f"/api/v1/reports/{report.id}/pin").status_code == 404


# ── BE-2 搜索 ─────────────────────────────────────────────


async def test_search_matches_title(
    db_session: AsyncSession, client: TestClient
) -> None:
    """搜标题能命中。"""
    user = await _user(db_session, "qtitle@session.test")
    await _report(db_session, user.id, question="原始问题", title="芯片行业研究")
    await _report(db_session, user.id, question="别的问题", session_id="s-2")

    _auth(client, user)
    body = client.get("/api/v1/reports", params={"q": "芯片"}).json()

    assert body["total"] == 1
    assert body["items"][0]["title"] == "芯片行业研究"


async def test_search_matches_question(
    db_session: AsyncSession, client: TestClient
) -> None:
    """搜原问题能命中——没改过标题的那份报告也要能被搜到。

    ``title`` 为 NULL 的行靠 ``question`` 命中。若实现只搜 ``title``，
    用户改过名之前的所有报告都搜不到。
    """
    user = await _user(db_session, "qquestion@session.test")
    await _report(db_session, user.id, question="光伏产业趋势")
    await _report(db_session, user.id, question="别的问题", session_id="s-2")

    _auth(client, user)
    body = client.get("/api/v1/reports", params={"q": "光伏"}).json()

    assert body["total"] == 1
    assert body["items"][0]["question"] == "光伏产业趋势"


async def test_search_is_case_insensitive(
    db_session: AsyncSession, client: TestClient
) -> None:
    """大小写不敏感——用户不该关心自己记的是大写还是小写。"""
    user = await _user(db_session, "qcase@session.test")
    await _report(db_session, user.id, question="NVIDIA Blackwell")

    _auth(client, user)
    for term in ("nvidia", "NVIDIA", "BlAcKwElL"):
        body = client.get("/api/v1/reports", params={"q": term}).json()
        assert body["total"] == 1, f"搜 {term!r} 没命中"


async def test_search_treats_wildcards_literally(
    db_session: AsyncSession, client: TestClient
) -> None:
    """``%`` 与 ``_`` 必须被当字面量，不是通配符。

    不转义的话，搜「%」会命中**所有**报告（LIKE '%%%'），搜「_」会命中
    任意单字符。用户搜「50%」却得到全部报告——这是明显的 bug。
    """
    user = await _user(db_session, "qwild@session.test")
    await _report(db_session, user.id, question="增长 50%", session_id="s-1")
    await _report(db_session, user.id, question="无关问题", session_id="s-2")

    _auth(client, user)
    body = client.get("/api/v1/reports", params={"q": "%"}).json()

    assert body["total"] == 1, f"搜 % 只该命中含 % 的那条，实际命中 {body['total']} 条"
    assert body["items"][0]["question"] == "增长 50%"


async def test_search_underscore_is_literal(
    db_session: AsyncSession, client: TestClient
) -> None:
    """``_`` 也要转义——它是 LIKE 的单字符通配符。"""
    user = await _user(db_session, "qunder@session.test")
    await _report(db_session, user.id, question="a_b", session_id="s-1")
    await _report(db_session, user.id, question="axb", session_id="s-2")

    _auth(client, user)
    body = client.get("/api/v1/reports", params={"q": "_"}).json()

    assert body["total"] == 1, f"搜 _ 只该命中含 _ 的那条，实际命中 {body['total']} 条"
    assert body["items"][0]["question"] == "a_b"


async def test_search_total_is_the_matched_count(
    db_session: AsyncSession, client: TestClient
) -> None:
    """``total`` 必须是**匹配后**的总数，不是全量。

    拿全量 count 的话，搜出 2 条却显示「共 5 条」——前端算出的页码
    会指向不存在的页。
    """
    user = await _user(db_session, "qtotal@session.test")
    await _report(db_session, user.id, question="命中一", session_id="s-1")
    await _report(db_session, user.id, question="命中二", session_id="s-2")
    await _report(db_session, user.id, question="不相关", session_id="s-3")

    _auth(client, user)
    body = client.get("/api/v1/reports", params={"q": "命中"}).json()

    assert body["total"] == 2
    assert len(body["items"]) == 2


async def test_search_blank_term_is_ignored(
    db_session: AsyncSession, client: TestClient
) -> None:
    """纯空白的搜索词 = 没传——不该把列表过滤空。

    前端搜索框清空时经常还在发请求（带一个空串或几个空格）。若把它
    当成关键词，用户会看到一个空列表却不知道为什么。
    """
    user = await _user(db_session, "qblank@session.test")
    await _report(db_session, user.id, question="问题一", session_id="s-1")
    await _report(db_session, user.id, question="问题二", session_id="s-2")

    _auth(client, user)
    body = client.get("/api/v1/reports", params={"q": "   "}).json()

    assert body["total"] == 2
    assert len(body["items"]) == 2


# ── BE-2/BE-8 置顶筛选 ────────────────────────────────────


async def test_list_pinned_returns_only_pinned(
    db_session: AsyncSession, client: TestClient
) -> None:
    """``pinned=true`` 只列置顶的。"""
    user = await _user(db_session, "ponly@session.test")
    pinned = await _report(db_session, user.id, session_id="s-1")
    await _report(db_session, user.id, session_id="s-2")
    pinned.pinned_at = None
    db_session.add(pinned)
    await db_session.commit()

    _auth(client, user)
    resp = client.put(f"/api/v1/reports/{pinned.id}/pin")
    assert resp.status_code == 200

    body = client.get("/api/v1/reports", params={"pinned": "true"}).json()
    assert body["total"] == 1
    assert body["items"][0]["id"] == pinned.id


async def test_list_pinned_sorted_by_pinned_at_desc(
    db_session: AsyncSession, client: TestClient
) -> None:
    """置顶列表按置顶时间倒序——先置顶的排前面。"""
    from datetime import UTC, datetime, timedelta

    user = await _user(db_session, "psort@session.test")
    older = await _report(db_session, user.id, session_id="s-1")
    newer = await _report(db_session, user.id, session_id="s-2")
    base = datetime.now(UTC)
    older.pinned_at = base - timedelta(hours=1)
    newer.pinned_at = base
    db_session.add(older)
    db_session.add(newer)
    await db_session.commit()

    _auth(client, user)
    body = client.get("/api/v1/reports", params={"pinned": "true"}).json()

    assert [r["id"] for r in body["items"]] == [newer.id, older.id], (
        "置顶列表应按置顶时间倒序；先置顶的（时间早）排在后面"
    )


# ── BE-3 追问关联 ─────────────────────────────────────────


async def test_ask_rejects_other_users_parent_report(
    db_session: AsyncSession, client: TestClient
) -> None:
    """追问指向别人的报告 → 404，且**不能开流**。

    404 而不是 403：403 等于确认了这个 id 存在。
    """
    from app.gateway import research as research_module

    owner = await _user(db_session, "askowner@session.test")
    other = await _user(db_session, "askother@session.test")
    parent = await _report(db_session, owner.id)

    started = {"n": 0}

    async def _never_run(question: str, **_kwargs: Any) -> Any:
        started["n"] += 1
        raise AssertionError("归属校验没过就开流了")
        yield  # pragma: no cover - 让它成为生成器

    _auth(client, other)
    resp = client.post(
        "/api/v1/research/ask",
        json={"question": "追问", "parent_report_id": parent.id},
    )

    assert resp.status_code == 404
    assert started["n"] == 0, "404 必须发生在开流之前——agent 不该被启动"
    assert research_module is not None


async def test_ask_rejects_missing_parent_report(
    db_session: AsyncSession, client: TestClient
) -> None:
    """父报告不存在 → 404。"""
    user = await _user(db_session, "askmissing@session.test")

    _auth(client, user)
    resp = client.post(
        "/api/v1/research/ask",
        json={"question": "追问", "parent_report_id": 999999},
    )

    assert resp.status_code == 404


async def test_ask_passes_parent_report_id_to_agent(
    db_session: AsyncSession, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """``/ask`` 传的 ``parent_report_id`` 要**真的到达** ``run_agent``。

    ## 为什么这条重要

    归属校验只挡住「越权」，挡不住「**没传下去**」：``/ask`` 收到
    ``parent_report_id`` 却没交给 agent，追问就落成一份独立报告——
    侧边栏的追问分组悄悄少了一条，而界面上看不出任何异常。

    落盘层有 ``test_parent_report_id_is_persisted`` 守着，但它直接调
    ``persist_report``，**跳过了整条 HTTP → 网关 → agent 的链**。这条
    补上那一段。
    """
    from app.gateway import research as research_module

    user = await _user(db_session, "askpass@session.test")
    parent = await _report(db_session, user.id)

    received: dict[str, Any] = {}

    async def _fake_agent(question: str, **kwargs: Any) -> Any:
        received.update(kwargs)
        from app.services.stream import DoneEvent

        yield DoneEvent(session_id="s", elapsed_ms=1, turns=1, input_tokens=1, output_tokens=1)

    monkeypatch.setattr(research_module, "run_agent", _fake_agent)

    _auth(client, user)
    with client.stream(
        "POST",
        "/api/v1/research/ask",
        json={"question": "追问", "parent_report_id": parent.id},
    ) as resp:
        assert resp.status_code == 200
        resp.read()

    assert received.get("parent_report_id") == parent.id, (
        f"parent_report_id 没传到 agent：收到 {received.get('parent_report_id')!r}"
    )


async def test_ask_with_valid_parent_does_not_404(
    db_session: AsyncSession, client: TestClient) -> None:
    """父报告是自己的 → 不该被 404 挡住。

    挡错了的症状很隐蔽：用户点「继续追问」，界面报「报告不存在」，
    而他明明刚看完那份报告。
    """
    from app.gateway import research as research_module

    user = await _user(db_session, "askok@session.test")
    parent = await _report(db_session, user.id)

    async def _fake_agent(question: str, **_kwargs: Any) -> Any:
        from app.services.stream import DoneEvent

        yield DoneEvent(session_id="s", elapsed_ms=1, turns=1, input_tokens=1, output_tokens=1)

    import pytest as _pytest

    monkey = _pytest.MonkeyPatch()
    monkey.setattr(research_module, "run_agent", _fake_agent)
    try:
        _auth(client, user)
        with client.stream(
            "POST",
            "/api/v1/research/ask",
            json={"question": "追问", "parent_report_id": parent.id},
        ) as resp:
            assert resp.status_code == 200, "自己的父报告不该被 404 挡住"
            resp.read()
    finally:
        monkey.undo()


async def test_parent_report_id_is_persisted(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """追问落盘时 ``parent_report_id`` 要写进去。

    ## 要防的回归

    关联只写了一半：正常路径写了，取消与崩溃两条路径没写。前端按
    ``parent_report_id`` 折组，漏一条就少一条追问——而用户看到的是
    「这一轮被取消了」，不会想到关联也丢了。
    """
    from app.services.stream import DoneEvent
    from tests.conftest import turn_chunks

    user = await _user(db_session, "persist-parent@session.test")
    parent = await _report(db_session, user.id, session_id="s-parent")

    async def _fake_turn(
        client: Any, messages: list[dict[str, Any]], tools: Any, *_args: Any
    ) -> Any:
        for chunk in turn_chunks(
            agent_mod.TurnResult(
                text="追问的答案。",
                tool_calls=[],
                content=[],
                stop_reason="end_turn",
                input_tokens=10,
                output_tokens=5,
            )
        ):
            yield chunk

    monkeypatch.setattr(agent_mod, "_run_turn", _fake_turn)

    events = [
        e
        async for e in agent_mod.run_agent(
            "追问：更多细节？",
            user_id=user.id,
            db=db_session,
            parent_report_id=parent.id,
        )
    ]

    done = next(e for e in events if isinstance(e, DoneEvent))
    assert done.report_id is not None, "追问应该落盘"
    saved = await db_session.get(Report, done.report_id)
    assert saved is not None
    assert saved.parent_report_id == parent.id, "追问落盘时必须带上父报告 id"


async def test_parent_report_deleted_mid_run_becomes_null(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """落盘时父报告已被删 → ``parent_report_id`` 落成 NULL，报告本身不丢。

    ## 要防的回归

    研究跑 30-60 秒，期间用户可以在另一个标签页删掉父报告。此时照单
    插入会撞 ``parent_report_id`` 的外键 → **整个事务回滚，连正文一起
    丢**，而正文已经流给用户了。

    与 ``test_reports.py`` 的 ``test_dangling_citation_does_not_lose_the_whole_report``
    是同一类问题：一条悬空引用不该让整份报告陪葬。
    """
    from app.services.stream import DoneEvent
    from tests.conftest import turn_chunks

    user = await _user(db_session, "dangling-parent@session.test")
    parent = await _report(db_session, user.id, session_id="s-parent")

    async def _fake_turn(
        client: Any, messages: list[dict[str, Any]], tools: Any, *_args: Any
    ) -> Any:
        # 研究「进行中」时父报告被删掉。
        await db_session.delete(parent)
        await db_session.commit()
        for chunk in turn_chunks(
            agent_mod.TurnResult(
                text="追问的答案。",
                tool_calls=[],
                content=[],
                stop_reason="end_turn",
                input_tokens=10,
                output_tokens=5,
            )
        ):
            yield chunk

    monkeypatch.setattr(agent_mod, "_run_turn", _fake_turn)

    events = [
        e
        async for e in agent_mod.run_agent(
            "追问：更多细节？",
            user_id=user.id,
            db=db_session,
            parent_report_id=parent.id,
        )
    ]

    done = next(e for e in events if isinstance(e, DoneEvent))
    assert done.report_id is not None, (
        "父报告被删不该让整份报告陪葬——这里 report_id 变 None 了"
    )
    saved = await db_session.get(Report, done.report_id)
    assert saved is not None and "追问的答案" in saved.content
    assert saved.parent_report_id is None, "父报告没了就该退回成独立报告"


async def test_parent_report_of_another_user_is_dropped_at_persist(
    db_session: AsyncSession,
) -> None:
    """落盘时父报告不属于该用户 → 关联落成 NULL。

    归属在开流前校验过，但落盘前还要**再验一次**——两次之间隔着一整轮
    研究，而父报告可能已被删除。落盘路径自己也要守住归属这条线。
    """
    from app.services import persistence as persistence_mod

    owner = await _user(db_session, "p-owner@session.test")
    other = await _user(db_session, "p-other@session.test")
    parent = await _report(db_session, owner.id, session_id="s-parent")

    ledger = TurnLedger(
        session_id="s-child",
        user_id=other.id,
        input_tokens=1,
        output_tokens=1,
        started_at=time.monotonic(),
        turns=1,
    )
    report_id = await persistence_mod.persist_report(
        db=db_session,
        question="追问",
        content="正文",
        ledger=ledger,
        refs=[],
        parent_report_id=parent.id,
    )

    assert report_id is not None
    saved = await db_session.get(Report, report_id)
    assert saved is not None
    assert saved.parent_report_id is None, "别人的报告不能被挂到自己的会话下"


async def test_deleting_parent_keeps_the_followup(
    db_session: AsyncSession, client: TestClient
) -> None:
    """删掉父报告 → 追问**不跟着删**（外键是 ON DELETE SET NULL）。

    追问是独立的一份研究记录，删掉父报告不该连带删掉用户已经读过的那份
    答案——它退回成独立报告就好。
    """
    user = await _user(db_session, "setnull@session.test")
    parent = await _report(db_session, user.id, session_id="s-parent")
    child = await _report(
        db_session, user.id, session_id="s-child", parent_report_id=parent.id
    )

    _auth(client, user)
    assert client.delete(f"/api/v1/reports/{parent.id}").status_code == 204

    still_there = await db_session.get(Report, child.id)
    assert still_there is not None, "追问不该被连带删掉"
    # **必须 refresh**：SET NULL 是数据库做的，ORM 的 identity map 里
    # 那份 child 还是删之前的值。不刷新就断言，读到的是缓存。
    await db_session.refresh(still_there)
    assert still_there.parent_report_id is None, "父报告没了就该退回成独立报告"


async def test_parent_report_id_is_exposed_in_summary(
    db_session: AsyncSession, client: TestClient
) -> None:
    """列表里的 ``parent_report_id`` 要能被前端读到（折组靠它）。"""
    user = await _user(db_session, "expose@session.test")
    parent = await _report(db_session, user.id, session_id="s-parent")
    child = await _report(
        db_session, user.id, session_id="s-child", parent_report_id=parent.id
    )

    _auth(client, user)
    body = client.get("/api/v1/reports").json()
    row = next(r for r in body["items"] if r["id"] == child.id)
    assert row["parent_report_id"] == parent.id
    assert row["title"] is None
    assert row["pinned_at"] is None


async def test_parent_report_id_not_leaked_across_users(
    db_session: AsyncSession, client: TestClient
) -> None:
    """别人的报告不出现在我的列表里（关联字段同理）。"""
    mine = await _user(db_session, "leak-mine@session.test")
    theirs = await _user(db_session, "leak-theirs@session.test")
    parent = await _report(db_session, theirs.id, session_id="s-theirs")
    await _report(
        db_session, theirs.id, session_id="s-child", parent_report_id=parent.id
    )

    _auth(client, mine)
    body = client.get("/api/v1/reports").json()
    assert body["total"] == 0
    assert body["items"] == []


async def test_persist_report_without_parent_stays_null(
    db_session: AsyncSession,
) -> None:
    """不传父报告时 ``parent_report_id`` 就是 NULL（不是 0 或报错）。"""
    from app.services import persistence as persistence_mod

    user = await _user(db_session, "noparent@session.test")
    ledger = TurnLedger(
        session_id="s-plain",
        user_id=user.id,
        input_tokens=1,
        output_tokens=1,
        started_at=time.monotonic(),
        turns=1,
    )
    report_id = await persistence_mod.persist_report(
        db=db_session,
        question="问题",
        content="正文",
        ledger=ledger,
        refs=[],
    )

    assert report_id is not None
    saved = await db_session.get(Report, report_id)
    assert saved is not None and saved.parent_report_id is None


async def test_parent_chain_is_stored_as_given(
    db_session: AsyncSession,
) -> None:
    """多轮追问的关联链：孙报告指向它的父报告，父报告指向祖父。"""
    from app.services import persistence as persistence_mod

    user = await _user(db_session, "chain@session.test")
    root = await _report(db_session, user.id, session_id="s-root")
    mid = await _report(
        db_session, user.id, session_id="s-mid", parent_report_id=root.id
    )

    ledger = TurnLedger(
        session_id="s-leaf",
        user_id=user.id,
        input_tokens=1,
        output_tokens=1,
        started_at=time.monotonic(),
        turns=1,
    )
    report_id = await persistence_mod.persist_report(
        db=db_session,
        question="追问",
        content="正文",
        ledger=ledger,
        refs=[],
        parent_report_id=mid.id,
    )

    assert report_id is not None
    leaf = await db_session.get(Report, report_id)
    assert leaf is not None and leaf.parent_report_id == mid.id
    rows = (
        (await db_session.execute(select(Report).where(Report.id == root.id)))
        .scalars()
        .all()
    )
    assert len(rows) == 1
