# Argus 项目结构

> 最后更新：2026-12-22（补任意模型支持的新文件，核对 `app/services/` 清单与测试文件数）
> ⚠️ 2026-09 之前本文档描述的是**实施计划**（大量 "W1/W2 待写"），实际早已实现。
> 现已按磁盘现状重写。

## 顶层

```
argus/
├── prd/                  # 13 份 W0 设计文档（只读）
├── apps/
│   ├── api/              # FastAPI 后端（uv）
│   └── web/              # Next.js 16 前端（pnpm）
├── packages/shared/      # 前后端共享 TS 类型（types/ + schemas/，实际使用很少）
├── docs/                 # 项目文档（13 份，见下表）
├── AGENTS.md             # agent 入口约定
├── CLAUDE.md             # 项目事实（给 AI 读）
├── package.json          # 根 monorepo（pnpm workspace + turbo）
├── pnpm-workspace.yaml
├── turbo.json
└── tsconfig.base.json
```

> `infra/` 与 `scripts/` 在计划里出现过，**实际不存在**。数据库是 SQLite
> （`apps/api/argus.db`），无 postgres / redis / nginx。

## docs/ — 项目文档

| 文件 | 作用 |
|---|---|
| `STRUCTURE.md` | 本文件。项目结构 |
| `CONVENTIONS.md` | 代码规范（命名 / 嵌套 / 状态 / a11y / token） |
| `LOCAL-DEV.md` | 本地环境。**新会话接手先读这份**——几件「做错不报错、只表现为数据是旧的」的事写在这里 |
| `TODO-frontend-a11y-platform-ui.md` | 前端待办：a11y 缺口 + 平台 UI 原语 + 主题机制三处问题 |
| `TODO-design-gaps.md` | 前端待办：设计稿画了但代码做不到 / 没实现的条目（A 后端缺数据 / B 已替代 / C 真待办） |

> `prd/` 是只读的设计文档，**不随实现改动**。

## apps/api/ — FastAPI 后端

`app/` 下只有 4 个包 + 4 个顶层模块：

| 路径 | 作用 |
|---|---|
| `app/gateway/` | HTTP 路由。`auth` / `credentials`（设置页的凭据与测试连接）/ `dashboard` / `sources` / `spaces`（研究空间）/ `reports` / `research` / `users` / `health` / `deps`（鉴权依赖） |
| `app/services/` | 业务逻辑。47 个模块，见下表 |
| `app/models/` | SQLAlchemy ORM。`user` / `source` / `space` / `report` / `credentials` |
| `app/schemas/` | Pydantic 出入参。**改 API 前必读**（前端 `lib/api/*.ts` 的类型与之对应） |

`app/services/` 按职责分组：

| 组 | 模块 |
|---|---|
| agent 主循环 | `agent`（主循环）、`agent_nodes`（Stage 枚举 / NodeTracker）、`agent_turn`（单轮请求）、`agent_tools`（工具执行与检索上下文）、`agent_ledger`（用量记账）、`agent_failures`、`stages`（Supervisor / Analyst） |
| 检索 | `spaces`（研究空间的范围与绑定规则）`retriever` `bm25` `embedder` `vectorstore`（sqlite-vec）`chunker` |
| 摄取 | `ingest` `parser` `fetcher` `storage` `web_sources` `urls` `grouping` `source_versions`（资料版本归组） |
| 凭据与模型 | `credentials`（凭据与模型名解析，唯一入口）`secret_store`（加密）`model_params`（按模型名决定请求参数）`model_check`（测试连接） |
| 引用与校验 | `citation` `faithfulness`（Critic 引用校验）`numeric_check`（数字与日期）`doubt_fix`（修正存疑句）`prune`（剪角标）`preamble`（剥开场白） |
| 错误分类 | `errors_base` `errors` `errors_llm`（模型服务的 12 类报错）`errors_tavily` `errors_search` |
| 联网搜索 | `search`（provider 选择 + Firecrawl）`server_search`（模型自带搜索）`link_check`（剔除已失效的链接） |
| 其他 | `llm` `stream`（SSE 编码）`persistence` `runs` `tasks` `auth` `token`（JWT）`tools` |

