# 新模块实施计划：概览 / 知识图谱 / 研究空间

> 2026-11-29 由 Opus 编排，交给 Sonnet 按步骤实施。**按顺序做，每步做完跑「每步验收」再进下一步。**
> 设计稿：`docs/design/proposals/new-modules.html`（用户已评审通过，视觉与交互以它为准）。
> 后端一律不改（用户定的约定），后端要补的已记在 `docs/TODO-backend.md` BE-9 / BE-10 / BE-11。

## 0. 开工前必读（5 分钟）

1. `.claude/skills/project-conventions/SKILL.md`（两套页面的写法、token、门禁）
2. `.claude/rules/web.md`（W1 组件文件夹、W2 只用 Tailwind + token、W6 图标）
3. 本文 §2「门禁会拦的写法」——Sonnet 最容易在这里来回返工

## 1. 现状：哪些已经写好

| 文件 | 状态 | 说明 |
|---|---|---|
| `apps/web/lib/api/reports.ts` 的 `fetchAllReports` | ✅ 门禁过 | 先取第一页拿总数，其余页并发取，上限 1000 份 |
| `app/(dashboard)/overview/lib/stats.ts` | ✅ 门禁过 | 区间、合计、按天 / 按周分桶、时长与 Token 的中文写法 |
| `app/(dashboard)/overview/components/BarChart/` | ✅ 门禁过 | 手写 SVG 柱状图（单系列 / 堆叠），悬停浮层 |
| `app/(dashboard)/overview/page.tsx` | ✅ 门禁过，**tsc 未跑** | 概览页全部内容 |
| `lib/research/spaces.ts` | ✅ 门禁过 | 研究空间的本地存储（按用户分键）+ `claimReports` 认领 |
| `lib/research/draft.ts` | ✅ 门禁过 | 把提问草稿带到研究页（sessionStorage，读一次即删） |
| `app/(dashboard)/explore/page.tsx` | ✅ 已接草稿 | 挂载时 `takeResearchDraft()` 填进输入框 `promptValue`，不自动发送 |
| `app/globals.css` | ✅ | 新增 `--graph-research/mine/web/link`（亮暗两套，过了 dataviz 校验）与 `--color-graph-*` 映射 |
| `app/(dashboard)/graph/lib/build.ts` | ✅ 门禁过 | 报告 + 引用 → 节点与连线；闲置资料也是节点 |
| `app/(dashboard)/graph/lib/useForceLayout.ts` | ✅ 门禁过 | 手写力导布局，每帧把坐标快照成新 Map 放进 state |
| `app/(dashboard)/graph/components/GraphView/` | ⚠️ **还剩 3 个门禁错误** | 画布、平移缩放、拖节点、悬停高亮。修法见步骤 1 |

另外工作区里还有**上一轮没提交的侧边栏改动**（字色层次、底栏收进账户菜单、置顶会话），与本计划无关，
提交时单独成一个提交（见 §4）。

## 2. 门禁会拦的写法（先看这里）

全局门禁：`~/.claude/quality/node_modules/.bin/prek run -q -c ~/.claude/quality/prek.yaml --files <文件>`
（编辑后 hook 自动跑；用 Bash 改的文件要手动跑；**沙箱里跑不了，要关沙箱**）。本轮实际踩到的：

