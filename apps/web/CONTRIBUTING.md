# apps/web — 前端贡献指南

## 1. 环境要求

- **Node.js** ≥ 20
- **pnpm** ≥ 9
- 沙盒 / 网络限制 npm registry 时：`pnpm config set registry https://registry.npmmirror.com`

## 2. 安装

```bash
cd <仓库根目录>
pnpm install

# 只装 web
cd apps/web && pnpm install
```

## 3. 目录结构

```
apps/web/
├── app/                              # Next.js App Router（无 app/api/ 路由，只调后端）
│   ├── layout.tsx                    # 根 layout，含 metadata + next/font + body className
│   ├── globals.css                   # **token 真源**（@theme inline + 主题变量 + Material Symbols @font-face）
│   ├── icon.svg                      # favicon
│   ├── (auth)/login/                 # 登录页（12 个子组件）
│   ├── (dashboard)/                  # 主应用（layout = NewShell + AuthGuard）
│   │   ├── explore/                  # 研究页（改版页：Tailwind + 设计 token）
│   │   ├── library/                  # 资料库（改版页）
│   │   ├── settings/                 # 设置页（改版页）
│   │   ├── report/[id]/              # 报告详情（改版页，复用研究页组件）
│   │   ├── reports/                  # 研究记录（改版页，2026-11-29 重做）
│   │   ├── dashboard/ notifications/ error-404/
│   │   │                             # 旧页（保留 .module.css，本次未改）
│   │   └── components/               # AuthGuard / NewShell / UserMenu / QuickKeys
│   └── (error)/error-500/            # 500 错误页
├── public/                           # 静态资源
│   └── fonts/material-symbols-outlined.woff2   # Material Symbols 本地字体（旧页用）
├── eslint.config.mjs                 # ESLint flat config
├── commitlint.config.mjs             # commitlint 规则
├── .prettierignore                   # Prettier 忽略（**没有 prettier 配置文件，用默认值**）
├── .husky/                           # git hooks
│   ├── pre-commit                    # 跑 pnpm run lint + tsc --noEmit（后端门禁仅在改了 apps/api/* 时跑）
│   └── commit-msg                    # 跑 commitlint
├── package.json                      # deps + devDeps + scripts
├── tsconfig.json                     # TypeScript 配置
├── next.config.js                    # Next.js 配置
├── postcss.config.js                 # PostCSS + @tailwindcss/postcss（**无 autoprefixer**）
├── components.json                   # shadcn CLI 配置（new-york + baseColor:custom + cssVariables:true）
│                                     # **tailwind.config 置空**——Tailwind v4 配置在 globals.css 里
├── lib/                              # 共享层
│   ├── api/                          # client.ts（fetch 封装）+ sse.ts + 各域类型与调用
│   ├── auth/                         # UserContext.tsx（登录态，含 AuthStatus 四态）
│   ├── notifications/                # NotificationsContext.tsx
│   ├── theme/                        # ThemeContext.tsx
│   ├── hooks/                        # useStickToBottom.ts
│   ├── markdown/                     # parse.ts
│   ├── motion.ts                     # 全站动效预设（时长/缓动/入场/错开/折叠）
│   └── utils.ts                      # cn = twMerge(clsx(...))
└── components/                       # 业务组件
    ├── ui/                           # shadcn CLI 装的组件（Button/Card/Input/Label/Badge/Separator）
    │                                 # 绝对禁止手改，统一走 pnpm dlx shadcn@latest add
    ├── shell/                        # 新外壳（改版页共用）：AppShell/Sidebar/Toolbar/MotionProvider
    ├── argus/                        # 领域组件（改版页共用）：ProgressCard/CitationBadge/SaveBar/SourceIcon
    └── common/                       # 自建公共组件，12 个（一个组件一个文件夹）
```

**没有 `tailwind.config.ts`**——Tailwind v4（4.3.5）把配置搬进了
`app/globals.css` 的 `@theme inline`。

## 4. 开发命令

