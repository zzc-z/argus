# docs/CONVENTIONS.md — Argus 代码规范与设计约定

> 本文档是 AI 编程助手 + 代码 review 的核心参考。  
> **优先级**：`~/.claude/rules/{core,coding,tools}.md` > 本文档 > 个人习惯。

## 1. 代码质量 4 原则（Karpathy / Forrest Chang / CLAUDE.md §1.2）

1. **Think Before Coding** — 写代码前先想清楚；**有歧义就问而非假设**
2. **DRY** — 抽公共逻辑，禁止 copy-paste > 3 次
3. **YAGNI** — 不写将来才需要的功能
4. **Simple > Clever** — 2 个指头能做的事不用 3 个

## 2. 命名约定

- **文件 / 类 / React 组件**：`PascalCase.tsx`（如 `LoginForm.tsx`）
- **工具函数 / 变量**：`camelCase.ts`（如 `formatDate.ts`）
- **常量**：`UPPER_SNAKE_CASE.ts`（如 `API_ENDPOINTS.ts`）
- **路由**：`kebab-case`（如 `/login-form`）
- **shadcn 组件**：`kebab-case.tsx`（如 `button.tsx`，CLI 强制）
- **环境变量**：`SCREAMING_SNAKE_CASE`
- **数据库表**：`snake_case`（如 `users` / `research_reports`）
- **LangGraph node 名**：`snake_case`（如 `plan_agent` / `search_agent` / `synthesize_node`）

## 3. 函数 / 文件 / 嵌套 守则（CLAUDE.md §1.2）

- 单个函数 ≤ **50 行**（不含注释 / 空行）
- 单个文件 ≤ **800 行**
- JSX 嵌套 ≤ **4 层**（超出必须抽子组件）
- 不可变 mutation：`const` 优先；`let` 仅限 reducer / 计时器 / 累加器
- 删除走不到的 if 分支、未引用的 import、同时存在的旧路径
- Token 预算：单任务 ≤ 4k，会话 ≤ 30k

## 4. 状态管理边界

- 本地状态：React `useState`（仅组件内部）
- 跨路由：URL params（Next.js searchParams）
- 服务端状态：`fetch` + `useState`（**当前项目的实际做法**——`lib/api/*.ts` 封装请求，
  页面用 `useState` 存结果，见 `app/(dashboard)/reports/page.tsx`）
- 服务端会话：JWT access（15min） + refresh（30day）

**项目没有装 Zustand / SWR / React Query / Redux / MobX。** 写新代码时不要 import
它们——没有依赖，import 会直接构建失败。真需要全局状态时用 `Context API`
（当前无先例，属新增模式，需先说明理由）。

## 5. 图标（两套，按页面范围选）

### 旧页（`dashboard/` `reports/` `topics/` `notifications/` `report/` `login/`）

- 字体：Google `Material Symbols Outlined`，**本地 woff2**
  （`apps/web/public/fonts/material-symbols-outlined.woff2`，在 `globals.css` 里
  `@font-face` 声明为 `Material Symbols Outlined Local`）
- **唯一封装组件**：`<IconSpan name="..." size={16} />`
  （`apps/web/components/common/IconSpan/`）
- **强制 inline `style={{ fontSize }}`**——`text-[Npx]` arbitrary value 在
  route group 路径下不可靠，会落回 24px。`IconSpan` 已封装这一点
- size 档位：`13 / 14 / 15 / 16 / 18 / 20 / 22 / 24` 像素
- name 优先从 design 稿里找（design 稿源文件不在仓内）

### 改版页（`explore/` `library/` `settings/` `components/shell/` `components/argus/`）

**混合策略**：

- **通用 UI 图标用 `lucide-react`**（1.81.0，`sideEffects: false`）——
  `ChevronDown` `ChevronLeft` `ChevronRight` `ChevronUp` `X` `Plus`
  `ChevronsUpDown` `ArrowUp` 等