| 被拦的写法 | 改成 |
|---|---|
| `arr.reduce(...)`（`.ts` 文件里） | 模块级 `sumOf(values)` 小函数里用 `for…of` 累加 |
| `.filter().map()` 连用 | 一次 `flatMap`：`cond ? [x] : []` |
| `i++` | `i += 1` |
| `Math.sqrt(dx*dx+dy*dy)` | `Math.hypot(dx, dy)` |
| `await` 写在循环里 | 先拿总数，再 `Promise.all` 并发 |
| effect 里依赖了函数（`fit`、`layout.reheat`） | 用 React 19 的 `useEffectEvent` 包一层，effect 只依赖真正的触发值 |
| effect 依赖数组里有、但函数体里没用到的值 | 把这个值当参数传给 effect event：`onChange(linkDistance, visible.size)` |
| effect 里根据 props 变化去 `setState` | 改成命令式：父组件通过 `ref` 调方法（`useImperativeHandle`） |
| `role="group"` / `role="status"` | `<fieldset><legend className="sr-only">` / `<output>` |
| `title` 属性 | 删掉 |
| 模板字符串套模板字符串 | 拆成三元表达式 |
| `useEffect` 有的分支不 return | 每条路径都 return 清理函数，或改成 `el?.addEventListener` 不提前 return |
| `() => {}` 空函数 | 改写结构，不要空清理函数 |
| `key={i}`（数组下标） | 用稳定 id（如 `series.name`） |
| 渲染期读 `ref.current` | 放进 state，或只在事件 / effect 里读 |
| 同一表达式里超过 3 个 `&&` / `?:` | 抽成具名的判断函数 |

**豁免的写法**（必须单行、单规则、写理由）：
`// oxlint-disable-next-line <规则> -- <理由>`。JSX 里给属性豁免时，注释要紧贴在**被报的那一行**上面
（比如报在 `role="button"` 那行，就把注释写在属性列表里、`role` 的上一行）。

不能用：`useMemo` / `useCallback`（门禁拦导入）、`import * as React`、Zustand / SWR（没装）、新增依赖。

## 3. 步骤

### 步骤 1：修完 GraphView 的 3 个门禁错误

文件：`app/(dashboard)/graph/components/GraphView/index.tsx`

1. **第 77 行附近「extra effect dependencies」**：
   `useEffect(() => { onLayoutInputChange() }, [linkDistance, visible])` 的函数体没用到依赖。
   改成 `onLayoutInputChange(linkDistance, visible.size)`，effect event 签名接收这两个参数（可以不用它们）。
2. **`role="button"` 的 prefer-tag-over-role**：SVG 里不能放 `<button>`，豁免注释要移到 `role="button"`
   这一行的正上方（写在 JSX 属性之间），而不是 `<g` 那一行上方。
3. **第 117 行附近「no-adjust-state-on-prop-change」**：去掉 `centerRequest` 这个 prop 和对应 effect。
   改成命令式：
   - `GraphViewProps` 加 `ref?: Ref<GraphViewHandle>`（React 19 里 ref 就是普通 prop）
   - `export interface GraphViewHandle { centerOn: (id: string) => void; fit: () => void }`
   - 组件里 `useImperativeHandle(ref, () => ({ centerOn, fit }))`；`centerOn` 就是原来 `onCenterRequest` 的函数体
   - 页面里 `const viewRef = useRef<GraphViewHandle>(null)`，搜索命中 / 详情里点邻居时调 `viewRef.current?.centerOn(id)`

**验收**：门禁对该文件无输出。

### 步骤 2：知识图谱页面

新建：
- `app/(dashboard)/graph/page.tsx`
- `app/(dashboard)/graph/components/GraphFilters/index.tsx`
- `app/(dashboard)/graph/components/GraphDetail/index.tsx`

**取数**（page.tsx）：
1. `fetchReports({ limit: GRAPH_REPORT_LIMIT })`，`GRAPH_REPORT_LIMIT = 40`
2. 对这 40 份并发 `fetchReport(id)` 取 `citations`，**并发上限 6**（写一个小的分批函数：每批 6 个
   `Promise.all`，批与批之间顺序执行——注意 `await` 在循环里会被门禁拦，用 `for` + 豁免注释，
   理由写「分批限流，故意串行」；或者用递归）
3. 同时 `fetchSources()` 拿资料（用来补闲置资料、资料上传时间）
4. `buildGraph(details, sources.items)` → `data`；`neighborsOf(data)` → `neighbors`
5. `AbortController` + `cancelled` 标记，与 `reports/page.tsx` 的写法一致；401 不报（AuthGuard 处理）
6. 页面顶部一行说明（`text-body-tertiary`）：「图上是最近 40 次研究引用的资料。」
   ——如实说明范围，全量要等后端 BE-10