```bash
pnpm dev                              # 起 Next.js dev server（--webpack）
pnpm dev:turbopack                    # 起 dev server（Turbopack）
pnpm build                            # production build
pnpm start                            # 跑 production server
pnpm lint                             # eslint app components lib
pnpm format                           # prettier --write
pnpm format:check                     # prettier --check（CI 用）
pnpm exec tsc --noEmit                # 类型检查（**必须带 exec**，见下）
pnpm dlx shadcn@latest add <name>     # 加新 shadcn 组件到 components/ui/（自动装 peer deps）
```

**没有 `lint:fix` / `typecheck` script。** `pnpm tsc --noEmit` 是**空命令**——
package.json 里没有 `tsc` script，它会打印「None of the selected packages has a
"tsc" script」然后退出码 0，什么都没跑。类型检查必须写 `pnpm exec tsc --noEmit`。

## 5. 提交前自检 (CLAUDE.md §1.2)

函数 ≤50 行 / 文件 ≤800 行 / 嵌套 ≤4 层 / 不可变 mutation / 命名一致。

提交前自检 5 条：

1. 删除走不到的 if 分支
2. 删除未引用的 import
3. 删除同时存在的旧路径
4. Token 预算：单任务 ≤4k，会话 ≤30k
5. 调研不超过 5 个回合——超过就停下来问用户

## 6. shadcn/ui 组件用法

shadcn 不是 npm 包，是 **copy-paste ownership** 模式（源码所有权）。

**W1 已完成首次安装**（`components.json` + `lib/utils.ts` + `components/ui/{button,card,input,label}.tsx`），加新组件统一走：

```bash
pnpm dlx shadcn@latest add <name>     # 例：add dialog dropdown-menu select
```

CLI 自动做的事：

1. 下载组件源码到 `apps/web/components/ui/`
2. 装 peer deps 到 `apps/web/package.json`
3. 不改 `globals.css`（因为 `components.json` 设了 `cssVariables: false`；Tailwind v4 已无 `tailwind.config.ts`）

**禁止**手动改 `apps/web/components/ui/` 下的文件——shadcn CLI 是唯一 source of truth，下次 add 会覆盖。

如果 `components.json` 被误删，重跑 `pnpm dlx shadcn@latest init --yes` 重建（不会覆盖 `components/ui/`）。

## 7. 设计 token 使用规范

**token 真源：`app/globals.css`**（Tailwind v4 把配置搬进了 CSS，
**没有 `tailwind.config.ts`**）。两套并存，命名互不重名。

### 旧页（Material token）

- 颜色：`bg-primary` / `text-on-surface` / `border-outline-variant` 等 47 个
  （`@theme` 段的 `theme.extend.colors` 那一份）
- 字号：`text-body-sm` / `text-headline-md` / `text-label-sm` 等 11 个
- 字体家族：`font-body-sm` / `font-headline-md` / `font-label-sm` 等 11 个

### 改版页（设计 token，`@theme inline` 映射）

- **背景**：`bg-panel` `bg-surface` `bg-subtle` `bg-muted` `bg-selected` `bg-glass` `bg-card` `bg-chip`
- **文字**：`text-title` `text-body` `text-body-secondary` `text-body-tertiary` `text-control` `text-quiet`
- **语义色**：`text-evidence` `text-evidence-text` `bg-evidence-tint` `text-evidence-highlight` `text-caution` `bg-caution-bg`
  （绿 = 可用 / 已核对 / 可引用；琥珀 = 需要处理）
- **主按钮**：`bg-btn-primary` `text-btn-primary-text`
- **线**：`border-hairline` `border-divider` `border-strong`
- **侧边栏**：`bg-sidebar-active` `bg-sidebar-new` `text-sidebar-recent` `bg-sidebar-avatar` `bg-sidebar-kbd`
- **字号**：`text-fs-title`(26/36) `text-fs-h2`(19/28) `text-fs-body`(16/29) `text-fs-ui`(13.5) `text-fs-caption`(12)
- **圆角**：`rounded-panel`(16) `rounded-card`(14) `rounded-composer`(22) `rounded-row`(10) `rounded-cite`(5) `rounded-pill`(999)
- **阴影**：`shadow-panel` `shadow-glass` `shadow-popover` `shadow-card` `shadow-chip` `shadow-savebar` `shadow-input` `shadow-select` `shadow-avatar` `shadow-btn-primary` `shadow-badge` `shadow-sidebar-active` `shadow-sidebar-new`
- **字体**：`font-ui`（Instrument Sans）

