# UI 改版实施计划

> 2026-11-27 与用户确认。设计依据：`docs/design/handoff/`（README、docs/design-spec.md、tokens/tokens.css）。
> **状态：已完成（阶段 0–3，2026-11-28）**，本文保留为当时的计划与决策记录。
> 当前进度与下一步看 `PROGRESS.md`。「阶段 3 要改的规则」里最后一项
> `.claude/rules/web.md` W1/W2/W6 也已于 2026-11-29 经用户放行更新。

## 已定决策

1. 资料库路由改为 `/library`，`/sources` 重定向。
2. "添加资料"做成弹窗，删除 `/add-sources` 页面（重定向到 `/library`）。
3. `/dashboard`、`/notifications` 保留路由，不进新侧边栏。
4. 编排兼顾效率与 token：地基与研究页由主会话做；资料库、设置各一个 agent（Sonnet，独立 worktree）并行；合并后一轮 `/code-review high` + 一个视觉/动效审查 agent。
5. `.claude/rules/web.md` W1/W2 改为"文件夹 + index.tsx，样式只用 Tailwind，不建 CSS 文件"。
6. 动效：第 5 节"必做 + 推荐"全做，可选只做"问题飞成标题"。
7. **改造范围只限三个目标页 + 新外壳**：`library` / `settings` / `explore` 改成 Tailwind 类；旧页（dashboard / reports / topics / notifications / report / login）保留现有 `.module.css`，本次不动。
8. **验证用 Playwright 截图**，每个状态亮/暗各一张，对照设计画布。
9. **后端缺口由主会话直接补**（见"后端接口缺口"节）。
10. **文档在开发全部完成后统一更新**：AGENTS.md（§2 结构 / §8 token / §10 shadcn / §13 图标 / §16 组件规范 / §11 触发项）、`.claude/rules/web.md` W1/W2/W6、docs/CONVENTIONS.md、docs/STRUCTURE.md、apps/web/CONTRIBUTING.md。
11. **图标用 lucide-react**（shadcn 默认依赖），替换 Material Symbols 在改版页面里的用法；旧页面的 Material Symbols 不动。
12. **token 双轨**：设计 token 单独一段 `:root` + `:root[data-theme="dark"]`，用 `@theme inline` 映射成 Tailwind 类名；旧页面的 Material token 留在原 `@theme` 段，两套命名互不重名（`--bg-*`/`--text-*`/`--green*`/`--amber-*` vs `--color-surface-*`/`--token-*`）。
13. **依赖版本**（已实测装通过）：`motion@14.14.0`、`lucide-react@1.81.0`、`tw-animate-css@1.4.0`。
14. **Tailwind v4 走官方 `@tailwindcss/upgrade`**：配置并入 `globals.css` 的 `@theme`，删 `tailwind.config.ts`，PostCSS 换 `@tailwindcss/postcss`（移除 autoprefixer），`components.json` 的 `tailwind.config` 置空。

## 阶段

| 阶段 | 谁 | 内容 | 验证 |
| --- | --- | --- | --- |
| 0.1 | 主会话 | Tailwind v4 升级（官方 upgrade 工具），单独 commit | lint / tsc / build；旧页面截图不坏 |
| 0.2 | 主会话 | tokens 接入 globals.css（亮/暗 + `@theme inline`）；next/font（Instrument Sans）；装 motion、lucide-react、tw-animate-css | 亮暗 token 生效 |
| 0.3 | 主会话 | shadcn 组件补齐并按 tokens 调整 | — |
| 0.4 | 主会话 | 共用层：shell（AppShell/Sidebar/Toolbar/ThemeToggle/MotionProvider）、argus 领域组件、`lib/motion.ts`、`sse.ts` 补 ThinkingEventV | 对照 handoff 截图 |
| 0.5 | 主会话 | 新外壳接入 `(dashboard)/layout.tsx`；路由重定向 | 全部路由可打开 |
| 0.6 | 主会话 | **后端接口缺口**（4 个端点 + 前端类型镜像 + 测试） | 后端 pytest + ruff + mypy；前端 tsc |
| 1A | 主会话 | 研究页 `explore/**` | 同下"完成标准" |
| 1B | agent（Sonnet，worktree） | 资料库 `library/**` + 添加弹窗 | 同下 |
| 1C | agent（Sonnet，worktree） | 设置 `settings/**` + 保存条 | 同下 |
| 2 | 主会话 + 1 个审查 agent | 合并（C → B → A）、门禁复跑、`/code-review high`（≤2 轮）、视觉+动效审查、修正、提交 | — |
| 3 | 主会话 | **文档统一更新**（决策 10 列出的全部文件） | — |

