# Argus · 项目说明

> 本文件只写 argus 的**项目事实**，写代码、改代码时都适用。
> 编码规范与代码审查都只在全局配置（`~/.claude/rules/`、`~/.claude/docs/CR-GUIDE.md`），
> 本仓库不另配。

## 1. 项目是什么

多智能体深度研报平台。后端 FastAPI + SQLAlchemy (async) + SQLite/sqlite-vec，
前端 Next.js 16 + React 19 + TypeScript + Tailwind v4 + shadcn/ui + motion。
pnpm + Turborepo 的 monorepo；后端用 uv 管理（Python ≥3.12）。

**交接入口**是 `docs/design/PROGRESS.md`（现状、下一步、文档地图、环境坑）。
**当前阶段（2026-11-29 起）涉及后端的功能只做前端页面**，后端逻辑记进
`docs/TODO-backend.md`，不改 `apps/api`；后端还没有的数据在类型里做成可选字段，
接口未就绪就如实标「即将支持」。

**本项目实际没有用的技术**（不要引入，也不要按它们的模式写）：

| 常见误判 | 本项目实际 |
|---|---|
| LangGraph 状态机 | **没有**。agent 编排是**手写**的（`app/services/agent_nodes.py`） |
| LangChain agent | **没有**。只用 `langchain_text_splitters` 切文本 |
| pgvector / Postgres | **没有**。向量存储是 **sqlite-vec**（`app/services/vectorstore.py`） |
| Cohere Rerank | **没有**。重排是自己实现的 |
| Mem0 长期记忆 | **没有** |
| Redis | **只有配置项**，无实装（`config.py` 的 `redis_url`） |
| Zustand / SWR / React Query | **没装**，import 会构建失败 |

技术选型是刻意的，不要换成「更流行的库」。

## 2. 跨模块一致性：一处改动要覆盖的全部地方

**声称解决了某个问题，但实现只覆盖了一部分**——这是本项目历史上
最常见、也最贵的 bug 类型。改动时逐条核对，不要只看改的那几行。

- **一次摄取写四处状态**：正文行 / FTS 虚表 / 向量虚表 /
  `sources.chunk_count`。补偿必须四处都清——漏 `chunk_count` 时
  用户看到「失败」却配着「21 块」。
- **调用方与被改函数的签名要一致**：改了返回值结构、错误码、字段名，
  所有调用方（含前端）都要跟着改。
- **对外字段是契约**：`SourceResponse.chunk_count` 这类字段被前端直接读，
  改了语义就是破坏契约。

## 3. 错误事件分档

`error_event_for` 的错误分档按 `error.type`，不按字符串关键词——
按关键词会在上游改措辞时失效。

## 4. 文档与注释里的技术断言

**一个错误的技术断言留在文档里，比没有文档更危险**——它不是描述现状，
是**指示操作**。写之前先查证（全局 `~/.claude/rules/coding.md`「外部事实先查证」）。
argus 踩过的两次：

- **2026-10-15 审计 WORKLOG 的「已知问题」表，四条里三条是假的**——一条引用
  了项目文档里根本不存在的约定，一条把有意设计当成缺陷，一条描述的问题
  三周前就修好并验证过了
- **2026-10-13 发现 `UtcDateTime` 的 docstring 写着「SQLite 存的是本机时区，
  历史数据需 UPDATE 修正」——实测 SQLite 的 `CURRENT_TIMESTAMP` 就是 UTC**。
  照那条补救指引操作会把所有历史时间戳平移一个时区偏移，**把正确的数据改坏**
- **曾写过「session 不可用后任何 db 操作都抛 PendingRollbackError——包括 rollback 自己」**。
  查 SQLAlchemy 源码：`SessionTransaction.rollback` 的 `declare_states` 显式接受 DEACTIVE 状态，
  rollback 不抛；`PendingRollbackError` 只在 `_raise_for_prerequisite_state` 里对
  commit / flush / execute 抛出。框架源码在 `.venv/` 里可以直接读。

## 5. 主题与插件的约定

- **不用 `light-dark()` / `@layer` / 四层 token 命名**——本项目的主题是
  `html[data-theme]` 手动切换，`light-dark()` 靠 computed `color-scheme` 判定，
  与之不通；token 真源是 `apps/web/app/globals.css` 的 `@theme`（Tailwind v4 已无
  `tailwind.config.ts`），引入第二套命名会打架。
  理由与插件边界见 `AGENTS.md §10.1`