**状态**（page.tsx）：
- `shown: Record<NodeKind, boolean>`（三类显隐），`showIdle: boolean`（显示没被引用的资料），
  `linkDistance: number`（默认 90，范围 50–160），`spaceId: string | null`，`selectedId: string | null`
- `visible: Set<string>` 由前面几个**直接算出来**（不放 state）：类型被隐藏的不显示；`showIdle=false` 时
  `weight===0` 的来源节点不显示
- `emphasis`：选了空间时 = 该空间 `reportIds` 对应的 `researchKey` + `sourceIds` 对应的 `sourceKey`；
  空间数据来自 `useSpaces(user?.id)`（`useUser()` 拿 user）

**布局**（照设计稿）：
- `<Toolbar title="知识图谱" search searchPlaceholder="定位研究或资料" onSearch={...} />`
  ——`onSearch` 是每次输入都回调；回车定位不在 Toolbar 里，所以改成：输入时找第一个 `label` 包含关键字、
  且可见的节点，**有结果就 `setSelectedId` + `viewRef.current?.centerOn(id)`**（输入为空不动）
- 画布区：`relative flex-1 mx-2 mb-2 rounded-[12px] overflow-hidden`，背景是点阵：
  `bg-[radial-gradient(circle_at_1px_1px,var(--divider)_1px,transparent_0)] bg-size-[22px_22px] bg-panel`
- 页面高度要占满面板：外层 `flex h-full flex-col`（看一下 `AppShell` 的面板是 `overflow-y-auto`，
  图谱页不要让面板出滚动条——画布区用 `min-h-0 flex-1`，必要时外层 `h-full overflow-hidden`）
- `GraphView` 铺满画布区；`leftInset={260}`、`rightInset={selectedId ? 340 : 20}`

**GraphFilters**（左上角玻璃面板，宽 236px，`absolute top-3 left-3`）：
- 「显示」：三行开关按钮（`aria-pressed`），色点用 `bg-graph-research / bg-graph-mine / bg-graph-web`，
  右侧是该类节点数；关掉时色点变空心环、文字变 `text-disabled`
- 「研究空间」：原生 `<select>`（全部空间 + 每个空间名）。**没有任何空间时整块不显示**
- 「显示没被引用的资料」：开关（参考账户菜单 `UserMenu` 里的 `Switch` 外观）
- 「连线长度」：`<input type="range">`，`accent-[var(--green)]`
- 每个控件都要有可访问名

**GraphDetail**（右侧玻璃抽屉，宽 320px，`absolute top-3 right-3 bottom-3`，选中时滑入）：
- 动效用 `motion`：`AnimatePresence` + `m.aside`，x 方向滑入，`MotionConfig` 已在外壳开了 reducedMotion
- 头部：色点 + 类型名（`KIND_LABEL`），标题 16px semibold，右上角关闭按钮（`aria-label="关闭详情"`）
- 研究节点：胶囊「N 处引用」「N 份来源」；列表「引用了这些来源」（按 weight 降序，每行：色点、名称、
  「N 处」）；底部按钮「打开报告」→ `Link href={`/report/${reportId}`}`
- 来源节点：胶囊「被 N 次研究引用」（0 时写「还没被引用」）；有 `createdAt` 时一行「上传于 X 月 X 日」
  （公开网络写「登记于」）；列表「被这些研究引用」；底部按钮：公开网络 =「打开原文 ↗」
  （`<a target="_blank" rel="noreferrer noopener">`），你的资料 =「在资料库中查看」→ `/library`
- 列表里点一项：`onSelect(id)` + `centerOn(id)`
- Esc 关闭详情（`keydown` 监听挂在页面上，记得清理）

**空 / 错状态**：没有报告 → 居中「还没有研究，完成第一次研究后这里会画出它引用的资料」+「开始一次研究」
按钮（抄 `overview/page.tsx` 的 `EmptyState`）；取数失败 → `role="alert"` 的琥珀字。

**验收**：门禁无输出；`pnpm --filter web exec tsc --noEmit` 通过；浏览器打开 `/graph`
（dev server 用 `.claude/launch.json` 启动），console 无报错，能拖、能缩放、能点选。

