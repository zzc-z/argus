# UI 改版进度记录

> 2026-11-28。给接手的新会话读——**先读这份，再读 `IMPLEMENTATION-PLAN.md`**。
> 最后更新：2026-11-28（阶段 0 + CR 两轮全部完成，待 merge 进 master）

## 一句话状态

**阶段 0（地基）已完成并通过 CR 两轮审查**，20 个提交在 `feat/ui-redesign` 分支上，
**尚未 merge 进 master**。下一步：merge → 派阶段 1 的两个 agent（资料库 / 设置）。

## 分支与提交

分支：`feat/ui-redesign`（从 master `9d86a69` 起）
提交范围：`ff91f69~1..HEAD`（20 个提交）

| 阶段 | 提交 | 内容 |
| --- | --- | --- |
| 0.1 | `ff91f69` | Tailwind CSS 3.4 → 4.3.5（官方 `@tailwindcss/upgrade` 迁移） |
| 0.2 | `dfb6817` | 设计 token 接入 `globals.css`（`@theme inline`）+ Instrument Sans + `lib/motion.ts` |
| 0.3 | `27e5610` | 7 个 shadcn 组件改用设计 token |
| 0.4 | `2af89c9` | `components/shell`（AppShell/Sidebar/Toolbar/MotionProvider）+ `components/argus`（ProgressCard/SaveBar/CitationBadge/SourceIcon）+ `lib/api/sse.ts` 补 `ThinkingEventV` |
| 0.5 | `bcf0681` | 新外壳接入 `(dashboard)/layout.tsx`；资料库改名 `/library` |
| 0.6 | `f98c5e6` | 后端 4 个端点 + 前端类型镜像 |
| — | `423be54` | 设计交付包与实施计划进仓库（`docs/design/`） |
| 修复 | `c0ebbc1` `f19ff35` `d26fa5a` `c29e618` `7ff7c82` `a291ff0` `04ea588` `f5f83ce` `0320112` `d3f44f0` `18f321e` | 自审 7 条 + CR 两轮 23 条 |

## 已完成的工作

### 阶段 0（地基，共用层已冻结）

- **Tailwind v4**：`tailwind.config.ts` 已删，配置并入 `globals.css` 的 `@theme`；
  PostCSS 换 `@tailwindcss/postcss`（移除 autoprefixer）。
- **设计 token**：亮/暗两套，映射成 Tailwind 工具类（`bg-panel` / `text-title` /
  `bg-evidence` / `rounded-card` …）。
- **新外壳**：侧边栏（228px）+ 内容面板（离窗 8px 圆角）+ 工具栏（54px）。
- **领域组件**：进度卡、引用角标、保存条、来源图标（阶段 1 的页面 agent 直接用）。
- **后端 4 个新端点**：
  - `GET /api/v1/sources/{id}/versions` — 同组版本清单
  - `POST /api/v1/sources/{id}/versions` — 上传新版本（归同组、版本号+1、**不自动生效**）
  - `GET /api/v1/sources/{id}/citations` — 引用它的研究 + 被引页码
  - `PATCH /api/v1/me` — 改展示名与头像地址
  - 配套迁移 `b2c3d4e5f6a7`（`sources.auto_activate` 列）

### CR 两轮（已完成）

第一轮 12 条 + 第二轮 11 条，**全部核实**，修了 23 条。其中两条是我修正了 CR 的判断：

- **版本清单列 pending/failed 版本**：判定**不是 bug**——清单回答「有哪些版本」，
  激活回答「哪些能生效」，未索引版本激活返回 409 是正确行为。改 docstring 说明口径。
- **v4 默认色板缺失**：CR 说 `text-red-300` 还在，实际**它也缺**（补 `@theme` 后才有）。
  CR 列的另外 4 个类项目里 **0 处使用**，不生成是正常的。

### 自审发现（CR 范围外，7 条）

1. `create_version` 缺 `supersede_stale_pending`（重传同一文件会建两条 Source 都进检索池）
2. `group_id == None` 时版本号跨资料串（SQLAlchemy 把 `== None` 翻成 `IS NULL`）
3. 新外壳文字全是 Geist 不是 Instrument Sans（`font-ui` 只挂在 3 处）
4. `--font-ui: var(--font-ui)` 自引用
5. `--color-surface` 重复定义
6. 三个 shadow token 自引用
7. `dark:` 变体指向 `.dark` 类，但项目用 `data-theme`——**这个变体一直是死的**

## 环境注意事项（踩过的坑）

| 坑 | 说明 |
| --- | --- |
| **开发端口必须 3000** | 后端 CORS 只允许 `http://localhost:3000`（`apps/api/app/config.py:30`）。3100 上全是 fetch 失败。 |
| **`.env.local` 指向 IPv4** | 这台机器 `localhost` 解析到 `::1`，而 uvicorn 只监听 IPv4 → 连不上。已建 `apps/web/.env.local`：`NEXT_PUBLIC_API_BASE=http://127.0.0.1:8000` |
| **沙箱跑不了 build / pnpm install** | `~/Library/pnpm/store/v3` 不可写；`next build` 在沙箱内卡在 "Creating an optimized production build" 不产出。这两类命令要 `dangerouslyDisableSandbox: true`。 |
| **dev server 只能开一个** | Next 16 拒绝同目录第二个 dev server。要换端口得先 kill 旧的。 |
| **测试夹具已对齐生产** | `db_session` 现在是 `autoflush=False`（与 `app/db.py` 的 `SessionLocal` 同配置）。之前是 True → 有一类 bug 测试假绿。 |

