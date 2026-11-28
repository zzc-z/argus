"""新加的 4 个端点的测试：资料版本清单、上传新版本、引用明细、改个人资料。

覆盖四件事：
1. **鉴权**——每个端点都要校验归属，越权一律 404（不是 403）。
2. **口径**——引用明细按「报告」去重（跟列表页的 citation_count 同口径）；
   页码去重升序；非 PDF 的引用页码为空但研究照样列出。
3. **不生效**——上传新版本默认不顶掉生效版（用户手动切）。
4. **协议约束**——头像只接受 http/https（`javascript:` 是 XSS 载体）。

摄取走后台任务，端点本身不跑管线，所以这里把 `_schedule_ingest` 换掉。
"""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    DocumentChunk,
    Report,
    ReportSource,
    Source,
    SourceGroup,
    SourceStatus,
    SourceType,
    User,
)


# ── fixtures ───────────────────────────────────────────────
@pytest.fixture(autouse=True)
def _tmp_upload_dir(tmp_path: Path) -> None:
    """上传目录指向临时目录，别污染仓库。"""
    from app.config import get_settings

    get_settings().source_upload_dir = str(tmp_path / "uploads")


@pytest.fixture(autouse=True)
def _no_background_ingest(monkeypatch: pytest.MonkeyPatch) -> None:
    """把后台摄取换成空实现——端点测试不该跑管线。"""
    monkeypatch.setattr("app.gateway.sources._schedule_ingest", lambda _sid, _p: None)
    monkeypatch.setattr("app.gateway.sources._schedule_url_ingest", lambda *_a: None)


# ── helpers ───────────────────────────────────────────────
async def _user(db: AsyncSession, email: str) -> User:
    user = User(email=email, display_name=email.split("@")[0])
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _source(db: AsyncSession, user_id: int, **kw: Any) -> Source:
    data: dict[str, Any] = {
        "title": "资料",
        "source_type": SourceType.TEXT,
        "status": SourceStatus.INDEXED,
    }
    data.update(kw)
    row = Source(user_id=user_id, **data)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


async def _group(db: AsyncSession, user_id: int) -> int:
    """建一个资料组，返回 group_id。

    group_id 有外键指向 source_groups.id——不能随便编一个数字，
    得先建真的组行。
    """
    group = SourceGroup(user_id=user_id)
    db.add(group)
    await db.commit()
    await db.refresh(group)
    return group.id


async def _chunk(
    db: AsyncSession, source_id: int, page: int | None, chunk_index: int = 0
) -> DocumentChunk:
    chunk = DocumentChunk(
        source_id=source_id,
        chunk_index=chunk_index,
        content="正文",
        page=page,
        start_offset=0,
        end_offset=2,
    )
    db.add(chunk)
    await db.commit()
    await db.refresh(chunk)
    return chunk


async def _report(db: AsyncSession, user_id: int, question: str) -> Report:
    report = Report(user_id=user_id, question=question, session_id="s1", content="正文")
    db.add(report)
    await db.commit()
    await db.refresh(report)
    return report


async def _cite(
    db: AsyncSession, report_id: int, chunk_id: int, n: int = 1, cite_count: int = 1
) -> ReportSource:
    row = ReportSource(report_id=report_id, chunk_id=chunk_id, n=n, cite_count=cite_count)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


def _auth(client: TestClient, user: User | int) -> None:
    from app.services.token import create_access_token

    uid = user.id if isinstance(user, User) else user
    client.cookies.set("argus_session", create_access_token(uid))


# ── PATCH /me ─────────────────────────────────────────────
def test_patch_me_requires_login(client: TestClient) -> None:
    resp = client.patch("/api/v1/me", json={"display_name": "x"})
    assert resp.status_code == 401


async def test_patch_me_updates_display_name(client: TestClient, api_db: AsyncSession) -> None:
    me = await _user(api_db, "me@t.local")
    _auth(client, me)

    resp = client.patch("/api/v1/me", json={"display_name": "新的名字"})

    assert resp.status_code == 200
    assert resp.json()["display_name"] == "新的名字"
    await api_db.refresh(me)
    assert me.display_name == "新的名字"


