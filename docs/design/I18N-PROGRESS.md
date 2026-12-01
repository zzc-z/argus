# 界面中英切换 · 进度与交接

> 分支 `feat/new-modules`，改动**未提交**。新会话接手先读本文件。
> 最后更新：2026-12-01

## 1. 现状一句话

机制已验证（cookie + 根 layout 服务端读 → 首屏不闪、切换不刷新）；基础设施已就位；
全量文案迁移 6 个 agent 全部完成并通过核验（2026-12-01）：全量 tsc 0 错、eslint 0 错、门禁在本次改动行上 0 问题。浏览器验收已做（2026-12-01，登录态）：切英文后逐页扫描 settings / explore / library / spaces / graph / overview / reports / report/[id] / notifications / 404，剩余中文全是用户数据（研究标题、资料文件名、报告正文）；页签标题随语言变；控制台无水合报错。

## 2. 机制（已实测）

- 语言存 cookie `argus.locale`（`zh-CN` | `en`，非法值回落 `zh-CN`）。
- `app/layout.tsx` 是 async：`getServerLocale()` 读 cookie → `<html lang>` + `<LocaleProvider initialLocale>`。
  代价：全站按请求渲染（官方文档：layout 里读 `cookies()` 即 dynamic）。生产构建已在用户终端验证通过（见 §7）。
- 切换：`useSetLocale()(next)` → 改 state（立即换文案）+ 写 cookie + 改 `<html lang>` + `router.refresh()`（让页签标题等服务端部分重出）。
- 2026-12-01 实测：curl 带 `argus.locale=en` 请求 `/login`，SSR HTML 即英文、`lang="en"`；浏览器点切换无刷新生效，刷新后保持，无水合报错。

## 3. 文件地图

| 文件 | 作用 |
|---|---|
| `apps/web/lib/i18n/config.ts` | `LOCALES` / `Locale` / `LOCALE_COOKIE` / `toLocale` |
| `apps/web/lib/i18n/LocaleProvider.tsx` | 客户端 Provider（包 use-intl 的 `IntlProvider`） |
| `apps/web/lib/i18n/setLocaleContext.ts` | `useSetLocale()` |
| `apps/web/lib/i18n/server.ts` | `getServerLocale()` / `getMetaTranslator()`（generateMetadata 用） |
| `apps/web/lib/i18n/translator.ts` | `getApiTranslator()`：React 之外（lib/api）用，按 `<html lang>` |
| `apps/web/lib/i18n/messages/{zh-CN,en}/<ns>.ts` | 字典，**每个命名空间一个文件**；zh-CN 是类型来源，en 少/多/错 key 会 tsc 报错 |
| `apps/web/lib/format/date.ts` | 所有函数第二个参数 `locale` **必填**（漏传 tsc 报错） |

依赖：`use-intl ^4.15.1`（peer 只要 react；不依赖 next）。

## 4. 迁移分工与进度