### 步骤 3：研究空间列表页 `/spaces`

新建 `app/(dashboard)/spaces/page.tsx`、`app/(dashboard)/spaces/components/SpaceCard/index.tsx`、
`app/(dashboard)/spaces/components/NewSpaceForm/index.tsx`。

- 数据：`useSpaces(user?.id)`；卡片上的研究数 = `reportIds.length`、资料数 = `sourceIds.length`
- `<Toolbar title="研究空间" search searchPlaceholder="搜索空间" onSearch={setQuery} addLabel="新建空间" onAdd={...} />`
  （先看 `components/shell/Toolbar` 的 `addLabel` 按钮长什么样，够用就不另做按钮）
- 标题行：「你的研究空间」19px semibold + 一句说明（`text-body-tertiary`）：
  「一个课题一个空间：研究、资料和研究要求放在一起」
- 三列网格 `grid grid-cols-3 gap-3.5 max-w-[1040px] mx-auto`
- **SpaceCard**（整张卡是 `Link` 到 `/spaces/{id}`）：图标方块（34px，`bg-subtle`，里面 lucide `Boxes`）、
  名称 15px semibold、两行说明（`line-clamp-2`）、两个胶囊「N 次研究」「N 份资料」（**分开两个，不用中点拼接**）、
  右下「更新于 X」（复用 `reports/lib/dates.ts` 的 `rowTimeOf` 或同等写法）；悬停上浮 2px（回弹缓动，
  抄资料库空状态卡）；卡片右上角放一个 `SessionMenu` 风格的「⋯」→ 删除空间（二次确认：「只删空间本身，
  里面的研究和资料不会删」）——可以直接复用 `components/argus/SessionMenu`，`deleteTarget` 传「这个空间」，
  但它的确认文案写死了「报告与它的引用记录会一起删除」，**需要给 SessionMenu 加一个可选 prop
  `deleteHint?: string`** 覆盖那句话
- 最后一张虚线卡「新建空间」：点开在原位变成 **NewSpaceForm**（名称输入 1–60 字必填、说明 textarea ≤500 字、
  「创建」「取消」）；创建后 `router.push(`/spaces/${id}`)`
- 没有空间时：只显示虚线卡 + 上面的标题说明（这就是空状态）
- 底部一行说明（`text-[12px] text-body-tertiary`）：
  「空间先保存在这台设备的浏览器里，换浏览器或清除缓存会丢失；同步到账户即将支持。」——如实说明（BE-9）

**验收**：门禁、tsc 通过；能新建、能删除、刷新后还在。

### 步骤 4：空间详情页 `/spaces/[id]`

新建 `app/(dashboard)/spaces/[id]/page.tsx`、`app/(dashboard)/spaces/components/ItemPicker/index.tsx`。

- `useParams()` 取 id；`useSpaces` 里找不到 → 「这个空间不存在或已被删除」+ 返回 `/spaces` 的链接
- Toolbar：`title` 用空间名；面包屑效果做不了就只写空间名（`chevron` 可不开）
- 两栏：`grid grid-cols-[minmax(0,1fr)_300px] gap-7 max-w-[1120px] mx-auto`
- **左栏**：
  - 名称 26px semibold + 说明；右侧「编辑」按钮 → 原位变成输入框，保存走 `updateSpace`
  - **提问框**（玻璃底，`rounded-composer`）：textarea + 发送按钮。发送时：
    `updateSpace(id, { pending: [...space.pending, { question, at: Date.now() }] })` →
    `setResearchDraft(question)` → `router.push('/explore')`。研究页会把问题填进输入框，**用户在研究页确认发送**。
    问题前**不要**拼研究要求（会改变报告标题和会话归组）
  - 提问框下方胶囊：`只用空间里的 N 份资料`（灰色 + 小字「即将支持」，`aria-disabled`）、`公开网络`（灰色说明）
    ——如实：检索范围要等后端 BE-9
  - 标签页「研究 / 资料」（`role="tablist"`，方向键切换）。「结论」标签显示但禁用，标「即将支持」
  - 研究标签：`fetchAllReports()` 后，先跑 `claimReports(space, reports, Date.now())`，有返回就
    `updateSpace(id, patch)`（**在 effect 里调，因为它写的是 localStorage 不是 React state**）；
    再按 `reportIds` 过滤出报告，用 `groupThreads` 归组，列表行样式抄 `reports/components/RecordThread`
    （可以直接复用这个组件，`onDelete` 传「从空间移出」而不是删除报告——**注意**：RecordThread 的菜单写的是删除，
    复用时需要加 prop 控制；不想改它就自己写一个简单行：标题 Link + 引用数 + 用时 + 时间 +「移出」按钮）
  - 研究标签右上角「添加已有研究」→ ItemPicker（列出最近 100 份报告，复选，确定后合并进 `reportIds`）
  - 资料标签：按 `sourceIds` 从 `fetchSources()` 里取，每行：文件类型图标（复用资料库的
    `library/components/LibraryIcons` 或 `components/argus/SourceIcon`）、名称、「被引 N 次」、「移出」按钮；
    右上角「添加资料」→ ItemPicker（列出资料库里 `is_active` 的资料）
  - 空的研究标签：「这个空间还没有研究。在上面提问，或添加已有研究。」