> **agent 编排是手写的**，`agent.py` 的 docstring 明确「不用 LangGraph」。
> `langgraph` 已于 2026-12-05 从 `pyproject.toml` 删除（全项目 0 处 import）。
> `langchain-core` 仍在声明里，但**代码里没直接 import**——它是
> `langchain-text-splitters` 的依赖，后者是 `chunker.py` 在用的。

| 其他 | 作用 |
|---|---|
| `alembic/` `alembic.ini` | DB 迁移。**改了 `app/models/` 必须生成迁移** |
| `eval/` | agent 评测：`calibrate_judge.py`（judge 一致率校准）、`golden.py` + `datasets/golden_v1.jsonl`、`injection_probe.py`、`reports/`（校准与注入探测结果） |
| `tests/` | pytest，61 个测试文件；`mutations.yaml` + `mutation.py` 是变异测试 |
| `scripts/dev_login.py` | 本地造 session（绕过 GitHub OAuth） |
| `scripts/set_default_credentials.py` | 写共享默认凭据（key、地址、模型名） |
| `uploads/` | 摄取的原文件落地目录 |
| `argus.db` | SQLite 数据库文件 |

## apps/web/ — Next.js 16 前端

**无 `app/api/` 路由**——前端只调后端 `http://localhost:8000/api/v1/*`。

### 路由组

| 路径 | 作用 |
|---|---|
| `app/(auth)/login/` | OAuth 登录页（12 个子组件） |
| `app/(dashboard)/` | 主应用（`layout.tsx` = `NewShell` + `AuthGuard`） |
| `app/(error)/error-500/` | 500 错误页 |

### (dashboard) 页面与数据来源

| 路径 | 后端状态 |
|---|---|
| `explore/` | ✅ 已接真接口（run / SSE 流 / 引用校验面板）。模型报错由 `ErrorBanner` 显示。**改版页**（Tailwind + 设计 token） |
| `library/` | ✅ 已接真接口（资料分组 / 版本 / 引用数 / 摄取队列轮询）。**改版页** |
| `settings/` | ✅ 已接真接口（凭据 / 模型 / 检索 / 联网搜索分组）。`providers.ts` 是服务商预设，`ProviderPicker` 选服务商，`ConnectionTest` 测试连接。**改版页** |
| `report/[id]/` | ✅ 已接真接口（报告详情）。**改版页**：按「研究完成」画板重写，复用研究页的正文 / 来源卡 / 来源清单 / 追问框 |
| `reports/` | ✅ 已接真接口（`fetchReports` / `deleteReports`）。**改版页**：「研究记录」——按日期分段、多轮追问归组、悬停菜单删除（重命名与全量搜索等后端，见 `docs/TODO-backend.md` BE-1 / BE-2）。设计稿没画，按改版页设计语言做 |
| `overview/` | ✅ 已接真接口（`fetchAllReports` + `fetchSources`，前端汇总；汇总接口见 BE-11）。**改版页**：「概览」，手写 SVG 柱状图 |
| `graph/` | ✅ 已接真接口（最近 40 份报告逐份取引用 + 资料列表，前端拼图；全量接口见 BE-10）。**改版页**：「知识图谱」，手写力导布局 |
| `spaces/` `spaces/[id]/` | ⚠️ **空间本身只存浏览器 localStorage**（后端接口已有，前端还没接），空间里的研究与资料取自真接口、按 id 过滤。**改版页**：「研究空间」列表与详情；限定检索范围、研究要求自动带入、结论页标「即将支持」 |
| `dashboard/` | ✅ 已接真接口（`GET /api/v1/dashboard`）。**保留路由，不进新侧边栏**（设计稿没有这一项；404 页的「返回首页」仍指向它） |
| `notifications/` | ⚠️ 后端无 notifications 表也无查询接口。页面只显示 `NotificationsContext` 推送的真实增量事件；`mock.ts` 里只剩**类型定义与筛选常量**（文件名保留，导入方不动） |
| `error-404/` | 静态 404 页。`mock.ts` 是诊断快照（原设计的「集群故障」假数据已删——后端一个字段都没有） |
| `components/` | `AuthGuard`（登录守卫）、`NewShell`（新外壳的 client 包装层，取「最近研究」）、`UserMenu`（用户菜单）、`QuickKeys.tsx` |

**路由去留（2026-11-28 UI 改版已定）**：`/sources` 与 `/add-sources` 都 308
永久重定向到 `/library`（见 `next.config.js` 的 `redirects()`）——「添加资料」
改成资料库里的弹窗（改版决策 2）。