| Agent | 目录 | 命名空间 | 状态 |
|---|---|---|---|
| A1 | `explore/` `report/` `reports/` | `research` | ✅ agent 完成，全量 tsc 0 错。effect 对 t 的依赖已去掉（回调从 `i18nRef` 读 t）；非组件模块（steps/inspector/formatElapsed/dates/constants）收 `locale` 参数内部 `createTranslator`。主会话修：取消失败 detail 去掉中文前缀（`explore/page.tsx:882`）。未迁移：`explore/constants.ts` 的智能体 `name`/`DAG_TITLE`（无处渲染）、`'排队中'/'运行中'`（内部占位标记，渲染前过滤） |
| A2 | `library/` | `library` | ✅ agent 完成，tsc/eslint 本范围 0 错。主会话修了一处回归：agent 把 effect 依赖改成 `[t]`，切换语言会重拉列表；已改为兜底文案在渲染时取、依赖恢复原样（`useLibrarySources.ts`、`AddSourceDialog`）。（agent 曾称 ICU `{count}` 会加千分位——实测不成立，见 §8） |
| A3 | `spaces/` `graph/` | `spaces` `graph` | ✅ agent 完成，tsc 本范围 0 错。要点：英文撇号/引号用全角 `’“”` 避开 ICU 转义；三个骨架屏加了 `'use client'`；同步了 A1 改签名的 `rowTimeOf`/`formatDuration` 调用 |
| A4 | `overview/` `dashboard/` `notifications/` | `overview` `dashboard` `notifications` | ✅ agent 完成，tsc 本范围 0 错。要点：token 数 zh 用「万」、en 用 Intl compact（12.3K）；`OverviewPageSkeleton` 加了 `'use client'`；未迁移死代码 `dashboard/components/{Sidebar,TopBar}`、`notifications/mock.ts:69`。待浏览器看：dashboard KPI 英文拼接读感 |
| A5 | `settings/` `components/{shell,argus,common}` `(dashboard)/components` `NavLink.tsx` | `settings` `shell` `argus` | ✅ agent 完成，tsc 本范围 0 错。新建 `settings/components/PreferencesSection`（原生 select，即时切换）。未迁移：`settings/view.ts` 的「已配置」是匹配后端 detail 的解析串；`useCredentials.ts:60`/`useSettingsStatus.ts:51` 的「加载失败」只在抛出非 Error 时出现（后者消息根本不渲染），按「不处理不可能的错误」保留。跨组件 prop（SessionMenu/FeedbackButtons/Toolbar）的调用方已核对，A2/A3/A5 侧都传 t(...) |
| A6 | `(auth)/login` `error-404` `(error)/` `lib/api` `lib/notifications` | `auth` `errorPages` `api` | ✅ agent 完成，tsc 本范围 0 错（lint/门禁待全量收尾时跑）。偏差：`lib/api/health.ts` 改成 hook `useHealthStatusText`（错误页 SSR 时 getApiTranslator 拿不到语言）。待用户定：`(error)/error-500/mock.ts:16,20` 两个常量本来就无人引用（死代码）是否删 |
| 主会话 | `lib/i18n` `lib/format/date.ts` `app/layout.tsx` `common` `meta` | `common` `meta` | ✅ 完成 |

> 2026-12-01：6 个 agent 都在中途撞到 5 小时额度上限被中断，已改的部分保存在工作区；额度恢复后续跑。
> 若续跑会话也丢了：按上表目录重新派 agent，让它先 `git diff` 自己目录看已做到哪，从未迁移的文件继续。

每个 agent 交回后由主会话跑 `tsc` / `lint` / 门禁并抽查 diff，通过才标 ✅。

## 5. 迁移约定（给 agent 与后来者）

- 客户端组件：`const t = useTranslations('<ns>.<子组>')`（from `use-intl`）。
- 服务端组件（无 `'use client'`）：`const locale = await getServerLocale()` +
  `createTranslator({ locale, messages: MESSAGES[locale], namespace })`（from `use-intl/core`）。
- 模块顶层的文案常量（如状态标签表）：改存 key，渲染时 `t(key)`；key 用字面量联合类型保持类型检查。
- 插值 / 复数用 ICU：`'共 {count} 条'`、`'{count, plural, one {# source} other {# sources}}'`。
  文案里不要出现裸 `<` `>`（会被当成富文本标签）与 `'{`（ICU 转义）。带链接的句子用 `t.rich`。
- **不翻译**：后端返回的数据（报告正文、来源标题、错误详情）、console 日志、开发者用的 throw、
  被解析的数据格式（如 `lib/research/threads.ts` 的 `FOLLOW_UP_MARK`）、品牌名 Argus、代码标识符。
- **要翻译**：可见文案、`aria-label` / `title` / `placeholder` / `alt`。
- 日期：`formatXxx(value, useLocale())`。

## 6. 术语表（zh → en）

