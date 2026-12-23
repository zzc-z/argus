# UI 改版：进度与交接

> 新会话接手先读这份。最后更新：2026-12-22（任意模型支持，本地分支 `feat/custom-models`）。
> 过程细节都在 git 提交里（`git log --oneline 9d86a69..`），这里只留**现状、下一步、
> 别踩的坑**。改版当时的计划与决策见 `IMPLEMENTATION-PLAN.md`（已完成，存档）。

## 一句话状态

**改版页面与新外壳都已完成**：研究页 `/explore`、报告详情 `/report/[id]`、研究记录
`/reports`、资料库 `/library`、设置 `/settings`，外壳 `components/shell/`。旧样式页只剩
`/dashboard` `/notifications` 与登录页（设计稿没画）。主题订阅 `/topics`
2026-11-29 已删除（功能暂不做）。

## 2026-12-22：支持任意模型（本地分支 `feat/custom-models`，未推送）

计划与进度表在 `docs/design/CUSTOM-MODELS-PLAN.md`。7 段都已完成，代码审查发现的问题已修完。

- 用户可以在设置页选服务商、填任意 Anthropic 兼容接口的模型，并点「测试连接」逐个验证
- 模型报错按 12 类提示；搜索结果先剔除打不开的链接
- 报告记下写正文的模型，报告页显示；之前的报告没有这个值
- 这个功能用户许可改 `apps/api`，不受下面「只做前端」的约定限制
- **拉到新代码后要跑 `alembic upgrade head`**（两次迁移：搜索服务地址、`reports.model`），不跑的话读报告会报错
- 用户用 OpenRouter 的免费模型实测过，其余服务商没有用真 key 测过

## 2026-12-23：研究空间后端（BE-9，本地分支 `feat/spaces-backend`，未推送）

- 新接口 `/api/v1/spaces`（增删改查、资料放进 / 移出）；报告能移到空间、按空间筛
- `POST /research/ask` 多了 `space_id`（只在空间的资料里检索、带上研究要求、报告归入空间）和 `web`（关掉公开网络）
- 前端**还没接**：空间页仍存在浏览器本地；接的时候要把本地空间迁上去，追问要自己带 `space_id`
- 拉到新代码后要跑 `alembic upgrade head`（`e8b2f6d31a74`）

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

1. ✅ **侧边栏菜单**（2026-11-29 做完）：去掉红黄绿窗口按钮；「最近研究 ⌄」整体收起
   （记在 localStorage）；多轮追问折成一组（「N 轮」胶囊展开）；悬停露出「⋯」菜单——
   删除走已有接口；导航 / 底栏图标悬停轻弹；「查找」进研究记录页。
   代码：`components/shell/RecentList/`、`components/argus/SessionMenu/`、`lib/research/`
   - ✅ **重命名已接上后端**（BE-1，2026-11-29 补）：菜单里「重命名」不再是「即将支持」，
     改成**行内编辑**（输入框不在菜单面板里——面板一滚动就关）。
     空格卡片不传 `onRename`，因此没有这一项。
   - ✅ **置顶已从浏览器本地迁到后端**（BE-8，2026-11-29 补）：记在会话**根报告**的
     `pinned_at` 上；旧的本地方案首次加载时迁一次，**全部成功才清本地键**。
2. ✅ **研究记录页**（2026-11-29 做完）：`/reports` 重做——按日期分段、会话归组可展开、
   悬停菜单删除、加载更多。侧边栏导航标签随之从「报告」改为「研究记录」
   - ✅ **搜索已走后端**（BE-2，2026-11-29 补）：300ms 防抖，`total` 是**匹配后**的总数。
     后端未就绪时前端退回本地过滤并如实说明，不会撒谎。
   - ✅ **追问分组改按 `parent_report_id` 链**（BE-3，2026-11-29 补）；历史数据没关联，
     回退到按文本推测。