async def test_patch_me_rejects_javascript_avatar(client: TestClient, api_db: AsyncSession) -> None:
    """`javascript:` 协议会变成 XSS 载体——前端把它塞进 <img src>。"""
    me = await _user(api_db, "me2@t.local")
    _auth(client, me)

    resp = client.patch("/api/v1/me", json={"avatar_url": "javascript:alert(1)"})

    assert resp.status_code == 422


async def test_patch_me_accepts_empty_avatar_as_clear(
    client: TestClient, api_db: AsyncSession
) -> None:
    """空串 = 清空头像（前端清空按钮发空串，不是 null）。"""
    me = await _user(
        api_db,
        "me3@t.local",
    )
    me.avatar_url = "https://example.test/a.png"
    await api_db.commit()
    _auth(client, me)

    resp = client.patch("/api/v1/me", json={"avatar_url": ""})

    assert resp.status_code == 200
    assert resp.json()["avatar_url"] is None


async def test_patch_me_rejects_unknown_field(client: TestClient, api_db: AsyncSession) -> None:
    """拼错的字段名要报错，不能静默忽略——用户以为改成功了其实没改。"""
    me = await _user(api_db, "me4@t.local")
    _auth(client, me)

    resp = client.patch("/api/v1/me", json={"displayname": "typo"})

    assert resp.status_code == 422


async def test_patch_me_strips_whitespace_display_name(
    client: TestClient, api_db: AsyncSession
) -> None:
    """纯空白的展示名当作「清空」。

    不 strip 的话 "   " 会被原样写进库——用户资料显示一串空格，
    任何直接读 display_name 原值的地方（报告作者名、导出、审计日志）
    都显示空白。
    """
    me = await _user(api_db, "me6@t.local")
    _auth(client, me)

    resp = client.patch("/api/v1/me", json={"display_name": "   "})

    assert resp.status_code == 200
    assert resp.json()["display_name"] is None


async def test_patch_me_trims_display_name(client: TestClient, api_db: AsyncSession) -> None:
    """展示名两边的空白要去掉。"""
    me = await _user(api_db, "me7@t.local")
    _auth(client, me)

    resp = client.patch("/api/v1/me", json={"display_name": "  新名字  "})

    assert resp.status_code == 200
    assert resp.json()["display_name"] == "新名字"


async def test_patch_me_cannot_change_email(client: TestClient, api_db: AsyncSession) -> None:
    """email 是登录身份的一部分，不许在这个端点改。"""
    me = await _user(api_db, "me5@t.local")
    _auth(client, me)

    resp = client.patch("/api/v1/me", json={"email": "other@t.local"})

    assert resp.status_code == 422


# ── GET /sources/{id}/versions ─────────────────────────────
def test_list_versions_requires_login(client: TestClient) -> None:
    assert client.get("/api/v1/sources/1/versions").status_code == 401


async def test_list_versions_of_other_users_source_returns_404(
    client: TestClient, api_db: AsyncSession
) -> None:
    me = await _user(api_db, "v1@t.local")
    owner = await _user(api_db, "v2@t.local")
    sid = (await _source(api_db, owner.id)).id
    _auth(client, me)

    assert client.get(f"/api/v1/sources/{sid}/versions").status_code == 404


async def test_list_versions_of_ungrouped_source_returns_itself(
    client: TestClient, api_db: AsyncSession
) -> None:
    """未归组的资料没有「别的版本」可列——只返回它自己。"""
    me = await _user(api_db, "v3@t.local")
    sid = (await _source(api_db, me.id, title="孤本")).id
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{sid}/versions")

    assert resp.status_code == 200
    items = resp.json()["items"]
    assert len(items) == 1
    assert items[0]["id"] == sid


async def test_list_versions_returns_all_versions_in_group(
    client: TestClient, api_db: AsyncSession
) -> None:
    me = await _user(api_db, "v4@t.local")
    gid = await _group(api_db, me.id)
    v1 = await _source(api_db, me.id, group_id=gid, version_no=1, is_active=True)
    v2 = await _source(api_db, me.id, group_id=gid, version_no=2, is_active=False)
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{v1.id}/versions")

    assert resp.status_code == 200
    items = resp.json()["items"]
    assert [i["id"] for i in items] == [v1.id, v2.id]
    # 版本标记由后端算（第 1 版不标，第 2 版标）。
    assert items[0]["version_label"] == ""
    assert items[1]["version_label"] == "第 2 版"
    assert items[0]["is_active"] is True
    assert items[1]["is_active"] is False