**禁止**直接用 `bg-[#XXXXXX]` / `bg-oklch(...)` hardcode 颜色——全部用 token。

**改版页里有大量 arbitrary 值**（`text-[13.5px]` `mt-[18px]` `px-[11px]` 等）——
那些是设计稿的**精确值**（`13px` 与 `13.5px` 在画板里是不同的值），
**照抄画板**即可，不是硬编码错误。

## 8. 图标（两套，按页面范围选）

### 旧页（`dashboard/` `notifications/` `login/`）

- 统一用 Google 字体 `Material Symbols Outlined`（已在 `app/layout.tsx` 引入，
  本地 woff2）。
- 图标的 name **优先在 design 12 个页面里找**（design/code.html）。
- 唯一封装组件：`<IconSpan name="..." size={16} />`
  （**强制 inline `style={{ fontSize }}`**——`text-[Npx]` 在 route group 路径下
  会落回 24px）。
- size 档位：`13 / 14 / 15 / 16 / 18 / 20 / 22 / 24`。

### 改版页（`explore/` `library/` `settings/` `components/shell/` `components/argus/`）

**混合策略**：

- **通用 UI 图标用 `lucide-react`**（1.81.0）——`ChevronDown` `X` `Plus`
  `ChevronsUpDown` `ArrowUp` `ChevronLeft` `ChevronRight` 等。
- **与画板形状不一致的用自绘 SVG 模块**——path **逐字取自设计稿**的
  `.dc.html` 内联 SVG（viewBox 24，描边 `currentColor`）：
  - `app/(dashboard)/explore/icons.tsx`
  - `app/(dashboard)/library/components/LibraryIcons/`
  - `app/(dashboard)/settings/components/SettingsIcons/`
- 自绘模块的 props：`size`（必填 px）+ `strokeWidth`（必填）+ `className?`；
  `aria-hidden` 由模块内部固定。

**两页都禁止**：字符 emoji；自绘 SVG 里写死颜色（必须 `currentColor`）。

## 9. 字体

- **旧页**：阿里巴巴普惠体（Alibaba PuHuiTi）通过阿里妈妈 Smart Font 远程加载
  - 远程加载：`app/layout.tsx` `<head>` 里的 `<link href="https://at.alicdn.com/t/c/font_你的ID.css">`
  - 字体声明：`globals.css` `@layer base` `html, body { font-family: 'AlibabaPuHuiTi', system-ui, ... }`
- **改版页**：**Instrument Sans**（`next/font/google`，拉丁字母与数字），
  走 `font-ui` 类；中文回落系统字体栈。另有 Geist / Inter / JetBrains Mono
  按需在 `app/layout.tsx` 里引入。

## 10. 命名边界

- **组件文件**：`PascalCase.tsx`（如 `LoginForm.tsx`）
- **工具函数**：`camelCase.ts`（如 `formatDate.ts`）
- **常量**：`UPPER_SNAKE_CASE.ts`（如 `API_ENDPOINTS.ts`）
- **路由**：`kebab-case`（如 `/login-form`）
- **shadcn 组件**：`kebab-case.tsx`（如 `button.tsx`，CLI 强制）

## 11. 状态管理边界

- **本地状态**：React useState（仅组件内部）
- **跨组件**：Context API（轻量）
- **跨路由**：URL params（Next.js searchParams）
- **服务端状态**：`lib/api/*` 的 fetch 封装 + `useState` / `useEffect`；Effect 里用
  `AbortController` 或请求序号作废旧响应（全项目统一这么做）
- **没装** SWR / React Query / Zustand / Redux / MobX——import 会构建失败（根 `CLAUDE.md` §1）

## 12. a11y 基线

- 所有 `<button>` 必须有 `aria-label` 或可见文字
- 所有 `<img>` 必须有 `alt`
- 所有 `<input>` 必须关联 `<label htmlFor="...">`
- 颜色对比度 ≥ 4.5:1（WCAG AA）
- 键盘导航：Tab / Enter / Esc / Arrow keys 全可用

### 12.1 已实测的缺口（2026-11-21）

