# 待办：代码质量已知问题

> 2026-11-25 立。只记实测到的问题与证据，不含实现方案；修之前先复核现状。
> a11y 与主题问题见 `TODO-frontend-a11y-platform-ui.md`，这里不重复。
> 测的是当天的工作区（含未提交改动）。

## 后端

### B1. ~~收到超大整数的接口会 500~~（**已修 2026-12-04**）

`id` 或 `offset` 超过 2⁶³−1 时，抛 `OverflowError: Python int too large to
SQLite INTEGER` → 未捕获 = 500。复现：已登录访问
`/api/v1/sources/9223372036854775808`。

**修法**：全局 `OverflowError` 处理器（`app/main.py` 的
`_handle_overflow`）→ 400。**没有**逐个接口去挡。

**为什么不用逐个挡**：那是打地鼠——每加一个带 id 的接口就得补一次，
漏补的就一直 500。这个项目已经因此漏过两次：

- `f98c5e6`（2026-11-27）加资料版本/引用明细接口时没登记，
  接口上线一个多月后被 fuzz 测试撞出来（CI 于 2026-11-29 变红）。
- `8b3d382`（2026-11-30）加报告置顶接口时同样没登记。

实际受影响的是**全部**带 int id 的接口（不止当初记的 7 个），所以
白名单方案也不可能补全。改成全局处理器后，
`tests/test_api_fuzz.py` 的 `KNOWN_OVERFLOW` 白名单**已删除**，
新接口自动受益。回归测试见 `tests/test_error_handling.py`。

### B2. ~~5 个依赖有已知漏洞~~（**已修 2026-12-05**）

pip-audit 2.10.1，按 `uv.lock` 导出的生产依赖。

**已修**：登记在案的 6 个包全部升到修复版本，`.github/workflows/ci.yml` 里的
`--ignore-vuln` 清单**已清空**（清空前 CI 从 2026-11-29 起连红 6 次）。

| 包 | 旧版本 | 新版本 | 编号 |
|---|---|---|---|
| authlib | 1.8.0 | 1.9.11 | PYSEC-2026-4355 ~ 4360、CVE-2026-96760、CVE-2026-116672 |
| certifi | 2026.7.22 | 2026.11.20 | PYSEC-2026-4320 |
| joserfc | 1.7.5 | 1.8.0 | CVE-2026-119284 |
| langgraph-sdk | 0.4.5 | 0.4.14 | CVE-2026-118667 |
| opentelemetry-api | 1.45.0 | 1.45.2 | CVE-2026-114603、CVE-2026-126360 |
| lxml-html-clean | 0.4.5 | 0.4.7 | CVE-2026-141555 |

**langgraph-sdk 那一行已作废**：2026-12-05 把 `langgraph` /
`langgraph-checkpoint` 从 `pyproject.toml` 删掉了——agent 编排是手写的
（`app/services/agent_nodes.py`），全项目 0 处 import。连带消失的传递依赖：
`langgraph`、`langgraph-prebuilt`、`langgraph-sdk`、`ormsgpack`。
升级它只是为了让漏洞审计绿，不必再维护。

**opentelemetry-api 为什么只升到 1.45.2 而不升 1.46.1**：1.46.0 起
`opentelemetry._logs` 模块被标记弃用，而 fastapi 0.142.2 的
`fastapi/telemetry/_api.py:10` 仍 import 它 → import 时发 DeprecationWarning
→ 项目的 `filterwarnings = ["error", ...]` 把它升级成异常 → conftest 导入
fastapi 时炸掉，整个测试套件收集失败。1.45.2 已修掉两个 CVE，所以用
`[tool.uv] constraint-dependencies` 把它钉住（fastapi 换到用
`opentelemetry.logs` 的版本后可删这条约束）。

**lxml-html-clean 为什么要显式声明**：它是 `trafilatura` → `justext` →
`lxml[html-clean]` 的传递依赖，上游 `lxml` 只写 `lxml_html_clean` 不带版本
下限。2026-12-03 披露的 CVE-2026-141555（XSS）就是靠这条传递路径进的库。
argus 代码不直接 import 它，但 trafilatura 提正文时会走到
（`app/services/fetcher.py` 的 `fetcher._run_extractor` 兜底路径），
所以在 `pyproject.toml` 里显式写 `lxml-html-clean>=0.4.7`。

- authlib 优先：登录在用（`app/gateway/auth.py:25-26`，`generate_token` 与 Starlette `OAuth`）。
- `app/` 里没有 import `langchain_core` / `opentelemetry`，但 pyproject 声明了前一个——
  `langchain-core` 是 `langchain-text-splitters` 的依赖，不能删；
  `opentelemetry-api` 是 fastapi 的依赖，同样不能删。

### B3. 安全相关代码的测试覆盖率偏低

整体 93.91%（含分支），最低的几处是安全代码：`services/secret_store.py` 71.56%、
`gateway/auth.py` 74.86%、`services/token.py` 77.14%。CI 没有覆盖率门槛
（`fail_under = 80` 只在带 `--cov` 时生效）。

