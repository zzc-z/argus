---
name: project-conventions
description: argus 项目的编码规范、Hard Gate、设计 token 与约定。任何写代码/改代码的动作前必读。请在以下场景使用：(1) 写新组件；(2) 改 UI 样式；(3) 重构现有代码；(4) 用户提到"按规范"或"按 argus 约定"。阅读 AGENTS.md、docs/CONVENTIONS.md、docs/STRUCTURE.md、docs/design/PROGRESS.md。
---

# argus project-conventions

> 写代码 / 改代码前走本 skill：先读下面的文档，再下笔。本 skill 只做速查，
> 细节以文档为准。（2026-11-29 按 UI 改版后的现状重写）

## 1. 必读清单

路径相对仓库根（当前工作副本在 `~/argus`；旧文档里的 `~/Desktop/argus` 已不存在）：

1. `docs/design/PROGRESS.md` — **交接入口**：现状、下一步、文档地图、环境坑
2. `AGENTS.md` — 项目硬配置（§6）、命令速查（§7）、token（§8）、图标（§13）、组件规范（§16）
3. `docs/CONVENTIONS.md` — 命名 / 嵌套 / 状态 / shadcn / a11y / token 速查
4. `docs/STRUCTURE.md` — 目录结构、各页面数据来源、改版页 vs 旧页
5. `.claude/rules/web.md` / `api.md` — 审查规则（写代码时同样要守）

## 2. 核心约束速查

### 2.1 技术栈

- 包管理：pnpm + Turborepo（monorepo）
- 前端：Next.js 16.3.7 + React 19.3 + **Tailwind v4.3.5**（配置在 `globals.css`，没有 `tailwind.config.ts`）
  + shadcn/ui（new-york）+ `motion` 14.14 + `lucide-react`
- 后端：Python ≥3.12 + uv + FastAPI + SQLite（`sqlite+aiosqlite`）+ sqlite-vec
  （**不是** pgvector / LangGraph / Mem0，见根 `CLAUDE.md` §1）
- **没装** Zustand / SWR / React Query / Redux / MobX——import 会构建失败

### 2.2 两套页面，两套写法（UI 改版 2026-11）

| | 改版页 | 旧页 |
|---|---|---|
| 范围 | `explore/` `report/[id]/` `reports/` `library/` `settings/`、`components/shell/` `components/argus/` | `dashboard/` `notifications/`、`(auth)/login/` |
| 样式 | **只用 Tailwind 工具类 + 设计 token，不建 CSS 文件** | 保留 `.module.css`（`var(--token-xxx, #fallback)`） |
| 组件文件夹 | `PascalCase/index.tsx` | `PascalCase/index.tsx` + `index.module.css` |
| 图标 | `lucide-react`；与画板形状不一致的用自绘 SVG 模块（`explore/icons.tsx` 等） | Material Symbols（`<IconSpan>`） |
| 设计依据 | `docs/design/handoff/`（`*.dc.html` 画板 + `tokens/tokens.css`）；研究记录页 `reports/` 没有画板，按同一套设计语言做 | 无设计稿 |

详细判据见 `.claude/rules/web.md` W1 / W2 / W6。

### 2.3 提交拦截

```
git commit → apps/web/.husky/pre-commit
  ├─ 总是跑：pnpm run lint + pnpm exec tsc --noEmit
  └─ staged 含 apps/api/* 时：uv run ruff check app/ tests/ + uv run mypy app/
→ commit-msg：commitlint（Conventional Commits，scope 可选，header ≤ 100 字符）
```

### 2.4 规则 → 出处（审查时引用）

| # | 规则 | 出处 |
|---|---|---|
| 1 | 不可变：禁止原地改数组 / 对象 | 全局 `rules/coding.md` |
| 2 | 嵌套 ≤ 4 层；函数 ≤ 50 行；文件 ≤ 800 行 | 全局 `rules/coding.md` |
| 3 | 命名：组件 PascalCase、工具 camelCase、常量 UPPER_SNAKE_CASE、路由 kebab-case、表 snake_case | `docs/CONVENTIONS.md` §2 |
| 4 | 颜色不写字面量：改版页用 `@theme inline` 映射的工具类（`bg-panel` `text-title` …），任意值里只许引用变量 | `.claude/rules/web.md` W2 |
| 5 | 多层阴影写进一个 `shadow-[…]` 值（两个 shadow 类叠用只生效一层） | `.claude/rules/web.md` W2 |
| 6 | a11y：按钮有可访问名、img 有 alt、input 关联 label、焦点环 `focus-visible:`、状态不只靠颜色 | `docs/CONVENTIONS.md` §12、`web.md` W7 |
| 7 | 状态：本地 `useState`；服务端 `lib/api/*` + `useState`/`useEffect`，用 `AbortController` 或请求序号作废旧响应 | `apps/web/CONTRIBUTING.md` |
| 8 | 不默认包 `useMemo` / `useCallback`（全局门禁会拦导入） | `web.md` W4、全局 `rules/gen-react.md` |
| 9 | 错误不静默吞掉，失败要告诉用户 | 全局 `rules/coding.md`「大声报错」 |
| 10 | shadcn 优先；不装 MUI / Chakra / Mantine / Ant Design；不手改 `components/ui/` | `web.md` W3 |
| 11 | **涉及后端的功能只做前端，后端逻辑写进 `docs/TODO-backend.md`**（2026-11-29 起） | `docs/design/PROGRESS.md` |

## 3. 写代码前 checklist

- [ ] 读了 `docs/design/PROGRESS.md` 的「下一步」与相关画板（改版页）
- [ ] 判断清楚是改版页还是旧页，样式 / 图标 / 组件文件夹按 2.2 那张表来
- [ ] 颜色、阴影、圆角用设计 token；画板里的精确值取自 `.dc.html`，不凭感觉调
- [ ] 动效走 `lib/motion.ts` 的预设；尊重减少动态效果（`MotionConfig reducedMotion="user"` + `motion-reduce:`）
- [ ] 后端还没有的数据：类型里做成可选字段，有就显示；接口未就绪就如实标「即将支持」
- [ ] 改完跑全局门禁：`~/.claude/quality/node_modules/.bin/prek run -q -c ~/.claude/quality/prek.yaml --files <文件>`

## 4. 验证

- 类型检查：`pnpm --filter web exec tsc --noEmit`（**必须带 `exec`**，不带是空命令）
- Lint：`pnpm --filter web lint`；构建：`pnpm --filter web build`
- 视觉还原度由用户在浏览器里看（用户 2026-11-28 定：「视觉方面的测试我来看即可」）；
  运行时问题可以用浏览器工具抓 console / network 排查
- 本地跑起来的坑（端口必须 3000、`localhost` 解析到 `::1` 等）见 `docs/LOCAL-DEV.md` §1