- **与画板形状不一致的用自绘 SVG 模块**，path **逐字取自设计稿**的
  `.dc.html` 内联 SVG（viewBox 24，描边 `currentColor`）：
  - `app/(dashboard)/explore/icons.tsx`
  - `app/(dashboard)/library/components/LibraryIcons/`
  - `app/(dashboard)/settings/components/SettingsIcons/`
- 自绘模块的 props：`size`（必填 px）+ `strokeWidth`（必填）+ `className?`；
  `aria-hidden` 由模块内部固定
- **禁止**：字符 emoji；自绘 SVG 里写死颜色（必须 `currentColor`）；
  用与画板不一致的图标替代

## 6. 字体

- 走 `next/font/google`：**Geist / Inter / JetBrains Mono**
- **唯一导入入口**：`app/layout.tsx`。Next 16 要求 `next/font/google` 全项目
  只能有一处 import（多处会 build 失败：`next/font/google queries have
  exactly one entry`）
- CSS 变量：`--font-geist` / `--font-inter` / `--font-jetbrains-mono`，
  页面里用 `var(--font-inter)` 引用，**不要在自己页面里再 import 一次**
- 旧页 fontFamily 11 个 token 基于 Geist / JetBrains Mono 定义（`globals.css` 的
  `@theme` 段；Tailwind v4 没有 `tailwind.config.ts`）

## 7. shadcn/ui 组件使用规范

### 7.1 安装方式

shadcn 是 copy-paste ownership 模式，通过 CLI 装包：

```bash
pnpm dlx shadcn@latest init --yes
pnpm dlx shadcn@latest add button card input label
```

### 7.2 必须用 shadcn/ui 的组件（不直接复制源码）

button / card / input / label / badge / sheet / dialog / select / switch / tabs / tooltip / dropdown-menu / accordion / avatar / skeleton / separator / checkbox / radio-group / textarea / form / popover / command / sonner / scroll-area / breadcrumb / pagination / sidebar / alert

### 7.3 token 适配

- button `variant="default"`：`bg-primary text-on-primary`
- button `variant="secondary"`：`bg-primary-container text-on-primary-container`
- button `variant="destructive"`：`bg-error text-on-error`
- button `variant="ghost"`：`hover:bg-surface-container`

### 7.4 禁止事项

- ❌ **直接复制 UI 库的源码**到本项目；使用 UI 库应通过 npm 装包引入
- ❌ 装 MUI / Chakra / Mantine / Ant Design / daisyui
- ❌ 手动改 `apps/web/components/ui/` 下的文件——shadcn CLI 是唯一 source of truth
- ❌ 在 `components/ui/` 下添加新文件（除非 shadcn CLI 添加）

### 7.5 允许的事

- ✅ 自己封装组件（如 `<MetricCard>` / `<LiveStreamLog>` / `<DAGNode>` 等业务组件）
- ✅ 把封装组件放到 `apps/web/components/`（业务组件）或 `apps/web/components/ui/`（被 shadcn CLI 管理的纯 UI 组件）

## 8. 颜色 token

**token 真源：`apps/web/app/globals.css`**（Tailwind v4 把配置搬进了 CSS，
`tailwind.config.ts` 已删）。**两套并存，命名互不重名**——按页面范围选。

### 旧页（Material token，50 个）

`@theme` 段（旧 Material 集）：