### 共享层

| 路径 | 作用 |
|---|---|
| `components/shell/` | **新外壳**（改版页共用）：`AppShell`（侧边栏 + 内容面板）、`Sidebar`（228px）、`RecentList`（最近研究：分组收起、追问折叠、会话菜单）、`Toolbar`（54px）、`MotionProvider`（`reducedMotion="user"`）、`styles.ts`（交互态与空状态按钮的共用类名）、`icons.tsx`（资料库 / 研究的画板图标）、`types.ts` |
| `components/argus/` | **领域组件**（改版页共用）：`ProgressCard`（五步骤进度卡）、`CitationBadge`（行内角标 + 悬停来源卡）、`SaveBar`（设置页保存条）、`SourceIcon`（来源图标）、`SessionMenu`（「⋯」菜单：删除 / 置顶 / 重命名即将支持，空间卡片也用）、`NoHit`（搜索无结果）、`WarnIcon`（需要处理的三角图标） |
| `components/common/` | 12 个公共组件：`ArgusMark` `DataTable` `EmptyState` `IconSpan` `KbdHint` `PageHeader` `PageLayout` `PlainTable` `SegmentedTab` `StatusDot` `TableCells` `ThemeToggle` |
| `components/ui/` | shadcn 基础组件（`Button` `Card` `Input` `Label` `Badge` `Separator`） |
| `lib/api/` | `client.ts`（fetch 封装）、`sse.ts`、`dashboard.ts`、`health.ts`、`reports.ts`、`research.ts`（最近一轮）、`settings.ts`、`sources.ts` |
| `lib/research/` | `threads.ts`（按问题文本把多轮追问归成会话，侧边栏与研究记录页共用）、`events.ts`（「研究记录变了」的全局通知）、`pins.ts`（置顶会话，localStorage）、`spaces.ts`（研究空间，localStorage）、`draft.ts`（把提问草稿带到研究页） |
| `lib/auth/` | `UserContext.tsx`（登录态，含 `AuthStatus` 四态） |
| `lib/notifications/` | `NotificationsContext.tsx` |
| `lib/theme/` | `ThemeContext.tsx` |
| `lib/hooks/` | `useStickToBottom.ts` |
| `lib/markdown/` | `parse.ts` |
| `lib/motion.ts` | **全站动效预设**（时长 / 缓动 / 入场 / 错开 / 折叠）。组件里不写散落的数字 |

### 样式约定（改版页 vs 旧页）

| 范围 | 样式写法 |
|---|---|
| `explore/` `report/[id]/` `reports/` `library/` `settings/` `overview/` `graph/` `spaces/` `components/shell/` `components/argus/` | **只用 Tailwind 工具类 + 设计 token**，不建 CSS 文件 |
| `dashboard/` `notifications/` `login/` | 保留现有 `.module.css`，**本次不改** |

token 真源是 `app/globals.css` 的 `@theme inline`（Tailwind v4，配置已并入 CSS，
`tailwind.config.ts` 已删）。**主题订阅（`/topics`）2026-11-29 已删除**（功能暂不做）。亮/暗两套，手动切 `html[data-theme]`。

### 图标来源（改版页）

**混合策略**，不是纯 lucide：

| 类别 | 来源 | 例子 |
|---|---|---|
| 通用 UI 图标 | `lucide-react` | `ChevronDown` `X` `Plus` `ChevronsUpDown` `ArrowUp` |
| 画板形状不一致的 | 自绘 SVG 模块 | `explore/icons.tsx`、`library/components/LibraryIcons/`、`settings/components/SettingsIcons/` |

自绘模块的 path **逐字取自设计稿**的 `.dc.html` 内联 SVG（viewBox 24，
描边 `currentColor`）——lucide 的同名图标形状与画板不同，画板要求形状一致。

## packages/shared/

`types/index.ts` + `schemas/index.ts`（Pydantic 对应的 TS 类型）。目前实际使用很少。

---

## 维护约定

1. **先 `find` → diff 本文 → 再更新，禁止主观臆断**
2. 不修改 `prd/` 下的设计文档
3. 每个目录 1-2 行说明，区块 ≤30 行
4. 顶部「最后更新：」时间戳每次刷新
5. 状态标注区分三档：**✅ 已接真接口** / **⚠️ 部分残留** / **❌ 仍 mock**