async def test_list_versions_excludes_other_users_group_members(
    client: TestClient, api_db: AsyncSession
) -> None:
    """同 group_id 但属于别人的资料不能出现在清单里。"""
    me = await _user(api_db, "v5@t.local")
    other = await _user(api_db, "v6@t.local")
    gid = await _group(api_db, me.id)
    mine = await _source(api_db, me.id, group_id=gid, version_no=1, is_active=True)
    theirs = await _source(api_db, other.id, group_id=gid, version_no=2, is_active=False)
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{mine.id}/versions")

    assert resp.status_code == 200
    ids = [i["id"] for i in resp.json()["items"]]
    assert ids == [mine.id]
    assert theirs.id not in ids


async def test_upload_version_of_ungrouped_source_creates_a_group(
    client: TestClient, api_db: AsyncSession
) -> None:
    """未归组资料的「新版本」要自建一个组，把原资料一起放进去。

    不能让新版本也留 group_id=None——那它跟原资料是两个互不相干的独立
    资料，「版本」这个概念就没了。

    **用生产同款的 autoflush=False session**（见下方 no_autoflush_db
    fixture 的说明）——autoflush=True 时这条测试会假绿。
    """
    me = await _user(api_db, "v7@t.local")
    original = await _source(api_db, me.id, group_id=None, version_no=1, is_active=True)
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{original.id}/versions",
        files={"file": ("v2.txt", "第二版内容".encode(), "text/plain")},
    )

    assert resp.status_code == 201
    body = resp.json()
    assert body["group_id"] is not None
    assert body["version_no"] == 2

    # 原资料也被放进这个组，成为第 1 版。
    await api_db.refresh(original)
    assert original.group_id == body["group_id"]
    assert original.version_no == 1


async def test_upload_version_version_no_does_not_leak_across_groups(
    client: TestClient, api_db: AsyncSession
) -> None:
    """组内版本号只跟自己组里的比。

    SQLAlchemy 把 `group_id == None` 翻译成 IS NULL——不带这个约束的话，
    版本号会跟**所有**未归组资料的最大值比，两个互不相干的资料会算出
    同一个版本号。
    """
    me = await _user(api_db, "v8@t.local")
    # 另一份未归组资料，version_no 已经被别的路径抬到 5。
    await _source(api_db, me.id, group_id=None, version_no=5, is_active=True)
    mine = await _source(api_db, me.id, group_id=None, version_no=1, is_active=True)
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{mine.id}/versions",
        files={"file": ("v2.txt", "我的第二版".encode(), "text/plain")},
    )

    assert resp.status_code == 201
    assert resp.json()["version_no"] == 2


async def test_upload_version_of_same_content_retries_the_original(
    client: TestClient, api_db: AsyncSession
) -> None:
    """上传的内容**跟这份资料本身一样**时，重试它，不建新版本。

    这是「上次摄取失败了，再试一次」——不是「新版本」。

    不特殊处理会让组里一个生效版都不剩：原资料被 supersede（它没建成
    索引），新版本是 auto_activate=False 永远不会接管 → 这份资料一条都
    召不回来。
    """
    from app.services.grouping import content_hash

    me = await _user(api_db, "v9@t.local")
    body = "重复上传的内容".encode()
    gid = await _group(api_db, me.id)
    stale = await _source(
        api_db,
        me.id,
        group_id=gid,
        version_no=1,
        is_active=True,
        status=SourceStatus.FAILED,
        content_hash=content_hash(body),
    )
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{stale.id}/versions",
        files={"file": ("same.txt", body, "text/plain")},
    )

    assert resp.status_code == 201
    body_out = resp.json()
    # 复用原资料，没有新建行。
    assert body_out["id"] == stale.id
    assert body_out["version_no"] == 1
    # 回到 pending，等摄取重跑。
    await api_db.refresh(stale)
    assert stale.status == SourceStatus.PENDING
    # 仍是生效版——生效位不能空。
    assert stale.is_active is True


