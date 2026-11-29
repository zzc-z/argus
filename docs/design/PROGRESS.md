# UI 改版进度记录

> 2026-11-28。给接手的新会话读——**先读这份，再读 `IMPLEMENTATION-PLAN.md`**。
> 最后更新：2026-11-28 22:50（阶段 2 全部完成：CR / 视觉审查 / 差距盘点 / 文档更新）

## 一句话状态

**阶段 0（地基）+ CR 两轮已 merge 进 master**（`6d4889a`）。**阶段 1 三页全部完成并合进
master**：1A 研究页、1B 资料库（`bc92183`）、1C 设置（`cf883d6`）。三页不再有
`.module.css` 与 Material 图标。

**阶段 2 全部完成**：

- ✅ **视觉还原批次**已提交（见下方「视觉还原批次」）
- ✅ **`/code-review high`（`6d4889a..HEAD`）**：10 条发现，逐条独立核实后
  **全部成立**，已修完（`dd6b18b`）
- ✅ **「新建会话」既有 bug**（点了回不到空白页）已修（`db9655f`）
- ✅ **视觉 + 动效审查**（103 文件）：11 条成立，已修（`f3cc9d7`）——
  暗色描边失效、reduced-motion 只覆盖了一半、thinking 事件未接入、
  空状态模板浮层、类型筛选缺两项、弹窗缺 aria-modal
- ✅ **设计稿差距盘点**：19 条记进 `docs/TODO-design-gaps.md`（`a615f19`）
- ✅ **阶段 3 文档统一更新**：`AGENTS.md` `apps/web/CONTRIBUTING.md`
  `docs/CONVENTIONS.md` `docs/STRUCTURE.md`（`4d5c920`）——**按实际实现写的**，
  不是照抄 IMPLEMENTATION-PLAN.md（计划里的图标策略与实现不符）

**未做**：`.claude/rules/web.md` 的 W1/W2/W6 仍按旧规则（组件形式 / `.module.css` /
Material Symbols 图标）——与改版后的实现不符。**该文件在 `.claude/` 下，
hook 禁止自动写入，需要用户明确放行**。不改的后果：下次 `/code-review` 会按
旧 W2 把改版页的 Tailwind 写法报成违规（假阳性）。
要改的具体内容已写进 `IMPLEMENTATION-PLAN.md` 的「阶段 3 要改的规则」节。

## 视觉还原批次（已提交）

上一 session（`5902f06c`）+ 本 session 收尾，把设计稿画板里的**精确值**逐项搬进代码
（取的是 `docs/design/handoff/` 里的 `*.dc.html` 画板，不是凭感觉调）。

- **规模**：45 个已跟踪文件改动 + 6 个新增未跟踪路径
  （`explore/icons.tsx`、`explore/sources.ts`、`library/components/LibraryIcons/`、
  `library/components/LibraryPager/`、`library/lib/styles.ts`、
  `settings/components/SettingsIcons/`）
- **方向**：
  - 删掉 4 个 `.module.css`（`QueueMonitor` / `UploadDropZone` / `UrlRssTabs` 等），
    改成 Tailwind + 设计 token
  - `explore/steps.ts` 的耗时展示从「累计秒数」改成**实时时钟**（`分:秒`），
    并新增 `explore/formatElapsed.ts`
  - `components/shell/{Sidebar,Toolbar,AppShell}` + `lib/motion.ts` 按画板逐项还原
  - `globals.css` 补 token（`--caret-edge` 等）
  - 三页的画板内联 SVG 图标各自抽成模块（`explore/icons.tsx`、
    `library/components/LibraryIcons/`、`settings/components/SettingsIcons/`）——
    lucide 的同名图标形状与画板不一致，画板要求形状一致
- **门禁已跑过**：`tsc --noEmit` / `pnpm lint` / `pnpm build` 全过；
  全局 oxlint 剩 11 条**全是 HEAD 基线存量**（`explore/page.tsx` 10 条 +
  `explore/constants.ts` 1 条），本次改动没引入新问题

### 本 session 修掉的问题（视觉打磨带进来的）