- 主色：`primary` / `primary-container` / `on-primary` / `on-primary-container` / `primary-fixed` / `on-primary-fixed` / `on-primary-fixed-variant` / `primary-fixed-dim`
- 第二色：`secondary` / `secondary-container` / `on-secondary` / `on-secondary-container` / `secondary-fixed` / `on-secondary-fixed` / `on-secondary-fixed-variant` / `secondary-fixed-dim`
- 第三色：`tertiary` / `tertiary-container` / `on-tertiary` / `on-tertiary-container` / `tertiary-fixed` / `on-tertiary-fixed` / `on-tertiary-fixed-variant` / `tertiary-fixed-dim`
- 错误色：`error` / `error-container` / `on-error` / `on-error-container`
- 成功色：`success-container` / `on-success-container`
- 表面色：`surface` / `surface-bright` / `surface-dim` / `surface-tint` / `surface-variant` / `surface-container-lowest` / `surface-container-low` / `surface-container` / `surface-container-high` / `surface-container-highest` / `on-surface` / `on-surface-variant` / `background` / `on-background`
- 描边：`outline` / `outline-variant`
- 反色：`inverse-surface` / `inverse-primary` / `inverse-on-surface`
- 项目自加：`brand`（含 `brand-hover` / `brand-ring` / `brand-subtle` 子键）

### 改版页（设计 token）

`@theme inline` 段映射成 Tailwind 类名：

- 背景：`bg-panel` `bg-surface` `bg-subtle` `bg-muted` `bg-selected` `bg-glass` `bg-card` `bg-chip`
- 文字：`text-title` `text-body` `text-body-secondary` `text-body-tertiary` `text-control` `text-quiet`
- 语义色：`text-evidence` `text-evidence-text` `bg-evidence-tint` `text-evidence-highlight`
  `text-caution` `bg-caution-bg`（绿 = 可用 / 已核对 / 可引用；琥珀 = 需要处理）
- 主按钮：`bg-btn-primary` `text-btn-primary-text`
- 线：`border-hairline` `border-divider` `border-strong`
- 侧边栏：`bg-sidebar-active` `bg-sidebar-new` `text-sidebar-recent` `bg-sidebar-avatar`

**两套都禁止**用 `bg-[#XXXXXX]` / `bg-oklch(...)` hardcode 颜色——全部用 token。

## 9. 字号 token

**旧页**（Material 集，11 个）：`text-headline-sm` / `text-headline-md` /
`text-headline-lg` / `text-headline-xl` / `text-headline-xl-mobile` /
`text-body-sm` / `text-body-md` / `text-body-lg` / `text-label-sm` /
`text-label-md` / `text-code`

**改版页**（设计集，5 个）：`text-fs-title`(26/36) / `text-fs-h2`(19/28) /
`text-fs-body`(16/29) / `text-fs-ui`(13.5) / `text-fs-caption`(12)

改版页里也有大量**直接写 arbitrary 值**的地方（`text-[13.5px]` `text-[12.5px]`
等）——那些是画板的精确值（`text-[13px]` 与 `text-[13.5px]` 在画板里是不同值），
**照抄画板**即可，不是硬编码错误。

## 10. 字体家族 token

**旧页**（Material 集，11 个）：`font-headline-xl-mobile` / `font-headline-xl` /
`font-headline-lg` / `font-headline-md` / `font-headline-sm` / `font-body-lg` /
`font-body-md` / `font-body-sm` / `font-label-md` / `font-label-sm` / `font-code`

**改版页**：`font-ui`（Instrument Sans）——改版设计稿的拉丁字母与数字字体。
其余语言（中文）回落到系统字体栈。

## 11. 间距 / 圆角 / 阴影

**间距**：Tailwind 标准档位（`gap-1` / `gap-2` / `px-3 py-2` …）。
改版页里也有大量 arbitrary 值（`mt-[18px]` `px-[11px]` 等）——**那些是画板的
精确值，照抄画板**，不是硬编码错误。

**圆角**：

- 旧页：`rounded-md`（按钮） / `rounded-lg`（卡片） / `rounded-full`（徽章、按钮 icon）
- 改版页（设计集）：`rounded-panel`(16px) / `rounded-card`(14px) /
  `rounded-composer`(22px) / `rounded-row`(10px) / `rounded-cite`(5px) /
  `rounded-pill`(999px)

**阴影**：