- **`modern-web-guidance` 插件在 argus 只采 a11y / 平台 UI 原语 / 环境适配三块**，
  其余建议不采（`AGENTS.md §10.1`）

## 6. 项目事实

- **测试用内存 SQLite**（`tests/conftest.py` 的 `db_session`），
  **绝不碰开发库** `apps/api/argus.db`。
- **CI 需要几个环境变量存在，但不需要真值**：
  `ANTHROPIC_API_KEY` / `JWT_SECRET_KEY`（≥32 字节，否则 PyJWT 报长度告警）/
  `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` /
  `GITHUB_OAUTH_CALLBACK_URL`（**必须带 `/api/v1` 前缀**）/
  `COOKIE_SECURE=false`（默认 True，CI 走 http 时 Secure cookie 不会被送回）。
- 改 `app/models/*.py` 之后要 `alembic revision --autogenerate` + `upgrade head`。
- **外部能力的凭据是「每用户独立」的**（2026-11-23 加）——Anthropic /
  Tavily / Embedding 的 key 与 base_url 存在 `provider_credentials` 表，
  按 `user_id` 分行。**优先级：用户配的 > 环境变量里的**。
  统一入口是 `app/services/credentials.py`——**任何地方都不许再直接读
  `get_settings().anthropic_api_key` 之类**，那些调用点拿不到 user_id，
  会用错人的 key。client 缓存（`llm._anthropic_client_cached` 等）按
  `(api_key, base_url)` 分桶，不按 user_id——改了 key 必须拿到新 client。
  **接口永不回显密钥内容**（`/api/v1/settings/credentials` 只回
  `configured` + `source`；base_url 与模型名不是秘密，直接回显）。
- **凭据的两条硬边界**（改凭据相关代码时必须守住）：
  1. **key 与 base_url 必须成对解析**（`credentials._pair`）——用户配了
     其中一个，两个都从用户层取。各自独立回落会把**用户的 key 发到部署的
     中转站**，或把**部署的 key 发到用户指定的地址**，且不报错。
  2. **base_url 是服务端出站地址**，写入时必须过
     `credentials.validate_base_url`（协议白名单 + 拒内网/本机），
     否则就是一条 SSRF 通道——判据与 `services/fetcher.py` 的既有
     SSRF 政策一致。
- **嵌入模型名是部署级的，用户不能改**——向量索引全库共享且维度写死在
  建表 DDL 里，改模型会让两套向量坐标系混在一张表里，检索质量静默
  下降且没有重建入口。嵌入的 key 与端点可以按用户配。
- **前端 lint 真的会跑**：`eslint app components lib`，配置在 `apps/web/eslint.config.mjs`。
  （`next lint` 在 Next 16 已废弃，项目用的是 flat config 的 `eslint`。）
- **主题机制**：`globals.css` 的 `:root` **不**声明 `color-scheme`，只有
  `html[data-theme='dark']` 声明 `color-scheme: dark`。这是现状不是遗漏（见 §5），
  但亮色模式下原生控件跟随系统确实是真问题（待办 T1）。
- **已实测的 a11y 缺口**（skip link / live region / focus trap / `forced-colors`
  / 3 处 `:focus` / 平台 UI 原语的 a11y 语义）逐条带 `file:line` 列在
  `docs/TODO-frontend-a11y-platform-ui.md`——**改到对应文件时先看那里**。

### 后端

- **错误分类**统一在 `app/services/errors*.py`：`classify_llm_error` /
  `classify_tool_error` / `classify_embedding_error`。前端的错误提示由**错误码**决定，
  没经过分类的错误，用户只会看到「处理时发生内部错误」。
- **类型与 lint**：mypy strict（`pyproject.toml` 的 `[tool.mypy] strict = true`），
  ruff 覆盖 `app/ tests/ alembic/`。
- **时间**：本项目是 SQLite，`CURRENT_TIMESTAMP` 就是 UTC；存储层统一用 UTC aware，
  不依赖 SQLite 的具体行为——绑到 Postgres 的 `timestamptz` 时按会话 TimeZone 解释，
  同一段代码在两个库上会静默差 8 小时。
- **补偿**：一次摄取写四处状态（见 §2）。补偿代码若写在 `try` 块内部，而原始异常恰好来自
  它要清理的资源，补偿第一行就会抛、整段不执行。

### 前端