- **右栏**（三张卡片）：
  - 研究要求：显示 `instructions`（空时灰字「写下这个课题每次研究都要遵守的要求，比如结论先行、注明数据来源」）；
    「编辑」→ textarea，保存走 `updateSpace`。卡片底部一行小字：「研究要求自动带进研究即将支持」（BE-9）
  - 空间资料：前 5 份 + 「共 N 份」
  - 关系图：一个按钮「在知识图谱中打开」→ `/graph?space={id}`；图谱页读 `useSearchParams().get('space')`
    作为 `spaceId` 的初始值（**步骤 2 要留这个口子**；`useSearchParams` 要包 `Suspense`，看 explore 页怎么做的）
- **ItemPicker**：用原生 `<dialog>`（`showModal()`，自带焦点陷阱与 Esc），列表 + 顶部搜索框 + 复选框 +
  「添加 N 项」按钮；样式玻璃底 `rounded-card shadow-popover`

**验收**：门禁、tsc 通过；新建空间 → 添加资料 → 添加已有研究 → 在空间里提问跳到研究页且输入框已填好 →
研究完成后回到空间，新报告自动出现在列表里。

### 步骤 5：侧边栏导航

文件：`components/shell/Sidebar/index.tsx` 的 `NAV_ITEMS`。顺序：**研究空间、知识图谱、资料库、概览**。

- 路由：`/spaces`、`/graph`、`/library`、`/overview`
- 图标照设计稿（`new-modules.html` 侧边栏里的内联 SVG，四格方块 / 三点连线 / 数据库 / 柱状图），
  沿用 Sidebar 里的 `Icon` 外壳（17px、线宽 1.7）。资料库的 path 不动
- `isActive` 已支持子路由（`/spaces/xxx` 会高亮研究空间）
- 改完更新 Sidebar 顶部注释里「导航」的说明

**验收**：四项都能点到、选中态正确。

### 步骤 6：收尾

1. `pnpm --filter web exec tsc --noEmit`、`pnpm --filter web lint`、全部新文件跑一遍全局门禁
2. 浏览器逐页过一遍（`/overview` `/graph` `/spaces` `/spaces/[id]`），看 console 和 network 有无报错；
   切暗色主题（账户菜单 → 深色模式）各看一眼
3. 改动 ≥5 个文件、跨模块 → 按全局规则跑 `/code-review`（medium），只报告不自动修，给用户定
4. 文档：
   - `docs/STRUCTURE.md`：目录与各页面数据来源加上三个新页面
   - `docs/design/PROGRESS.md`：「下一步」第 5 项标 ✅，写明哪些是本地存储 / 即将支持
   - `.claude/rules/web.md` W2 与 `project-conventions` skill 的改版页范围加上 `overview/` `graph/` `spaces/`
     （`.claude/` 下的文件**要先问用户**，hook 会拦 Edit）