| 问题 | 判据 |
| --- | --- |
| **表格 key 重复**（React 报「Each child in a list should have a unique key」） | `ReportBody` 的 `<th>` 用了列表项的 key（表格分支下是空数组 → 全 `undefined`），`<td>` 用了只覆盖表头的 key（第二行起复用表头的） |
| **来源卡溢出视口** | 后端给的是整段切片（实测 800+ 字符 / 340px 高），卡片底部超出视口 70px → 原文加 `max-h-[120px] overflow-hidden` |
| **`recall` 表漏一档** | 后端公开来源的 `recall` 是「网页搜索」（`web_sources.py:350`），前端 `RECALL_TEXT` 没这档 → 卡片底部直接透出内部术语 |
| **模板图标是字符串** | `ResearchTemplate.icon` 被临时改成 `'layers'` / `'table'` / `'list'` 字符串，tsc 报错 → 改回组件类型 `GlyphIcon`，新增三个画板图标（`LayersIcon` / `TableIcon` / `ListIcon`） |
| **`doubtful` 从 `Set` 变 `Map` 后 3 个组件没跟上** | `ReportBody` / `ResearchReport` / `ResearchView` 的 prop 类型还是 `ReadonlySet<number>` |
| **空状态缺底部脚注** | 画板 `ResearchEmpty.dc.html:94` 有「内容由 AI 生成，结论请以引用原文为准」，只在非空状态实现了 |

### 阶段 2 的 CR（`/code-review high 6d4889a..HEAD`，已修完）

10 条发现，**逐条独立核实后全部成立**（不照抄 CR 的判断）：

| # | 位置 | 问题 | 修法 |
|---|---|---|---|
| 1 | `explore/page.tsx:926` | 「N 处存疑」按钮点了没反应——`doubtfulSentences` 无条件传给 `ReportBody`，`showDoubtful` 根本没参与这条链路 | 受 `showDoubtful` 控制；补画板的提示文案 |
| 2 | `explore/steps.ts:53` | 后端 `lifecycle="failed"` 被画成 pending（灰圈「未开始」），失败信息全丢 | `StepStatus` 加 `failed` 态 + 琥珀叉号 |
| 3 | `explore/page.tsx:884` | `toProgressSteps(nodes, null)` → 正在跑的那一步**没有实时耗时** | 新增 `useRunClock` hook |
| 4 | `ResearchEmpty/index.tsx:119` | 三个不同语义的按钮（添加资料 / 检索范围 / 选择模板）**全接到 `onOpenTemplates`** | ⊕ →资料库链接；范围胶囊 → 静态说明（后端无 scope 字段） |
| 5 | `ResearchEmpty/index.tsx:65` | 空状态用自己的 `useState`，父级 `promptValue` 改不到它 → `?question=` 预填丢失 | 改受控 |
| 6 | `explore/page.tsx:958` | 「N 个来源」数的是**引用条数** | 按用户定的口径用引用数，文案改「N 处引用」；顺带接上死代码的来源胶囊图标 |
| 7 | `library/LibraryRow/index.tsx:80` | 行内进度条画**生效版**的阶段，组状态却按「组内最坏一条」算 | 同一条版本既决定状态也决定阶段 |
| 8 | `library/AddSourceDialog/index.tsx:138` | 弹窗关闭后轮询链不停（组件常驻，卸载清理帮不上忙） | 关闭时停掉所有链 |
| 9 | `explore/page.tsx:801` | 取消失败被 catch 吞掉，界面却切「已完成」 | 给用户一条错误提示 |
| 10 | `ResearchDetail/index.tsx:54` | 失败时仍写「报告已写完，每处引用都核对过」 | 失败 > 运行中 > 完成 分优先级 |

**另有一条 CR 漏了的**（我自己发现）：`explore/sources.ts` 的
`toProgressSources` / `uniqueSources` 是**死代码**——`ProgressCard` 的
`sources` prop 从没被传过，画板上那个叠放的来源图标胶囊根本没渲染。
与 #6 同根因，已一并修。

**CR 描述有误的一处**：#9 说「停止按钮在已完成时仍渲染」——不对，停止键只在
running 时出现（`disabled && onStop != null`）。但「取消失败静默」那部分是真的。

### 「新建会话」既有 bug（已修，`db9655f`）

点「新建会话」后 URL 上的 run 参数清掉了，但页面的 connect effect 会重跑
（`runId` 来自 `useSearchParams`，改 URL 会让它更新），无 id 时走「问后端
最近一轮」的回退，把刚才那一轮又接回来。

**后端救不了这个场**：已跑完的 run **不算「被取消」**（后端要留着它，用户刷新
页面时靠它重放报告），所以它在 `latest_for_user` 里照样会被返回。

修法在前端：加 `skipFallbackRef`。「新建会话」把它置上，之后无 id 时不再
回退；用户提新问题时（`start`）恢复回退能力——否则提完问题刷新，页面会一片
空白，用户以为白问了。

## 分支与提交

