# Argus · AI Code Review Guide

> 本文件是 **`/code-review` 审查 argus 改动时的规则依据**。
> 规则写成可判定的形式——审查 agent 需要能**引用原文**并说明违反哪条，
> 所以每条都带编号与明确的判据，不写散文。
>
> 跨项目通用规则见全局 `~/.claude/CLAUDE.md` §5（补偿路径、竞态令牌、
> React 渲染期引用、模块级状态跨用户等），本文件只写 argus 特有的。

## 0. 规则加载指令（先读这段）

审查规则分四层。**改哪层就读哪层**——官方 CR 只自动读 CLAUDE.md 体系，
其余要显式读。

| 层 | 位置 | 何时读 |
|---|---|---|
| 通用口径 | 全局 `~/.claude/CLAUDE.md` §5 | 每次审查（**分维度与验证要求**、举证要求、严重度锚点、Nit 上限、噪音过滤、What NOT to Flag） |
| 语言专项 | 全局 `~/.claude/rules/cr-python.md` / `cr-typescript.md` / `cr-react.md` | 审对应语言的代码时 |
| 流程机制 | 全局 `~/.claude/rules/dev-flow.md` §4 | **什么时候必须起 CR**、报告怎么处置、并行 agent 验收 |
| 项目专项 | 本仓库 `.claude/rules/api.md` / `web.md` | 审 `apps/api/**` / `apps/web/**` 时（错误分类、补偿四态、组件形式、shadcn 等） |
| 本文件 | 根 `CLAUDE.md` | 项目画像、跨模块语义一致性、静默失败、项目事实 |

**审 `apps/api/**`（`.py`）改动前，完整读这两份**：
`~/.claude/rules/cr-python.md` → `.claude/rules/api.md`。
**审 `apps/web/**`（`.tsx` / `.ts`）改动前，完整读这两份**：
`~/.claude/rules/cr-react.md`（`.tsx`）+ `~/.claude/rules/cr-typescript.md`（`.ts`）
→ `.claude/rules/web.md`。

（带 `paths` frontmatter 的文件，Claude Code 会在触碰匹配文件时自动加载；
显式读一遍是保险——官方 CR 的子代理是否触发条件加载不做保证。）

**本文件只写 argus 特有的事实与判据。** 通用规则一律回全局
（`~/.claude/CLAUDE.md` §5 + `~/.claude/rules/`）——项目里不重复定义通用规则，
避免两处漂移。

## 1. 项目是什么

多智能体深度研报平台。后端 FastAPI + SQLAlchemy (async) + SQLite/sqlite-vec，
前端 Next.js 16 + React 19 + TypeScript + Tailwind v4 + shadcn/ui + motion。

**审查时不要假设的技术栈**（本项目实际**没有**用）：

| 常见误判 | 本项目实际 |
|---|---|
| LangGraph 状态机 | **没有**。agent 编排是**手写**的（`app/services/agent_nodes.py`） |
| LangChain agent | **没有**。只用 `langchain_text_splitters` 切文本 |
| pgvector / Postgres | **没有**。向量存储是 **sqlite-vec**（`app/services/vectorstore.py`） |
| Cohere Rerank | **没有**。重排是自己实现的 |
| Mem0 长期记忆 | **没有** |
| Redis | **只有配置项**，无实装（`config.py` 的 `redis_url`） |
| Zustand / SWR / React Query | **没装**，import 会构建失败 |

审查里出现「这里应该用 X」而 X 在本项目不存在 → 是噪音，不报。

## 2. 跨模块语义一致性（**最该报的一类**）

**声称解决了某个问题，但实现只覆盖了一部分**——这是本项目 CR 历史上
最常见、也最贵的 bug 类型。逐条核对，不要只看改动的那几行。

> 通用判据见全局 `~/.claude/CLAUDE.md` §5.1–§5.3（补偿覆盖全部状态 /
> 补偿在唯一有意义的场景下执行 / 修复引入的新前提）。本节只补
> argus 特有的。

- **argus 的一次摄取写四处状态**：正文行 / FTS 虚表 / 向量虚表 /
  `sources.chunk_count`。补偿必须四处都清——漏 `chunk_count` 时
  用户看到「失败」却配着「21 块」。
- **调用方与被改函数的签名要一致**：改了返回值结构、错误码、字段名，
  所有调用方（含前端）都要跟着改。
- **对外字段是契约**：`SourceResponse.chunk_count` 这类字段被前端直接读，
  改了语义就是破坏契约。

## 3. 静默失败（**第二该报的一类**）

> 通用判据见全局 `~/.claude/CLAUDE.md` §5.2 与
> `~/.claude/rules/cr-python.md` P2 / `cr-typescript.md` T1
> （不吞取消信号、吞异常后返回默认值）。本节只补 argus 特有的。