- **组件组织**：每个组件一个 PascalCase 文件夹，入口 `index.tsx`。改版页的组件文件夹里
  只有 `index.tsx`；旧页的组件另有 `index.module.css`。例外：
  - `components/ui/<name>.tsx`：shadcn CLI 生成，单文件、无 css
  - 画板图标模块（一组 SVG 的集合，不是单个组件）：`explore/icons.tsx`、
    `library/components/LibraryIcons/`、`settings/components/SettingsIcons/`
  - 页面目录下的非组件模块：如 `explore/steps.ts`、`explore/useRunClock.ts`、`library/lib/*.ts`
- **两套样式**（UI 改版 2026-11 定）：

  | 范围 | 写法 |
  |---|---|
  | 改版页：`explore/` `report/[id]/` `reports/` `library/` `settings/` `(auth)/login/`、`components/shell/` `components/argus/` | 只用 Tailwind 工具类 + 设计 token，不建 CSS 文件 |
  | 旧页：`dashboard/` `notifications/` | 现有 `.module.css`，在旧页里新增样式也用它 |

- **设计 token**：真源是 `apps/web/app/globals.css`（Tailwind v4，无 `tailwind.config.ts`）。
  改版页用 `@theme inline` 映射出的工具类（`bg-panel` `text-title` `bg-evidence-tint` …），
  任意值里可以引用变量（如 `shadow-[0_0_0_0.5px_var(--ring)]`）；旧页的 `.module.css`
  用桥接变量 `var(--token-xxx, #fallback)`。
- **组件库**：shadcn/ui，已有 `components/ui/{Button, Card, Input, Label, Badge, Separator}`；
  新增走 `pnpm dlx shadcn@latest add <name>`。
- **图标来源**：

  | 范围 | 来源 |
  |---|---|
  | 改版页的通用 UI 图标 | `lucide-react` |
  | 改版页里与画板形状不一致的图标 | 自绘 SVG 模块，path 逐字取自设计稿 `.dc.html`：上面三个图标模块 + `components/shell/Sidebar` 内联图标 |
  | 旧页 | Google `Material Symbols Outlined`（本地 woff2），经 `<IconSpan>` |

  画板要求形状一致，lucide 的 Check / TriangleAlert / Globe / Eye 等与画板不同，所以才有自绘模块；
  已有自绘模块里的图标要复用，不另画一份。
- **React**：19.3，React Compiler 未启用，全项目 `React.memo` 0 处；
  `react-hooks/exhaustive-deps` 配为 `error`。
- **架构**：Next.js App Router + 客户端交互，不用 React Server Components。
- **设计稿**：改版页的依据在 `docs/design/handoff/`（`*.dc.html` 画板 + `tokens/tokens.css`），
  精确值从 `.dc.html` 取；研究记录页 `reports/` 没有画板，按同一套设计语言做；旧页无设计稿。
- **动效**：预设在 `lib/motion.ts`；改版页统一走 `MotionConfig reducedMotion="user"` + `motion-reduce:`。
- **验证命令**：类型检查 `pnpm --filter web exec tsc --noEmit`（**必须带 `exec`**，不带是空命令）；
  lint `pnpm --filter web lint`；构建 `pnpm --filter web build`。视觉还原度由用户在浏览器里看
  （用户 2026-11-28 定）。本地跑起来的坑（端口必须 3000、`localhost` 解析到 `::1` 等）见 `docs/LOCAL-DEV.md` §1。

### 提交钩子

`git commit` 走 `apps/web/.husky/pre-commit`：总是跑 `pnpm run lint` + `pnpm exec tsc --noEmit`；
staged 含 `apps/api/*` 时再跑 `uv run ruff check app/ tests/` + `uv run mypy app/`。
commit-msg 跑 commitlint（Conventional Commits，scope 可选，header ≤ 100 字符）。

## 7. 文档分工

`AGENTS.md` 是**人类开发规范**，Claude Code 读不到它——仓库同时存在
`AGENTS.md` 和 `CLAUDE.md` 时，默认**只读 `CLAUDE.md`**。
所以 AI 写代码需要知道的项目事实写在本文件；两边冲突时以本文件为准。

| 文件 | 用途 |
|---|---|
| `AGENTS.md` | 完整项目规范（人类阅读，~30KB） |
| `CLAUDE.md`（本文件） | 项目事实 |
| `apps/api/CONTRIBUTING.md` | 后端贡献指南（人类阅读） |
| `apps/web/CONTRIBUTING.md` | 前端贡献指南（人类阅读） |