分支：`feat/ui-redesign`（从 master `9d86a69` 起）——**已 merge 进 master**（`6d4889a`）
提交范围：`ff91f69~1..be5afda`（20 个提交，阶段 0）

阶段 1 在 master 上继续做：

| 阶段 | 提交 | 内容 |
| --- | --- | --- |
| 1A | `9105590` `62fabd3` `b07ece1` `c95e26b` `abbab22` | 研究页改版：进度卡 / 引用来源卡 / 空状态 / 玻璃追问框 + 停止键 |
| 1B | `f458623` `18551bd`，合并 `bc92183` | 资料库改版：可展开文件列表 + 添加资料弹窗；`/add-sources` 删除并 308 到 `/library` |
| 1A 补 | `43ca81f` `c661c45` `9a5a570` | 引用校验面板 / 模板菜单 / 详情抽屉换 token；修「跑过一次研究后进不了空状态」 |
| 1C | `6bff8d7`，合并 `cf883d6` | 设置页改版：从上到下一整页 + 保存条；删旧组件与 view.ts 死映射 |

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

阶段 2 在 master 上继续做：

| 阶段 | 提交 | 内容 |
| --- | --- | --- |
| 视觉还原 | `702e8ef` | 三页按画板逐项还原 + 修视觉打磨带进来的 6 个问题（表格 key 重复 / 来源卡溢出 / recall 漏档 / 模板图标类型 / doubtful 类型 / 空状态脚注） |
| CR 修复 | `dd6b18b` | 阶段 2 的 `/code-review high` 10 条全修 |
| 修复 | `db9655f` | 「新建会话」点了回不到空白页 |
| 视觉修复 | `f3cc9d7` | 视觉审查：暗色描边 13 处 + reduced-motion + thinking 接入 + 空状态模板浮层 + 类型筛选 + aria-modal |
| 文档 | `4d5c920` | 阶段 3：`AGENTS.md` `apps/web/CONTRIBUTING.md` `docs/CONVENTIONS.md` `docs/STRUCTURE.md` 按实际实现更新 |
| 文档 | `a615f19` | `docs/TODO-design-gaps.md`：设计稿还原差距 19 条（A 后端缺数据 / B 已替代 / C 真待办） |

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

## 阶段 1 进行中

| 阶段 | 谁 | worktree / 分支 | 状态 |
| --- | --- | --- | --- |
| 1A 研究页 | 主会话 | master（直接改） | **已完成** |
| 1B 资料库 | Sonnet agent + 主会话收尾 | `/Users/zzc-z/argus-stage1-library` / `feat/stage1-library` | **已完成，已合进 master** |
| 1C 设置 | Sonnet agent（额度中断后续派）+ 主会话收尾 | `/Users/zzc-z/argus-stage1-settings` / `feat/stage1-settings` | **已完成，已合进 master** |

两个 worktree（`argus-stage1-library` / `argus-stage1-settings`）已无用，可删：
`git worktree remove ../argus-stage1-library && git worktree remove ../argus-stage1-settings`
（沙箱里跑不了，要在自己终端或放行后跑）。

1C 交付说明里的待定项（进 CR / 阶段 3 一并看）：
- 三个模型框是文本输入不是下拉——后端没有「可选模型列表」接口
- `SaveBar` 的 `nochange` 态不渲染，「没有需要保存的改动」改用 Toast
- 个人资料编辑：`PATCH /api/v1/me` 已备好，但 `UserContextValue` 类型没声明
  `updateProfile`，且编辑交互设计稿没画
- 检索索引告警文案改成「还有 N 个切片没建立检索索引」——后端只给切片数没有份数
- 旧版「核对模型与复杂任务模型相同」的警告没保留（设计稿说默认跟随）

1B 主会话收尾时修的两处（agent 写法会在实际使用中出错）：
- 上传新版本后弹窗立刻让点「设为生效版」，但上传返回 `pending`、后端对未建好索引的版本激活返回 409——改成弹窗轮询到 `indexed` 才可点
- 添加资料弹窗关闭时不刷新列表——改成关闭即刷新

1A 交付内容：

- `components/ReportBody/` — 正文（760px 单栏）+ 行内引用角标 + 存疑句子琥珀高亮
- `components/SourcePopover/` — 角标悬停弹出的来源卡（来源 / 标题 / 带绿线的原文 / 打开原文）
- `components/ResearchEmpty/` — 空状态（居中大输入框 + 三张模板卡 + 上次研究）
- `components/ResearchView` `ResearchReport` `ResearchDetail` `ResearchActions` — 渲染层拆分
- `steps.ts` — 后端 5 个 stage → 设计稿的五个**动作**步骤（智能体名进悬停提示）