共用层（`components/ui`、`components/shell`、`components/argus`、`lib/motion.ts`、`app/globals.css`、`lib/api/sse.ts`）在阶段 1 冻结；页面 agent 缺组件写进交付说明，由主会话补。

**阶段 0.5 必须先合进 master**，1B/1C 的 worktree 从 master 拉，否则两个 agent 拿不到新外壳。

## 完成标准（每个页面）

- `pnpm lint`、`tsc --noEmit`、`next build` 通过；不新建 CSS 文件；颜色只用 token 类名。
- 现有数据逻辑（hooks、SSE 处理、API 调用）原样保留，只换展示层。
- 后端没有的数据不编造，用设计稿占位或不显示，写进交付说明。
- Playwright 截图：每个状态亮/暗各一张，对照设计画布。

## 后端接口缺口（阶段 0.6，主会话补）

后端**已有、不用补**（前端接上即可）：

- 存疑高亮：`FaithfulnessEventV.unsupported` 已带脚注号与原文（`app/services/faithfulness.py` 的 `verify_citations`）。
- 设置页三个服务分组：`CredentialsResponse` 已有 `configured` + `source`；模型名 `anthropic_complex_model` / `anthropic_default_model` / `anthropic_critic_model` 已在 `CredentialsResponse` 与 `ProviderCredentials` 表里。
- 侧边栏「最近研究（正在跑的带绿点）」：`GET /api/v1/research/runs/active` 列出全部进行中的研究（2026-12-08 替换了只给一条的 `runs/latest`）。
- 资料库行状态 / `citation_count` / `version_label`：`SourceResponse` 已有。

要补的 4 个：

| 端点 | 用途 | 说明 |
| --- | --- | --- |
| `GET /api/v1/me` → 已有 `PATCH /api/v1/me` | 个人资料可编辑 | 接受 `display_name` + `avatar_url`。头像只收 URL 字符串，不做文件上传。**外部 URL 渲染前要校验**（只允许 http/https，见下方风险）。 |
| `GET /api/v1/sources/{id}/versions` | 资料库行展开的版本列表 | 返回同 `group_id` 下所有版本：id / title / version_no / version_label / is_active / created_at / status / chunk_count。 |
| `POST /api/v1/sources/{id}/versions` | 「上传新版本」 | 上传新文件归入同一 group、`version_no+1`、`is_active=False`（**不自动生效**），用户手动点「设为生效版」。复用现有 `activate_source` 端点做切换。 |
| `GET /api/v1/sources/{id}/citations` | 「引用它的研究 + 被引页码」 | 精简版：返回 `[{report_id, question, pages: [3, 7]}]`。页码从 `DocumentChunk.page` 聚合（null 的非 PDF 归到 `pages: []`），报告标题取 `question`。 |

每个新端点都要：校验归属（`Source.owned_clause`）、`mypy strict` 通过、写 pytest。

**不补的**（按计划用替代方案）：

- 进度卡「对照资料 + 角色标签」：后端无结构化事件 → 第一版用工具调用 + 思考摘要代替，标签不显示。
- 工具栏「分享」：无后端 → 不显示。
- 「撰写报告·边核对边写」：按真实阶段事件判断，不硬编码。[未核实]

## 风险与已知矛盾

- **Tailwind v4 与 `tailwind.config.ts` 唯一真源**（`AGENTS.md §10.1`）：v4 把配置搬进 CSS。这是用户已定决策，文档在阶段 3 统一改。
- **stylelint 全局门禁会报到旧代码**（字体名大小写、`word-wrap` 写法等 20+ 条存量问题）。本次**只修新写/改动的行**，存量不顺手改；但 `@import 'tailwindcss'` 与 `tw-animate-css` 的 `import-notation` 报错是新引入的，要处理（改成 `url()` 或在 stylelint 配置里豁免——优先改配置豁免这两条 import，不动旧规则）。
- **`:root` 重复选择器**：globals.css 已有 `:root`（旧 Material token），新设计 token 段不能再开一个 `:root` 块，要合并进现有的或用 `:root` + 后续属性追加。
- **avatar_url 是外部 URL**：前端渲染时只允许 http/https，禁 `javascript:`；不主动请求该 URL（只作为 `<img src>`，浏览器加载算不算 SSRF 取决于是否走自家后端代理——本项目不代理，所以只是普通的外部图片引用，但要防 `javascript:` 协议）。
- **`typedRoutes: true`**（`next.config.ts`）：`/sources` → `/library` 的重定向与 `NavLink` 的 href 都要跟着改，且新路径要符合 typedRoutes 的字面量类型。
- **auto mode 会终止后台 agent 的 Bash 调用**：1B/1C 的 agent 不能自己跑 lint/tsc/build/screenshot。改成：agent 只写代码 + 写交付说明，**主会话代跑门禁与截图**。
- **设计交付包缺 `support.js`**：`.dc.html` 不能直接在浏览器渲染，只能对着源码里的精确内联样式值和 claude.ai 画布人工比对。
- **图标映射**：设计稿是内联 SVG（35 个文件约 150 处），lucide-react 没有现成映射表，需要逐个挑形近的 lucide 图标（设计稿的图标比 lucide 细，`stroke-width` 1.7 vs lucide 2）。