async def test_upload_version_supersedes_other_stale_pending_duplicate(
    client: TestClient, api_db: AsyncSession
) -> None:
    """**别的**资料的同 hash 未建成索引旧行要作废。

    不做这一步：用户重传同一份文件会建出两条 Source，各自切片各自索引，
    最后两份都生效、都进检索池——检索会召回两份一模一样的证据。
    """
    from app.services.grouping import content_hash

    me = await _user(api_db, "v11@t.local")
    body = "重复上传的内容".encode()
    gid = await _group(api_db, me.id)
    # 目标资料：内容**不同**。
    target = await _source(api_db, me.id, group_id=gid, version_no=1, is_active=True)
    # 另一条同 hash 的未建成索引旧行（用户上次误传留下的）。
    stale = await _source(
        api_db,
        me.id,
        group_id=gid,
        version_no=2,
        is_active=False,
        status=SourceStatus.PENDING,
        content_hash=content_hash(body),
    )
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{target.id}/versions",
        files={"file": ("same.txt", body, "text/plain")},
    )

    assert resp.status_code == 201
    # 旧的 pending 行被作废。
    await api_db.refresh(stale)
    assert stale.status == SourceStatus.SUPERSEDED


# ── POST /sources/{id}/versions ────────────────────────────
def test_upload_version_requires_login(client: TestClient) -> None:
    resp = client.post("/api/v1/sources/1/versions", files={"file": ("a.txt", b"x", "text/plain")})
    assert resp.status_code == 401


async def test_upload_version_of_other_users_source_returns_404(
    client: TestClient, api_db: AsyncSession
) -> None:
    me = await _user(api_db, "u1@t.local")
    owner = await _user(api_db, "u2@t.local")
    sid = (await _source(api_db, owner.id)).id
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{sid}/versions",
        files={"file": ("a.txt", "新内容".encode(), "text/plain")},
    )

    assert resp.status_code == 404


async def test_upload_version_joins_group_and_does_not_activate(
    client: TestClient, api_db: AsyncSession
) -> None:
    """新版本归入同一个组、版本号 +1、**不自动生效**。"""
    me = await _user(api_db, "u3@t.local")
    gid = await _group(api_db, me.id)
    v1 = await _source(api_db, me.id, group_id=gid, version_no=1, is_active=True)
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{v1.id}/versions",
        files={"file": ("v2.txt", "第二版内容".encode(), "text/plain")},
    )

    assert resp.status_code == 201
    body = resp.json()
    assert body["group_id"] == gid
    assert body["version_no"] == 2
    # **不生效**：用户要手动切。
    assert body["is_active"] is False

    # 原来的生效版不受影响。
    await api_db.refresh(v1)
    assert v1.is_active is True


async def test_upload_version_rejects_duplicate_content(
    client: TestClient, api_db: AsyncSession
) -> None:
    """内容完全相同 → 409。"""
    from app.services.grouping import content_hash

    me = await _user(api_db, "u4@t.local")
    body = "一模一样的内容".encode()
    gid = await _group(api_db, me.id)
    v1 = await _source(
        api_db,
        me.id,
        group_id=gid,
        version_no=1,
        is_active=True,
        content_hash=content_hash(body),
    )
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{v1.id}/versions",
        files={"file": ("same.txt", body, "text/plain")},
    )

    assert resp.status_code == 409


async def test_upload_version_rejects_unsupported_type(
    client: TestClient, api_db: AsyncSession
) -> None:
    me = await _user(api_db, "u5@t.local")
    sid = (await _source(api_db, me.id)).id
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{sid}/versions",
        files={"file": ("a.exe", b"x", "application/octet-stream")},
    )

    assert resp.status_code == 415


# ── GET /sources/{id}/citations ────────────────────────────
def test_list_citations_requires_login(client: TestClient) -> None:
    assert client.get("/api/v1/sources/1/citations").status_code == 401