- **catch 块吞掉本该冒泡的异常**——记了日志或返回默认值，但调用方以为成功。
- **fallback 掩盖真因**——降级到默认值，用户和调用方都看不出出过问题。
- **argus 特有**：`error_event_for` 的错误分档按 `error.type` 而非
  字符串关键词匹配——按关键词会在上游改措辞时失效。

## 4. 文档与注释：argus 踩过的两次坑

**通用判据在全局 `~/.claude/rules/coding.md`「注释与文档：不许编造事实」**
（判据、核实成本三档、「什么时候不要写理由」都在那里），本节只留 argus
的实证案例。

- **2026-10-15 审计 WORKLOG 的「已知问题」表，四条里三条是假的**——一条引用
  了项目文档里根本不存在的约定，一条把有意设计当成缺陷，一条描述的问题
  三周前就修好并验证过了
- **2026-10-13 CR 发现 `UtcDateTime` 的 docstring 写着「SQLite 存的是本机时区，
  历史数据需 UPDATE 修正」——实测 SQLite 的 `CURRENT_TIMESTAMP` 就是 UTC**。
  照那条补救指引操作会把所有历史时间戳平移一个时区偏移，**把正确的数据改坏**

**一个错误的技术断言留在文档里，比没有文档更危险**——它不是描述现状，
是**指示操作**。argus 的后端框架行为断言见 `.claude/rules/api.md` A3。

## 5. 不要报什么（argus 特有）

通用边界见全局 `~/.claude/CLAUDE.md` §5.9（既有问题、lint 能抓到的、
注释命名格式、需要跑代码才能确认的、严重度按后果定）、
§5.0.2（每条发现必须独立验证，验证不过丢弃）、
§5.0.5（噪音文件过滤）、§5.0.6（通用 What NOT to Flag）。

以下是 **argus 特有的噪音源**：

- **「本项目应该用某个更流行的库」**——见 §1，本项目的技术选型是刻意的
- **纯文档改动、纯格式化**
- 前端 lint 抓得到的（组件文件夹形式、依赖数组、a11y 基础项）→ 不报
- **「应该用 `light-dark()` / `@layer` / 四层 token 命名」**——本项目的主题是
  `html[data-theme]` 手动切换，`light-dark()` 靠 computed `color-scheme` 判定，
  与之不通；token 真源是 `apps/web/app/globals.css` 的 `@theme`（Tailwind v4 已无
  `tailwind.config.ts`），引入第二套命名会打架。
  理由与插件边界见 `AGENTS.md §10.1`
- **「应该用 `modern-web-guidance` 指南里的 X」**——该插件在 argus 只开放了
  a11y / 平台 UI 原语 / 环境适配三块，其余建议不采（`AGENTS.md §10.1`）

## 6. 审查时的项目事实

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
- **凭据的两条硬边界**（审查改动时重点看这两条）：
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
  `html[data-theme='dark']` 声明 `color-scheme: dark`。审查时看到「缺少
  `color-scheme`」的建议，要先看 §5 的插件边界——**这是现状不是遗漏**，
  但亮色模式下原生控件跟随系统确实是真问题（待办 T1）。
- **已实测的 a11y 缺口**（skip link / live region / focus trap / `forced-colors`
  / 3 处 `:focus` / 平台 UI 原语的 a11y 语义）逐条带 `file:line` 列在
  `docs/TODO-frontend-a11y-platform-ui.md`——**改到对应文件时先看那里**，
  别把已知问题当新发现报，也别重复报。

## 7. 与 AGENTS.md 的分工

`AGENTS.md` 是**人类开发规范**，官方 CR 读不到它——仓库同时存在
`AGENTS.md` 和 `CLAUDE.md` 时，Claude Code 默认**只读 `CLAUDE.md`**。

**所以：CR 规则一律写在本文件与 `.claude/rules/` 下。**
`AGENTS.md` 里若出现与本文件冲突的 CR 相关内容，以本文件为准。

| 文件 | 用途 |
|---|---|
| `AGENTS.md` | 完整项目规范（人类阅读，~30KB，不在审查时加载） |
| `CLAUDE.md`（本文件） | argus 审查规则：项目画像 + 跨模块语义 + 静默失败 + 文档断言 |
| `.claude/rules/api.md` | argus 后端专项审查规则 |
| `.claude/rules/web.md` | argus 前端专项审查规则 |
| 全局 `~/.claude/CLAUDE.md` §5 | 跨项目通用审查口径（举证要求、严重度、Nit 上限、边界） |
| 全局 `~/.claude/rules/cr-*.md` | 语言专项审查规则 |
| `apps/api/CONTRIBUTING.md` | 后端贡献指南（人类阅读） |
| `apps/web/CONTRIBUTING.md` | 前端贡献指南（人类阅读） |