## 动效清单

必做：进度卡展开收起、步骤/对照入场错开、悬停角标弹卡 + 荧光笔扫过、弹层缩放、资料行展开、拖放区高亮、保存条升起/结果/收起。
推荐：步骤状态切换、来源头像叠放与数字滚动、思考摘要逐行与收起、存疑高亮依次扫过、研究完成收起与发送/停止切换、分段控件滑块、批量条与删除补位、添加弹窗阶段条、侧边栏选中滑块与收起宽度。
可选（只做这一项）：空状态问题飞成标题（layoutId）。
不做：逐字动画、闪烁光标、悬停上浮、脉冲/抖动。全局 `MotionConfig reducedMotion="user"`。

## 阶段 3 要改的规则（文档统一更新时一起做）

> **2026-11-28 更新**：下面 4 条里，前 3 条**已完成**（提交 `4d5c920`），
> 第 4 条**未做**（见末尾）。

- ✅ `AGENTS.md` §2/§8/§11/§13/§16：新增 `components/shell`、
  `components/argus` 目录；token 真源改为 `globals.css` 的 `@theme inline`；
  补 motion / lucide-react / tw-animate-css 依赖；图标规则改为**混合策略**
- ✅ `docs/CONVENTIONS.md`、`apps/web/CONTRIBUTING.md`：token 速查表与字号表，
  两套 token 分开列
- ✅ `docs/STRUCTURE.md`：补共享层目录、改版页 / 旧页的样式约定、图标来源
- ❌ `.claude/rules/web.md` **W1/W2/W6**：**未改**——该文件在 `.claude/` 下，
  hook 禁止自动写入，需要用户明确放行。

  要改的内容（已想清楚，等放行）：

  - **W6**：图标来源从「只用 Material Symbols」改为「**混合策略**」——
    改版页的通用 UI 图标用 `lucide-react`，与画板形状不一致的用自绘 SVG
    模块（`explore/icons.tsx` / `LibraryIcons/` / `SettingsIcons/`），
    旧页面保留 Material Symbols。
    **注意：实际实现不是「改版页全用 lucide」**（那是本节的原计划）——
    画板要求形状一致，lucide 的 Check / TriangleAlert / Globe / Eye 等
    与画板不同，所以抽了三个自绘模块。写规则时要按这个写。
  - **W1**：文件夹形式保留，但加一条例外——三个图标模块是「一组画板 SVG」
    的集合，不是组件，不属于 W1 的范畴。
  - **W2**：从「样式用 `.module.css`」改为「**改版页只用 Tailwind、不建
    CSS 文件；旧页保留 `.module.css`**」。

  **不改的后果**：下次 `/code-review` 会按旧 W2 把改版页「不建 CSS 文件」
  报成违规（假阳性），按旧 W6 把 lucide / 自绘 SVG 报成违规。

## 已定的路由去留

- `/dashboard`（研究看板）：**保留路由，不进新侧边栏**（已定决策 3）。
  设计稿没有这一项；404 页的「返回首页」按钮仍指向它。
- `/explore`：侧边栏的「新研究」按钮指向它，可达。
- `ServiceStatusCard` / `SessionBadge` / `ServiceStatusPill`：旧外壳删除后
  0 引用，**已删**（`UserMenu` 已覆盖用户标识；设计稿侧边栏底部不画服务状态）。
- `dashboard/components/Sidebar` 与 `dashboard/components/TopBar`：master 上
  就已是死代码（旧 layout 用的是 `(dashboard)/components/`），**本次不动**——
  既有存量问题，不在改版范围内。