- 旧页：`shadow-sm`（卡片） / `shadow-md`（弹窗） / `shadow-lg`（模态）
- 改版页（设计集）：`shadow-panel` / `shadow-glass` / `shadow-popover` /
  `shadow-card` / `shadow-chip` / `shadow-savebar` / `shadow-btn-primary` /
  `shadow-input` / `shadow-select` / `shadow-avatar` / `shadow-badge` /
  `shadow-sidebar-active` / `shadow-sidebar-new` / `shadow-window-dot`

## 11.5 动效预设

**全部走 `apps/web/lib/motion.ts`**——组件里不写散落的时长数字。

- 时长：`DURATION.enter`(0.42s) / `DURATION.fold`(0.24s) / `DURATION.hover`(0.16s)
- 缓动：`EASE`（`[0.2, 0.7, 0.2, 1]`，对应 CSS 的 `--ease-out`）
- 变体：`enterVariants`（上移 6px + 淡入）/ `staggerContainer`（错开 50ms）/
  `collapseVariants`（高度 0 ↔ auto）/ `popoverVariants`（缩放淡入）
- 设计规范只允许两类动效：**入场**与**操作反馈**。逐字动画、闪烁光标、
  悬停上浮、脉冲 / 抖动**都不做**
- 全局 `MotionConfig reducedMotion="user"`（`components/shell/MotionProvider`）——
  系统开了「减少动态效果」时自动跳过位移 / 缩放

## 12. a11y 基线

- 所有 `<button>` 必须有 `aria-label` 或可见文字
- 所有 `<img>` 必须有 `alt`
- 所有 `<input>` 必须关联 `<label htmlFor="...">`
- 颜色对比度 ≥ 4.5:1（WCAG AA）
- 键盘导航：Tab / Enter / Esc / Arrow keys 全可用
- 焦点环：`focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary`

> 上面 6 条是**硬底线**，项目已守住。**已实测的深度缺口**（skip link、
> polite live region、`prefers-reduced-motion` / `forced-colors` 覆盖、
> 弹层 focus trap、平台 UI 原语的 a11y 语义）逐条带 `file:line` 列在
> [`TODO-frontend-a11y-platform-ui.md`](./TODO-frontend-a11y-platform-ui.md)——
> 写浮层组件或改 a11y 前先读它。

## 12.1 环境适配（当前覆盖不足）

| 媒体查询 | 用途 | 现状 |
|---|---|---|
| `prefers-reduced-motion` | 关闭非必要动效（vestibular disorders） | 85 个 css 文件里 1 处 |
| `prefers-contrast` | 强化低对比度描边与次要文字 | 0 处 |
| `forced-colors` | Windows 高对比度模式兜底 | 0 处 |
| `prefers-color-scheme` | 系统主题偏好 | **刻意不用**——本项目主题由 `html[data-theme]` 手动切换 |

**主题机制**：`globals.css` 的 `:root` **不**声明 `color-scheme`，
只有 `html[data-theme='dark']` 声明 `color-scheme: dark`。这是现状，
不是遗漏——但也意味着亮色模式下原生控件（滚动条、`<select>` 外观）会跟随
操作系统。修法见 TODO 文档 T1。

**`color-scheme` 与 `light-dark()`**：`light-dark()` 靠 computed `color-scheme`
判定，与本项目的手动 `data-theme` 切换**不通**——**不要在本项目用 `light-dark()`**。

## 13. 全局规则速查

- 本文档范围之外 → `~/.claude/rules/{core,coding,tools}.md`
- 前端开发流程 → `apps/web/CONTRIBUTING.md`
- 后端开发流程 → `apps/api/CONTRIBUTING.md`
- 前端 / 后端工具链 → `apps/{web,api}/CONTRIBUTING.md`；通用 lint 规则走全局质量门禁
- 前端已实测的 a11y / 主题 / 浮层缺口 → `docs/TODO-frontend-a11y-platform-ui.md`
- 现代 Web 指导插件的可用范围 → `AGENTS.md §10.1`
- PRD 设计文档 → `prd/`（只读）