5. 旧的 `/dashboard` 页（没有入口）要不要删 / 重定向到 `/overview`：**问用户，不要自己删**

## 3.5 空状态与边界状态（用户 2026-11-29 定稿）

设计稿：**`docs/design/proposals/empty-states.html`**（页面顶部三排按钮切换 15 屏，每屏下方有写法说明，
**做之前逐屏打开看**）。下面是每屏的硬性要求，做到对应页面时一并实现，不单列步骤。

通用规则：
- 标题讲「这个功能能帮我做什么」，不写「暂无数据」；文案照设计稿原样用
- 插画用 token 色块与 SVG 拼，不用位图；悬停时插画轻微散开（回弹弹簧，参考资料库空状态
  `library/components/LibraryEmptyState`），`motion-reduce` 时不动
- 示意 / 骨架图形一律 `aria-hidden`，读屏只读标题、说明和状态文字
- 不用呼吸灯、闪烁、流光、旋转加载；进度给真实数字，不用百分比进度条
- 琥珀色只用于「需要处理」（加载失败）

### 研究空间

| 状态 | 要求 |
|---|---|
| 还没有空间 | 三张叠放的空间卡 + 黑色加号（悬停两侧散开、加号转 90°）；标题「把一个课题收进一个空间」；主按钮「新建空间」；下方三步说明（放进资料 / 写下研究要求 / 在空间里提问）；最底一行本地存储说明 |
| 空间不存在 | **替换现在的「这个空间不存在或已被删除」**：虚线空卡 + 问号；标题「找不到这个空间」；正文说明「可能已被删除，或在别的设备 / 浏览器里」；主按钮「回到研究空间」、次按钮「新建空间」；工具栏标题写「研究空间 › 找不到这个空间」；**右上角「⋯」隐藏** |
| 空的空间（详情页） | 提问框照常可用；研究标签下是虚线框行内提示「这个空间还没有研究」+「添加已有研究」；资料标签同理；右栏三张卡都有占位说明，资料卡有虚线「从资料库添加」；说明为空时标题下写「还没有说明。添加说明」 |
| 搜索无结果 | 不放插画：一行粗体「没有名称或说明包含「xx」的空间」+ 一行建议 + 文字按钮「新建「xx」空间」（点了用关键词当名称）。研究记录页、图谱的搜索无结果沿用同一写法（图谱不给新建按钮） |

### 知识图谱

| 状态 | 判定 | 要求 |
|---|---|---|
| 还没有研究也没有资料 | 报告 0、资料 0 | 底图铺灰色示意关系图（固定种子随机点 + 就近连线），中间玻璃卡：彩色小图示 + 三类图例 + 「做完第一次研究，这里就会长出关系图」+「开始一次研究」「去资料库上传」 |
| 有资料、没研究 | 报告 0、资料 > 0 | **不弹大卡**，直接画资料孤立点（真实数据）；顶部胶囊「资料库里的 N 份资料还没被任何研究用到」+「用它们做一次研究」 |
| 筛选后没有节点 | 可见节点 0 且原因是显隐开关 | 画布中间一行粗体 + 一行原因 +「恢复全部显示」；筛选面板保持可见 |
| 选中的空间是空的 | 按空间筛选后该空间无研究无资料 | 灰色示意底图 + 「「空间名」里还没有研究和资料」+「打开这个空间」 |
| 加载中 | 逐份取引用期间 | 灰色示意底图 + 玻璃卡「正在整理引用关系」+「已读完 12 / 40 次研究的引用」+ 10 小段进度块；取到一部分可以先画 |
| 加载失败 | 部分或全部引用取失败 | 琥珀警示图标 + 「没能画出关系图」+ 失败 / 成功次数；「重试」只重取失败的；部分成功时次按钮「先看已取到的」 |

### 概览