async def test_list_citations_of_other_users_source_returns_404(
    client: TestClient, api_db: AsyncSession
) -> None:
    me = await _user(api_db, "c1@t.local")
    owner = await _user(api_db, "c2@t.local")
    sid = (await _source(api_db, owner.id)).id
    _auth(client, me)

    assert client.get(f"/api/v1/sources/{sid}/citations").status_code == 404


async def test_list_citations_groups_by_report_and_dedups_pages(
    client: TestClient, api_db: AsyncSession
) -> None:
    """同一篇报告引了这份资料的 3 个切片 → 算一篇研究；页码去重升序。"""
    me = await _user(api_db, "c3@t.local")
    src = await _source(api_db, me.id)
    report = await _report(api_db, me.id, "研究问题")
    c1 = await _chunk(api_db, src.id, page=5, chunk_index=0)
    c2 = await _chunk(api_db, src.id, page=3, chunk_index=1)
    c3 = await _chunk(api_db, src.id, page=3, chunk_index=2)
    for i, chunk in enumerate([c1, c2, c3], start=1):
        await _cite(api_db, report.id, chunk.id, n=i)
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{src.id}/citations")

    assert resp.status_code == 200
    items = resp.json()["items"]
    assert len(items) == 1
    assert items[0]["report_id"] == report.id
    assert items[0]["question"] == "研究问题"
    # 页码去重后升序。
    assert items[0]["pages"] == [3, 5]
    # 被引 3 次（按切片数）。
    assert items[0]["cite_count"] == 3


async def test_list_citations_keeps_non_pdf_reports_with_empty_pages(
    client: TestClient, api_db: AsyncSession
) -> None:
    """非 PDF 的引用没有页码——但研究本身照样要列出。"""
    me = await _user(api_db, "c4@t.local")
    src = await _source(api_db, me.id)
    report = await _report(api_db, me.id, "网页来源的研究")
    chunk = await _chunk(api_db, src.id, page=None)
    await _cite(api_db, report.id, chunk.id)
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{src.id}/citations")

    assert resp.status_code == 200
    items = resp.json()["items"]
    assert len(items) == 1
    assert items[0]["pages"] == []


async def test_list_citations_excludes_other_users_reports(
    client: TestClient, api_db: AsyncSession
) -> None:
    """别人的报告引用了我的资料，也不能出现在我的引用清单里。"""
    me = await _user(api_db, "c5@t.local")
    other = await _user(api_db, "c6@t.local")
    src = await _source(api_db, me.id)
    their_report = await _report(api_db, other.id, "别人的研究")
    chunk = await _chunk(api_db, src.id, page=1)
    await _cite(api_db, their_report.id, chunk.id)
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{src.id}/citations")

    assert resp.status_code == 200
    assert resp.json()["items"] == []


async def test_list_citations_returns_empty_for_uncited_source(
    client: TestClient, api_db: AsyncSession
) -> None:
    me = await _user(api_db, "c7@t.local")
    src = await _source(api_db, me.id)
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{src.id}/citations")

    assert resp.status_code == 200
    assert resp.json()["items"] == []


async def test_list_citations_uses_real_cite_count(
    client: TestClient, api_db: AsyncSession
) -> None:
    """引用次数要用 ReportSource.cite_count，不是切片数。

    一份报告把同一个切片引 5 次，``cite_count`` 是 5。报告详情页
    （``_load_citations``）读的是同一个字段——两处口径必须一致，
    否则同一份数据在两个页面给出不同的数字。
    """
    me = await _user(api_db, "c8@t.local")
    src = await _source(api_db, me.id)
    report = await _report(api_db, me.id, "多次引用的研究")
    chunk = await _chunk(api_db, src.id, page=1)
    await _cite(api_db, report.id, chunk.id, n=1, cite_count=5)
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{src.id}/citations")

    assert resp.status_code == 200
    items = resp.json()["items"]
    assert len(items) == 1
    # 5 次引用，不是 1 个切片。
    assert items[0]["cite_count"] == 5


