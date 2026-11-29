# UI 改版：进度与交接

> 新会话接手先读这份。最后更新：2026-11-29（master `b064d0b` 之后的文档整理）。
> 过程细节都在 git 提交里（`git log --oneline 9d86a69..`），这里只留**现状、下一步、
> 别踩的坑**。改版当时的计划与决策见 `IMPLEMENTATION-PLAN.md`（已完成，存档）。

## 一句话状态

**改版的五个页面与新外壳都已完成并推送**：研究页 `/explore`、报告详情 `/report/[id]`、
资料库 `/library`、设置 `/settings`，外壳 `components/shell/`。旧样式页只剩
`/reports` `/dashboard` `/notifications` 与登录页（设计稿没画）。主题订阅 `/topics`
2026-11-29 已删除（功能暂不做）。

## 2026-11-29 这一轮做了什么

| 提交 | 内容 |
|---|---|
| `277adf0` | 后端：摄取阶段名改成开始前写入（进度不再慢一拍）；报告引用带 `url` |
| `3d573fc` | 研究页：来源清单、完成态「研究结果」、追问框随滚动收放（果冻回弹）、模板卡改成缩略预览、围栏代码块、来源卡推回裁剪边界、按钮 pointer 光标 |
| `2a27a97` | 报告详情页按「研究完成」画板重写，复用研究页组件 |
| `2b067bf` | 资料库：处理中自动刷新（10 分钟上限 + 请求序号）、两层阴影补全、批量条推到底部、空状态卡片悬停动效 |
| `dbe7cfb` | 去掉主题订阅；侧边栏「最近研究」改成可滚动列表，追问显示追问内容 |
| `b064d0b` | 文档：新建 `docs/TODO-backend.md`；`/code-review high` 未修的 5 条记进 `TODO-code-quality.md` F5–F9 |

## 下一步（用户已提出，未开工）

**工作约定（2026-11-29 用户定）：涉及后端的部分一律不写后端代码，只做前端页面，
后端要补的写进 `docs/TODO-backend.md`。** 前端用到后端还没有的数据时字段做成可选、
有就显示；接口未就绪就如实标「即将支持」，不做点了没反应的假按钮。

1. **侧边栏菜单**（参考 Kimi 的菜单，做 argus 自己的风格）
   - 去掉左上角 mac 式的红黄绿三个按钮
   - 「最近研究」分组标题可整体收起 / 展开；同一问题的多轮追问折成一组
     （后端关联字段见 BE-3，补齐前按问题文本里的「\n\n追问：」推测）
   - 悬停会话出现操作菜单：重命名（BE-1，未就绪前标「即将支持」）、删除（已有接口）
   - 悬停图标有动效；加「查找记录」入口 → 研究记录页
2. **研究记录页**：把旧样式的 `/reports` 重做成统一管理会话的列表（搜索、按日期、
   改名、删除）。搜索后端见 BE-2，补齐前只在当前页里筛并写明
3. **来源卡增强**（参考 Kimi 的来源卡）：先核对现有来源卡与画板 `MacV3.dc.html`
   的还原度；加日期（网页有发布日期才显示、用户资料用上传时间，BE-4）、标题做成
   可点链接、右上角点赞点踩（BE-5，未就绪前只在页面内切换并写明「暂不保存」）
4. **报告末尾**也放一组点赞点踩（同 BE-5）

## 还在等用户的

- **`.claude/rules/web.md` 的 W1 / W2 / W6 仍是改版前的旧规则**（组件要带
  `.module.css`、只许 Material 图标）。不改的后果：`/code-review` 会把改版页的
  Tailwind 写法报成违规。要改的内容见 `IMPLEMENTATION-PLAN.md`「阶段 3 要改的规则」。
  该文件在 `.claude/` 下，**需要用户明确放行**。`.claude/skills/` 里的
  `project-conventions` 与 `api-doc` 也引用了旧规则和已不存在的 `~/Desktop/argus` 路径。
- 扫描件 PDF 报错文案要不要改（改断言需确认，见 `TODO-backend.md` BE-7）
- 设计稿没画、要先有交互稿的：个人资料编辑、侧边栏收起态、工具栏「更多」菜单

## 文档地图（找东西先看这里）