**数据流一行没改**：SSE 事件处理、竞态令牌、原文拉取、错误分档、「上次研究」
的本地记录，全部与改版前一致。「校验未完成」与「全部通过」的区别保留
（`FaithfulnessPanel` 没动）。

**设计稿画了但后端给不出的**：分享按钮（不显示）、「正在对照 N 份资料」
（改用本轮工具轨迹 + 引用数，不编数字）、五步里的「角色标签」（不显示）。

接下来：

1. `/code-review high`（≤2 轮），范围 `6d4889a..HEAD`
2. 视觉 / 动效审查
3. 阶段 3 文档统一更新（清单见 `IMPLEMENTATION-PLAN.md` 的「阶段 3 要改的规则」）

### 派 agent 时的三个约束（别踩）

- **auto mode 会终止后台 agent 的 Bash** → agent 不能自己跑 lint/tsc/build/截图。
  让它只写代码 + 写交付说明，**主会话代跑门禁**。
- **worktree 里没有 `node_modules`**（pnpm store 不可写，装不了）→ agent 连
  tsc 都跑不了，别让它们试。门禁一律主会话代跑：临时把主仓库的
  `node_modules` 与 `apps/web/node_modules` **软链**进 worktree 就能跑，
  跑完 `unlink` 掉（软链不被 `node_modules/` 规则忽略，别误提交）。
- **并行 agent 会一起吃套餐额度**：两个 Sonnet agent 同时跑，把 5 小时窗口
  打满（429）后双双中断。下次并行前先看额度余量。
- **共用层已冻结**：`components/ui`、`components/shell`、`components/argus`、
  `lib/motion.ts`、`app/globals.css`、`lib/api/sse.ts`。agent 缺组件要写进交付说明，
  由主会话补，不要让 agent 改这些。

### 全局门禁（`~/.claude/quality/prek.yaml`）对 React 代码卡得很紧

agent 写代码时就要按这些来（不然主会话代跑时要返工）：

| 规则 | 判据 |
| --- | --- |
| `no-restricted-imports` | 不许 `import * as React`、`useMemo`、`useCallback` |
| `react-doctor/no-array-index-as-key` | key 不许用数组下标——用内容派生的（`${内容}#${次数}`） |
| `eslint/no-nested-ternary` | 不许嵌套三元——查表代替 |
| `react/no-object-type-as-default-prop` | 默认 prop 不许是数组字面量——用模块级常量 |
| `unicorn/no-array-sort` | 用 `.toSorted()` 不用 `.sort()` |
| `sonarjs/no-inconsistent-returns` | 函数返回值要么全 `return 值`、要么全裸 `return` |
| `sonarjs/max-union-size` | 类型联合 >2 个成员就报——用 `Record` 查表绕开 |
| `react-doctor/no-tiny-text` | 字号 ≥ 12px |
| `github/a11y-no-title-attribute` | 不用 `title` 属性——用 `aria-label` |
| `eslint/complexity` / `sonarjs/cognitive-complexity` | 函数复杂度 ≤ 20——超了就拆组件 |

**判基线的办法**：改之前先跑一遍旧文件，拿到「本来就有的」那些条，
只修自己新增的。例如 1A 的 `page.tsx` 基线是 12 条，改完还是 12 条
（还少了两条），说明没引入新问题。

## 验证方式

- 门禁：后端 `ruff check app/ tests/ alembic/` + `uv run mypy app/`；
  前端 `pnpm lint` + `pnpm exec tsc --noEmit` + `pnpm build`
- **全局门禁也要跑**：`~/.claude/quality/node_modules/.bin/prek run -q -c
  ~/.claude/quality/prek.yaml --files <文件>`（项目自己的 eslint 只查
  `app components lib`，不查全局那套 ultracite 规则）
- 后端全量测试基线：**97 failed / 961 passed**（那 97 个是既有的、需要真实
  `ANTHROPIC_API_KEY`，不是本次引入）。改版新增 33 个用例全过。
- 浏览器实测：侧边栏高亮、面板滚动、explore 高度、字体、暗色切换、重定向
- **dev server 只能开一个**，端口必须 3000（后端 CORS 只放行
  `http://localhost:3000`）。后端要 `--host 0.0.0.0` 或 `127.0.0.1`，
  `localhost` 在这台机器解析到 `::1` 而 uvicorn 只听 IPv4 → 连不上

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