3. **来源卡增强**（参考 Kimi 的来源卡）：先核对现有来源卡与画板 `MacV3.dc.html`
   的还原度；加日期（网页有发布日期才显示、用户资料用上传时间，BE-4）、标题做成
   可点链接、右上角点赞点踩（BE-5，未就绪前只在页面内切换并写明「暂不保存」）
4. **报告末尾**也放一组点赞点踩（同 BE-5）
5. ✅ **新模块**（2026-11-29 做完；设计稿 `docs/design/proposals/new-modules.html`，用户 2026-11-29 评审通过）：
   - **研究空间**：列表页 + 空间详情（空间内提问、研究 / 资料 / 结论标签页、研究要求、空间资料、小关系图）。后端 BE-9
   - **知识图谱**：研究与资料的引用关系图，可拖动、缩放、悬停高亮邻居、点选看详情、按类型 / 空间筛。后端 BE-10
   - **概览**：四个数字、每天的研究次数与 Token 用量、被引最多的资料、用时最长的研究；可替换没有入口的旧 `/dashboard`。后端 BE-11
   - 侧边栏导航随之变为：研究空间、知识图谱、资料库、概览
   - 实施计划：`docs/design/NEW-MODULES-PLAN.md`，步骤 1–5 已完成
   - **只存浏览器本地**：研究空间（含研究要求、待认领提问）
     （置顶会话已于 2026-11-29 迁到后端，见上文第 1 条）
   - **标「即将支持」**：空间内限定检索范围、研究要求自动带进研究、空间「结论」标签页
   - 没做：设计稿里的小关系图（换成「在知识图谱中打开」按钮）、空间卡片的文件图标叠放、图谱详情里的结论摘录
   - 旧 `/dashboard` 的去留还在等用户定
6. ✅ **新模块的空状态与边界状态**（2026-11-29 做完；用户同日定稿）：设计稿 `docs/design/proposals/empty-states.html`（15 屏），
   逐屏规格写在 `docs/design/NEW-MODULES-PLAN.md` §3.5。要点：替换空间页现在的「这个空间不存在或已被删除」；
   图谱补齐有资料没研究 / 筛选后为空 / 空间为空 / 加载中（真实进度）/ 加载失败；概览空状态用**第二版**
   （「开始使用」清单，三项完成判定都用现成接口，下方虚线框预告统计口径）
   - **与设计稿文案不同的地方**（设计稿描述了还没有的行为，按实际写）：空间资料说明改为
     「提问时优先从这里检索即将支持」（BE-9）；关系图卡改为「可以在知识图谱里看……」（没做小关系图）；
     图谱「空间是空的」写「高亮」而不是「只显示」；研究只有 1 次但以前还做过时写「这段时间只有这一次」，
     2 次时写「这段时间只有 2 次」；空间提问框沿用通用占位文字（设计稿的例句是特定课题的）
   - **没做**：图谱取到一部分先画出来（§3.5 写的是「可以」）
   - 图谱「有资料、没研究」里能画出的节点为 0（资料都还没处理完）时，按「还没有研究也没有资料」显示

## 还在等用户的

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
| 编码约定 | 全局 `~/.claude/rules/`；argus 的结构事实见根 `CLAUDE.md` §6（2026-11-30 起不再在项目里配编码规则） |
| W0 设计阶段方案（历史，已多处被推翻） | `prd/` |

## 验证与门禁

- 前端：`pnpm lint`、`pnpm exec tsc --noEmit`、`pnpm build`
- 全局门禁：`~/.claude/quality/node_modules/.bin/prek run -q -c ~/.claude/quality/prek.yaml --files <文件>`
  （项目 eslint 不含这套规则；编辑后 hook 会自动跑，用 Bash 改的文件要手动跑）
- 后端：`ruff check app/ tests/ alembic/`、`uv run mypy app/`、相关 pytest
- **后端测试基线**（2026-12-22）：1467 过、1 跳过、0 失败，约 13 秒。命令见 `CUSTOM-MODELS-PLAN.md` §6；
  在沙箱里跑会多 1 条失败（`test_tavily_client_is_cached`，读不到证书），与代码无关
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