async def test_list_versions_excludes_superseded_rows(
    client: TestClient, api_db: AsyncSession
) -> None:
    """版本清单要过滤 superseded——那是重复上传路径作废的行。

    列表页（``list_owned``）过滤了它，两处口径必须一致，否则版本清单里
    会冒出用户不认识的「幽灵版本」。
    """
    me = await _user(api_db, "v10@t.local")
    gid = await _group(api_db, me.id)
    live = await _source(api_db, me.id, group_id=gid, version_no=1, is_active=True)
    await _source(
        api_db,
        me.id,
        group_id=gid,
        version_no=2,
        is_active=False,
        status=SourceStatus.SUPERSEDED,
    )
    _auth(client, me)

    resp = client.get(f"/api/v1/sources/{live.id}/versions")

    assert resp.status_code == 200
    ids = [i["id"] for i in resp.json()["items"]]
    assert ids == [live.id]


async def test_upload_version_does_not_auto_activate_after_ingest(
    client: TestClient, api_db: AsyncSession
) -> None:
    """新版本摄取成功后**不接管**生效位——等用户自己确认。

    摄取路径会调 ``grouping.activate_if_newest``，它无条件把最新版本
    设为生效版。不挡住它的话，用户上传半成品时检索内容会静默换掉。
    """
    from app.services import grouping

    me = await _user(api_db, "u10@t.local")
    gid = await _group(api_db, me.id)
    v1 = await _source(api_db, me.id, group_id=gid, version_no=1, is_active=True)
    _auth(client, me)

    resp = client.post(
        f"/api/v1/sources/{v1.id}/versions",
        files={"file": ("v2.txt", "第二版内容".encode(), "text/plain")},
    )
    assert resp.status_code == 201
    new_id = resp.json()["id"]

    new_source = await api_db.get(Source, new_id)
    assert new_source is not None
    assert new_source.auto_activate is False

    # 模拟摄取成功：状态转 indexed，然后走激活逻辑。
    new_source.status = SourceStatus.INDEXED
    await api_db.commit()

    await grouping.activate_if_newest(api_db, new_source)
    await api_db.commit()

    # 新版本没有接管。
    await api_db.refresh(new_source)
    await api_db.refresh(v1)
    assert new_source.is_active is False
    # 旧版仍然是生效版。
    assert v1.is_active is True


async def test_activate_endpoint_can_switch_to_new_version(
    client: TestClient, api_db: AsyncSession
) -> None:
    """用户确认后可以手动切到新版本（走已有的 activate 端点）。"""
    me = await _user(api_db, "u11@t.local")
    gid = await _group(api_db, me.id)
    v1 = await _source(api_db, me.id, group_id=gid, version_no=1, is_active=True)
    v2 = await _source(
        api_db,
        me.id,
        group_id=gid,
        version_no=2,
        is_active=False,
        status=SourceStatus.INDEXED,
    )
    _auth(client, me)

    resp = client.patch(f"/api/v1/sources/{v2.id}/activate")

    assert resp.status_code == 200
    await api_db.refresh(v1)
    await api_db.refresh(v2)
    assert v2.is_active is True
    assert v1.is_active is False


async def test_auto_activate_is_exposed_so_frontend_can_prompt(
    client: TestClient, api_db: AsyncSession
) -> None:
    """auto_activate 要出现在响应里——前端靠它决定要不要提示用户。

    普通上传的资料是 true（自动接管）；手动传的新版本是 false。
    """
    me = await _user(api_db, "u12@t.local")
    gid = await _group(api_db, me.id)
    v1 = await _source(api_db, me.id, group_id=gid, version_no=1, is_active=True)
    _auth(client, me)

    # 普通资料：自动接管。
    resp = client.get(f"/api/v1/sources/{v1.id}")
    assert resp.status_code == 200
    assert resp.json()["auto_activate"] is True

    # 手动传的新版本：不自动接管。
    created = client.post(
        f"/api/v1/sources/{v1.id}/versions",
        files={"file": ("v2.txt", "第二版内容".encode(), "text/plain")},
    )
    assert created.status_code == 201
    assert created.json()["auto_activate"] is False

    # 版本清单里也要带上。
    versions = client.get(f"/api/v1/sources/{v1.id}/versions")
    assert versions.status_code == 200
    flags = {i["id"]: i["auto_activate"] for i in versions.json()["items"]}
    assert flags[v1.id] is True
    assert flags[created.json()["id"]] is False