| 状态 | 判定 | 要求 |
|---|---|---|
| **还没有研究（第二版）** | 报告 0 | 见下方「概览空状态第二版」 |
| 这段时间没有研究 | 报告 > 0，当前区间 0 | 结构照常；数字是真实 0（平均用时「—」）；数字卡小字给对比（「上个 7 天有 5 次」）；图表内写「近 7 天没有研究」+ 上一次研究日期；底部「看近 30 天」「开始一次研究」 |
| 只有很少研究 | 区间内 1–2 次 | 照常显示真实数据；数字卡小字换成「第一次研究」「只有这一次」（不做无意义的对比）；图表下一行轻提示「再做几次研究，趋势和排行才看得出来」，≥3 次不显示 |
| 加载中 | 取数期间 | 静态骨架占住数字卡与图表（页面不跳动）；底部 `role="status"` 文字「正在汇总 N 次研究…」 |
| 加载失败 | 取数失败 | 顶部琥珀提示条（`role="alert"`）原因 +「重试」；下面结构保留，全部「—」与灰柱，不显示假数据 |

**概览空状态第二版**（替换 `overview/page.tsx` 现在的 `EmptyState`）：
- 上半部分一张大卡（左右两栏）：
  - 左：标题「这里会汇总你的每一次研究」22px semibold + 说明「用了多久、花了多少 Token、引用了哪些资料，做完第一次研究就开始统计。」
  - 右：「开始使用」清单卡，右上「已完成 N / 3」，三项：
    1. **配置模型**：完成判定 = `fetchCredentials()`（`lib/api/settings.ts`）里 Anthropic 那一项 `configured === true`；
       完成时小字「Anthropic 密钥已配置」，未完成给按钮「去设置」→ `/settings`
    2. **上传资料**：完成判定 = `fetchSources()` 的 `total > 0`；完成时小字「资料库里有 N 份资料」+ 右侧文字链「再传几份」→ `/library`；
       未完成按钮「去上传」
    3. **完成第一次研究**：报告数 > 0（这一屏出现时必然未完成）；小字「大约 3 到 5 分钟，可以离开页面再回来」；按钮「开始研究」→ `/explore`
  - 已完成项：绿色实心圆 + 白勾，标题变次要色；未完成：空心圆 + 序号
  - **以上三个判定都是现成接口**，不要新增后端；凭据接口失败时那一项按「未完成」显示，不阻塞整页
- 下半部分「会统计这些」（小标题 13px `text-body-tertiary`）：
  - 四张**虚线框**数字卡，值是「—」，各配一句口径：研究次数「每完成一次研究算一次，追问也算」/ 平均用时「从提问到报告写完」/
    Token 用量「分输入和输出，按你配置的模型计」/ 引用「报告里每个角标算一处」
  - 两张虚线框示意图：「每天的研究次数」（灰色示意柱）、「最常被引用的资料」（灰色示意条）；右上角小标签「示意」；
    **不出现任何像真数据的数字**

## 4. 提交建议（用户说提交时再做）

分三个提交，先后顺序：
1. `feat(web): 侧边栏细化与置顶会话`——上一轮的 Sidebar / RecentList / UserMenu / SessionMenu / NewShell /
   AppShell / types / styles.ts / pins.ts / globals.css 的 `--sidebar-thread-text`，加 `TODO-backend.md` BE-8
2. `docs(design): 新模块设计稿与后端待办`——`docs/design/proposals/`、本文、`TODO-backend.md` BE-9–11、PROGRESS
3. `feat(web): 概览、知识图谱、研究空间`——其余

`globals.css` 两轮都改了，第 1 个提交只带 `--sidebar-thread-text` 那几行要用 `git add -p`；分不开就合进第 3 个提交并在
提交说明里写清楚。提交前 `git diff --cached` 自查没有无关改动；推送前先问用户。

## 5. 给 Sonnet 的提醒

- 拿不准就照**已写好的文件**的写法抄（`overview/page.tsx` 是完整的样板：取数、401、空状态、卡片阴影、动效）
- 设计稿里的文案原样用；数字缺失如实写「即将支持」，不做点了没反应的按钮
- 颜色只用 token 工具类（`bg-graph-mine`、`text-body-tertiary`…），不写 `#xxx`
- 每完成一步，在回复里写「完成 / 验证 / 剩余」