| 想知道 | 看哪里 |
|---|---|
| 设计稿（画板、tokens、设计说明） | `docs/design/handoff/`（先读其 `README.md`） |
| 画板有、代码没有的差距 | `docs/TODO-design-gaps.md` |
| 后端要补的接口与逻辑 | `docs/TODO-backend.md` |
| 已知代码质量问题（含审查未修项与修法） | `docs/TODO-code-quality.md` |
| 已实测的 a11y 缺口 | `docs/TODO-frontend-a11y-platform-ui.md` |
| 本地跑起来、环境坑 | `docs/LOCAL-DEV.md` |
| 目录结构与各页面数据来源 | `docs/STRUCTURE.md` |
| 编码规范、token、图标 | `AGENTS.md`、`docs/CONVENTIONS.md`、`apps/web/CONTRIBUTING.md` |
| 审查规则 | 根 `CLAUDE.md`、`.claude/rules/` |
| W0 设计阶段方案（历史，已多处被推翻） | `prd/` |

## 验证与门禁

- 前端：`pnpm lint`、`pnpm exec tsc --noEmit`、`pnpm build`
- 全局门禁：`~/.claude/quality/node_modules/.bin/prek run -q -c ~/.claude/quality/prek.yaml --files <文件>`
  （项目 eslint 不含这套规则；编辑后 hook 会自动跑，用 Bash 改的文件要手动跑）
- 后端：`ruff check app/ tests/ alembic/`、`uv run mypy app/`、相关 pytest
- **后端测试基线**：全量约 97 个失败是既有的（需要真实 `ANTHROPIC_API_KEY`）；
  `tests/test_reports.py` 里 agent 流程那几条（`test_report_persisted_with_citations`、
  `test_crash_still_persists_partial_report` 等）也是既有失败。判断有没有引入新失败，
  先 `git stash` 跑一遍基线再对比
- **判门禁基线**：改之前先对旧文件跑一遍全局门禁，只修自己新增的那几条

## Agent 环境里的坑（Claude Code 会话）

| 坑 | 说明 |
|---|---|
| 沙箱里跑不了 `pnpm build` / `pnpm install` / `uv` | pnpm store、`~/.cache/uv`、`~/.cache/prek` 不可写；`next build` 在沙箱内卡住不产出。这几类命令要关沙箱跑 |
| `git commit` 的 pre-commit 钩子要跑 uv | 同上，提交也要关沙箱 |
| 沙箱内外 `$TMPDIR` 不同 | 关沙箱跑的命令读不到沙箱里写的临时文件 |
| 沙箱里看不到别人起的进程 | `lsof -i :3000` 为空不代表端口空闲；用户的 dev server 常驻 3000 / 8000 |
| auto mode 会终止后台 agent 的 Bash | 派 agent 只让它写代码，门禁由主会话代跑 |
| worktree 里没有 `node_modules` | 门禁要主会话软链主仓库的 `node_modules` 进去跑，跑完 `unlink` |

### 全局门禁对 React 代码卡得紧的几条

| 规则 | 写法 |
|---|---|
| `no-restricted-imports` | 不许 `import * as React`、`useMemo`、`useCallback` |
| `react-doctor/no-array-index-as-key` | key 用内容派生，不用下标 |
| `eslint/no-nested-ternary` | 嵌套三元改查表或拆组件 |
| `sonarjs/no-inconsistent-returns` | Effect 里不要一支 `return` 一支 `return cleanup`——总是返回 cleanup |
| `sonarjs/max-union-size` | 联合类型 >2 个成员用 `Record` 查表 |
| `react-doctor/no-tiny-text` | 字号 ≥ 12px |
| `github/a11y-no-title-attribute` | 用 `aria-label` 不用 `title` |
| `eslint/no-void` | `onClick={() => void f()}` 不行；把 async 函数直接传，或在函数体里 `void f()` |
| `eslint/complexity` | 函数复杂度 ≤ 20，超了拆函数（往旧的超标函数里加逻辑会被算作新增） |

## 两条值得记的教训

- **两个 Tailwind shadow 类不能叠用**：`shadow-[…]` 与 `shadow-list` 写的是同一个
  `--tw-shadow`，叠两个只生效一层。多层阴影写进一个值：
  `shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]`。
- **测试夹具的 session 配置要与生产一致**：生产 `autoflush=False`，夹具曾是 `True`，
  导致一类 bug 测试假绿（已对齐）。