### 三条通用教训（值得单独记）

**① 测试夹具的 session 配置必须跟生产一致，否则测试假绿。**
生产 `autoflush=False`、夹具默认 `True`，且 `api_db` fixture 把
`get_session` override 成 `db_session` 本身——所以端点拿到的也是那个
`autoflush=True` 的 session。「改了字段紧接着 SELECT 查它」在测试里查得到、
生产查不到。**判据**：session 工厂的每个非默认参数都要跟生产对齐；
修完确认新测试在修复前是红的。

**② CSS 变量的同名自引用：能用但依赖声明顺序。**
`@theme inline` 里 `--shadow-panel: var(--shadow-panel)` 这种自引用
不报错，只是解析结果取决于「后写的声明胜出」。**判据**：映射的源名与
目标名要不同（`--shadow-stack-panel` → `--shadow-panel`）；改完 grep
产物确认只有一条声明。

**③ 检查「某个类有没有生成」不能用 grep 单行匹配。**
我连续误判三次：`/` 被转义成 `\/`（第一次）、shell 转义没生效（第二次）、
只查了第一个 CSS chunk 而 Tailwind 工具类在另一个 chunk 里（第三次）。
**判据**：遍历**所有**产物文件 + 正确的转义 + 留边界（避免 `text-red-300`
匹配上 `text-red-3000`）；最可靠的验证是浏览器里 `getComputedStyle`。


## 路由去留（已定）

**`/dashboard`（研究看板）保留路由、不进新侧边栏**——这本来就是 IMPLEMENTATION-PLAN.md
的**已定决策 3**，后半截「待决」是同一件事的重复表述，现已合并。

连带处理：`ServiceStatusCard` / `SessionBadge` / `ServiceStatusPill` 因旧外壳删除而
0 引用，**已删**（`UserMenu` 已覆盖用户标识；设计稿侧边栏底部不画服务状态）。

`dashboard/components/Sidebar` 与 `TopBar` 在 master 上就已是死代码（旧 layout 用的是
`(dashboard)/components/`），**本次不动**——既有存量，不在改版范围。

## 接下来要做（阶段 1）

1. merge `feat/ui-redesign` 进 master
2. 从 master 拉两个 worktree，派两个 agent（Sonnet）并行：
   - **1B 资料库**：`app/(dashboard)/library/**` + 「添加资料」弹窗（`/add-sources` 页面删掉）
   - **1C 设置**：`app/(dashboard)/settings/**` + 保存条
3. **1A 研究页**由主会话做（`app/(dashboard)/explore/**`）
4. 阶段 2 合并 + CR + 视觉审查
5. 阶段 3 文档统一更新（清单见 `IMPLEMENTATION-PLAN.md` 的「阶段 3 要改的规则」）

### 派 agent 时的三个约束（别踩）

- **auto mode 会终止后台 agent 的 Bash** → agent 不能自己跑 lint/tsc/build/截图。
  让它只写代码 + 写交付说明，**主会话代跑门禁**。
- **共用层已冻结**：`components/ui`、`components/shell`、`components/argus`、
  `lib/motion.ts`、`app/globals.css`、`lib/api/sse.ts`。agent 缺组件要写进交付说明，
  由主会话补，不要让 agent 改这些。
- **worktree 从 master 拉**（不是从 `feat/ui-redesign`）——所以要先 merge。

## 验证方式

- 门禁：后端 `ruff check app/ tests/ alembic/` + `uv run mypy app/`；
  前端 `pnpm lint` + `pnpm exec tsc --noEmit` + `pnpm build`
- 后端全量测试基线：**97 failed / 961 passed**（那 97 个是既有的、需要真实
  `ANTHROPIC_API_KEY`，不是本次引入）。改版新增 33 个用例全过。
- 浏览器实测：侧边栏高亮、面板滚动、explore 高度、字体、暗色切换、重定向

## 关键文件

| 文件 | 作用 |
| --- | --- |
| `docs/design/IMPLEMENTATION-PLAN.md` | 实施计划（阶段划分、完成标准、后端缺口、动效清单、阶段 3 规则清单、待决事项） |
| `docs/design/handoff/README.md` | 设计交付包入口——**阶段 1 的 agent 先读这个** |
| `docs/design/handoff/docs/design-spec.md` | 设计说明（风格、配色、字体、每页结构与状态、动效与文案规则） |
| `docs/design/handoff/tokens/tokens.css` | 设计变量的**真源**（亮/暗两套） |
| `docs/design/handoff/components/` | 4 个共用组件的设计稿（Sidebar/Toolbar/CardV3/SaveBar） |
| `docs/design/handoff/screens/` | 3 页 11 张画板（research/library/settings） |
| `docs/design/handoff/dark/` | 暗色对照版（只作参考，实际用 tokens.css 切变量） |