| 中文 | English | 中文 | English |
|---|---|---|---|
| 研报 / 报告 | report | 研究 | research |
| 新研究 | New research | 研究记录 | History |
| 最近研究 | Recent | 资料库 | Library |
| 资料 | document | 来源 | source |
| 研究空间 / 空间 | Spaces / space | 知识图谱 | Knowledge graph |
| 概览 | Overview | 智能体 | agent |
| 探针 | probe | 证据 | evidence |
| 引用 / 角标 | citation | 存疑 | flagged |
| 追问 | follow-up | 分块 / 块 | chunk |
| 摄取 | ingest | 嵌入 | embedding |
| 检索 | retrieval | 联网搜索 | web search |
| 凭据 | credentials | 中转站 / 端点 | endpoint (base URL) |
| 通知中心 | Notifications | 设置 | Settings |

## 7. 已知待办

- [x] 生产构建验证（2026-12-01 用户终端）：编译通过，除 `/icon.svg` 外全部路由为 `ƒ`（按请求渲染），符合预期
- [x] 登录后页面的浏览器验收（扫描未发现漏迁的界面文案；英文措辞与视觉排版待用户过目）
- [x] `use-intl` 版本号改 `^4.15.1`
- [x] 死代码已删（2026-12-01 用户定）：`(error)/error-500/mock.ts`（整个文件无人引用）、`dashboard/components/{Sidebar,TopBar}`、`notifications/mock.ts` 的 `typeOptions`、`settings/view.ts` 的 `toProviderStatus`/`ProviderStatus` 与诊断的 label/statusLabel，以及无人引用的旧 `lib/theme/ThemeContext.tsx`
- [ ] 门禁：迁移改动行上的问题已清零；被改文件里旧代码原有的约 114 条问题按规则未顺手修
- [x] 主题闪屏已根治（2026-12-01 用户定）：主题改存 cookie `argus.theme`，根 layout 用 `getServerTheme()`（`lib/theme/server.ts`）读取后直出 `<html data-theme>`；`lib/theme/ThemeProvider.tsx` + `useTheme()` 供 UserMenu / ThemeToggle 读写。老用户迁移：没有 cookie 时读一次 localStorage 旧键 `argus.theme`（`useSyncExternalStore`，服务端快照 null），是 dark 就写成 cookie——只有升级后首次访问会补一次。实测：SSR HTML 随 cookie 出 `data-theme`；迁移、切换、刷新保持均通过；无水合报错。审查后补两处：用户主动切换时删掉旧 localStorage 键（否则 cookie 日后丢失会复活旧偏好）；主题与语言 cookie 每次载入按服务端值重写续期（否则一年后静默重置）——均已实测

## 8. 代码审查（2026-12-01，首审 medium）

已自动核对：全部字典 ICU 语法可解析、中英占位符一致、无裸尖括号与撇号转义问题；被删除的中文文案全部逐字出现在 zh-CN 字典；服务端入口（loading/layout/page）引入的组件都有 `'use client'`；剩余依赖 t 的 hook 只有 `faithfulnessSummary`（useMemo 只拼文案）与通知 push（useCallback，无外部依赖方）。

发现与处置（用户定：两条都修）：
1. ~~编号类 ICU 参数被加千分位~~ → **不成立**。实测 use-intl 4.15.1：普通参数 `{index}` 传 1234 输出「1234」；只有 plural 的 `#` 与 `{v, number}` 会加千分位。中文字典唯一的 `{chars, number}` 对应迁移前的 `toLocaleString('zh-CN')`。顺手删了据此写的两处错误注释与多余 `String()`（`reports/lib/dates.ts`、`ResearchReport`）。
2. 存进 state/localStorage 的文案切换语言后不更新 → **已修**：explore 只存引用对象 / 原文块原始数据（`SourceTextRaw` + `toSourceTextView`）/ 本地错误 key+参数（`LocalError` + `errorMessageOf`），删了 `i18nRef` 与 `RunHandlers.locale`；通知存 `justNow: true`，NotificationItem 渲染时取文案；health 存空串，`useHealthStatusText` 兜底。tsc / eslint 全绿，门禁改动行 0 问题。已存进 localStorage 的旧通知保留当时的文案。

复审：修复范围小（6 个文件），主会话自查，未发现回归。