### B4. schemathesis 没覆盖的接口

`/research/*`、`/auth/*`、`/sources/url`、`/healthz`、`/readyz` 被排除（会真调模型、OAuth、外网或开发库）。
且只查 5xx，不查越权——「A 用户看不到 B 的数据」仍靠手写测试。

### B5. `uv.lock` 落后于 `pyproject.toml`

`uv lock --check` 不通过。`pyproject.toml` 有未提交改动（新增 `cryptography`），提交前要 `uv lock`。

### B6. 待人工复核的静态检查结果

ruff 扩展规则：`S608`（字符串拼 SQL）13 处，在 `bm25.py` / `ingest.py` / `vectorstore.py`；
`BLE001`（捕获宽泛异常）4 处：`dashboard.py:148`、`health.py:50`、`agent.py:511`、`fetcher.py:273`。
是否真有问题未核实。

### B7. 文件超过 800 行

`services/errors.py` 994、`services/tools.py` 885。

## 前端

### F1. `import * as React`

100 个文件，其中 45 个没用到 `React.x`；`components/ui` 的 6 个是 shadcn 生成，不动。
具名导入改写在副本上验证过：94 个文件改完 tsc 0 错误，未跑 build 和页面。

### F2. 无必要的 `useMemo` / `useCallback`

全项目 81 处调用，`memo(` 0 处；原型规则标出约 50 处疑似，**有误报，要逐个看**
（如 `StreamingReport/index.tsx:131` 是真实的重计算）。确认没用的示例：`settings/page.tsx:51,55`。

### F3. 没有自动化测试

`apps/web` 测试文件 0 个。

### F4. 其他 lint 结果

数组索引做 key 25 处；返回 Promise 的函数传给期望 void 的属性 8 处；`explore/page.tsx` 957 行。

### F5–F9. 2026-11-29 `/code-review high` 未修的 5 条

那一轮报了 8 条，前 3 条（单行三反引号吞掉后文、资料库轮询不停、轮询与刷新竞态）
已修；下面 5 条按用户要求先记下，**这里写了修法**（与本文其余条目不同）。

#### F5. 表格里的引用角标，来源卡仍被截（既有问题）

- **现象**：`ReportBody` 的表格外包 `overflow-x-auto`，它会让纵向也变成裁剪 / 滚动；
  角标在表格最后几行时，悬停来源卡被截掉下半截或给表格撑出滚动条。
  `CitationBadge` 的 `useKeepInside` 只修了横向。
- **修法**：来源卡用 `createPortal` 挂到 `document.body`，打开时按角标的
  `getBoundingClientRect()` 算视口坐标定位（左右夹在视口内、下方放不下就翻到上方）；
  滚动或尺寸变化时关闭或重算。`useKeepInside` 届时可删。

#### F6. 代码块结束行带语言名时提前结束

- **现象**：`lib/markdown/parse.ts` 判断结束只看 `startsWith(fence.mark)`，代码块里一行
  `` ```json `` 会被当成结束。
- **修法**：结束行必须**整行只有围栏字符**且长度 ≥ 开头围栏：
  `/^(`{3,}|~{3,})\s*$/` 匹配、字符与开头同类、`length >= fence.mark.length`。

#### F7. 新写的解析代码用了 mutation

- **现象**：`parseBlocks` 里 `blocks.push` / `text.push` / `fence.body.push`，违反全局
  `~/.claude/CLAUDE.md` §1 第 5 条「不可变：禁止 mutation，用 spread / filter / map 返回新引用」。
- **修法**：先把行切成段 `{ kind: 'text' | 'code', lines }[]`（用 `reduce` 返回新数组），
  再 `flatMap` 成块；旧的 `parseTextBlocks` 风格一致地留到整体重写时再改。

#### F8. `globals.css` 的注释夸大了与官方指南的一致性

- **现象**：注释说「官方升级指南给的就是这条」，实际指南是
  `button:not(:disabled), [role="button"]:not(:disabled)`，这里改成了
  `:not([aria-disabled='true'])` 并加了文件上传 label。根 `CLAUDE.md` §4：注释里的断言要与事实一致。
- **修法**：注释改成「官方升级指南的规则，另加 aria-disabled 与文件上传 label 两处」。

#### F9. 来源清单的外链没校验协议

- **现象**：`SourceList` 的「打开原文 ↗」直接 `href={citation.url}`；旧的 `SourcePopover` 同样。
  全局 `gen-typescript.md`：外部 URL 校验 scheme。
- **修法**：加一个 `safeHttpUrl(url)`（`new URL(url)` 后只放行 `http:` / `https:`，否则返回 null），
  两处都用它，返回 null 就不渲染链接。顺带核对后端 `canonicalize_url` 是否已经只产出 http(s)。

## 工程

### E1. 格式门禁缺口

Prettier 不合格 40 个文件，且 pre-commit 与 CI 都不跑；`ruff format` 不合格 28 个（CI 只查改动文件）。

### E3. ESLint 9 已停止维护

npm 标记为不再支持，升级要等 `eslint-config-next` 兼容情况。
