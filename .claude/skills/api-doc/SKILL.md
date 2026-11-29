---
name: api-doc
description: 为 argus 后端 FastAPI 路由生成 OpenAPI 文档片段、API 调用示例、Markdown 文档草稿。触发场景：(1) 用户说"写 API 文档"/"加 endpoint 文档"；(2) 新增/修改 FastAPI 路由；(3) 用户提到 OpenAPI / Swagger / 接口契约。Read apps/api/app/gateway/ 下的路由文件 + pyproject.toml。
---

# api-doc — argus 后端 API 文档生成

> 2026-11-29 按现状核对重写。路径相对仓库根（当前工作副本在 `~/argus`）。

## 必读清单

1. `apps/api/pyproject.toml` — 依赖与版本
2. `apps/api/app/gateway/*.py` — **路由都在这里**（`auth` `credentials` `dashboard`
   `health` `reports` `research` `sources` `users`），鉴权依赖在 `gateway/deps.py`
3. `apps/api/app/schemas/*.py` — 请求 / 响应模型（字段说明多写在 `Field(description=...)` 与 docstring 里）
4. `apps/api/app/main.py` — app 实例与 router 挂载（前缀 `/api/v1`）

**注意**：2026-11-29 起涉及后端的**新接口先不写代码**，契约记在 `docs/TODO-backend.md`。
给还没实现的接口写文档时，以那份文档的契约为准，并标明「未实现」。

## 工作流程

### A. 导出 OpenAPI JSON

```bash
cd apps/api
uv run python -c "
from app.main import app
import json
print(json.dumps(app.openapi(), indent=2, ensure_ascii=False))
" > "$TMPDIR/openapi.json"
```

（Agent 会话里 uv 要关沙箱跑：沙箱不让写 `~/.cache/uv`。）

### B. 按路由分组写 Markdown

每个路由一节，字段表用中文：

```markdown
## GET /api/v1/reports

列出我的报告（分页，按创建时间倒序）。

**Query**:
| 参数 | 必填 | 类型 | 说明 |
|------|------|------|------|
| limit | ❌ | int（1–100，默认 20） | 每页条数 |
| offset | ❌ | int（≥0，默认 0） | 偏移 |

**Response 200**（`ReportListResponse`）:
| 字段 | 类型 | 说明 |
|------|------|------|
| items | ReportSummaryV[] | 当页报告 |
| total | int | 全量计数（不是当页条数） |

**Errors**: 401（未登录）/ 422（参数越界）
```

### C. 调用示例

鉴权是 **GitHub OAuth 登录后下发的 HttpOnly cookie `argus_session`**（不是 Bearer token），
跨域请求要带 cookie：

```bash
curl http://127.0.0.1:8000/api/v1/reports?limit=5 \
  -H "Cookie: argus_session=<登录后从浏览器复制>"
```

```ts
// 前端统一走 apps/web/lib/api/client.ts 的 apiFetch（已带 credentials: 'include'）
const list = await apiFetch<ReportListResponse>('/api/v1/reports?limit=5')
```

## 风格约束

- 中文表格；字段说明以 `schemas/*.py` 的 `Field(description=...)` 为准，不要自己编
- 只生成文档，不改路由代码
- 不在示例里写真实 cookie / 密钥；用 `<占位>`