上面 5 条是**硬底线**，项目已守住。以下是实测出的**深度缺口**，逐条带
`file:line`，待办清单见
[`docs/TODO-frontend-a11y-platform-ui.md`](../../docs/TODO-frontend-a11y-platform-ui.md)：

- 无 skip link
- 无 polite `aria-live` 区域（只有 `role="alert"` 与 1 处 `role="status"`）
- `prefers-reduced-motion` 覆盖 1/85 个 css 文件
- `prefers-contrast` / `forced-colors` 覆盖 0
- 3 处 `:focus` 而非 `:focus-visible`（EmailInput / SsoPanel / UrlRssTabs）
- 弹层无 focus trap / 焦点不归还（Esc 只有 1 处处理）

### 12.2 平台 UI 原语

`SlashCommandPopover` 与 `UserMenu` 手写了 listbox / menu 的 a11y 语义，但：

- SlashCommandPopover 缺 `aria-activedescendant`（读屏不知道当前高亮第几项）
- UserMenu 声明 `role="menu"` 却无方向键导航
- UserMenu 的注释声称用 `matchMedia` 排除纯 hover 指针类型——**该实现不存在**

**写新的浮层组件前**先查全局的 `modern-web-guidance` 插件（`<dialog>` / popover
/ anchor positioning 原生方案），用法与边界见 `AGENTS.md §10.1`。

## 13. 测试

待 Vitest / React Testing Library 启用后配。本期 W1 仅 `apps/api/tests/test_smoke.py`（pytest）。

## 14. 部署

待 Vercel / 阿里云启用后配。本期 W1 仅本地 dev。

## 15. 特殊配置文件作用

| 文件                   | 作用                                                                                                              | 谁维护               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------- |
| `eslint.config.mjs`    | ESLint 9 flat config：@eslint/js + eslint-config-next + typescript-eslint（含 `react-hooks/exhaustive-deps: error`） | 改 lint 规则时       |
| `.prettierignore`      | Prettier 忽略：`.next` / `node_modules` / `out` / `dist` / `coverage` / 锁文件                                  | 加新忽略项时         |
| `commitlint.config.mjs` | commitlint 规则：Conventional Commits；`scope-enum` 已关闭（scope 可选），header 上限 100 字符                  | 改 commit 规范时     |
| `.husky/pre-commit`    | husky git hook：前端 `pnpm run lint` + `pnpm exec tsc --noEmit`；后端仅在 staged 含 `apps/api/*` 时跑 ruff + mypy | 改 pre-commit 行为时 |
| `.husky/commit-msg`    | husky git hook：跑 `pnpm exec commitlint --edit "$1"`                                                             | 改 commit msg 行为时 |
| `components.json`      | shadcn/ui 配置：new-york 风格 / RSC / TSX / `baseColor: custom` / `cssVariables: true` / aliases / **`tailwind.config` 置空**（Tailwind v4） | 改 shadcn 风格时     |
| `lib/utils.ts`         | `cn = twMerge(clsx(...))` helper（由 shadcn CLI 自动生成）                                                        | 改 cn helper 时      |
| `app/globals.css`      | **token 真源**：`@theme inline`（Tailwind v4 的配置）+ 亮/暗主题变量 + Material Symbols `@font-face`。**没有 `tailwind.config.ts`** | 改设计 token 时 |
| `lib/motion.ts`        | 全站动效预设：时长（enter/fold/hover）/ 缓动 / 入场 / 错开 / 折叠。组件里不写散落的数字                     | 改动效节奏时         |

**Prettier 没有配置文件**——只有 `.prettierignore`，其余走 Prettier 默认值。

## 16. 链接

- [CLAUDE.md 根配置](../../CLAUDE.md)
- [AGENTS.md（仓库根）](../../AGENTS.md)
- [apps/api/CONTRIBUTING.md](../../apps/api/CONTRIBUTING.md)
- [docs/CONVENTIONS.md](../../docs/CONVENTIONS.md)
- [docs/TODO-frontend-a11y-platform-ui.md](../../docs/TODO-frontend-a11y-platform-ui.md)
- [prd/tech-stack.md](../../prd/tech-stack.md)
- [shadcn/ui 文档](https://ui.shadcn.com)
