# 本地开发环境（argus）

**2026-10-23 立。** 新会话接手时先读这份 —— 下面几件事做错不会报错，只会「看起来正常但数据是旧的」。

## 0. 仓库位置

当前唯一的工作副本是 **`~/argus`**（remote `https://github.com/zzc-z/argus.git`）。
早先文档里的 `~/Desktop/argus`、`~/Projects/argus` 两份副本 2026-11-29 核对时都已不存在，
不要照旧文档去找它们。验证自己在哪份：

```bash
pwd && git remote -v && git log --oneline -1
```

## 1. 跑起来

```bash
# 后端（apps/api）
cd apps/api
uv run uvicorn app.main:app --port 8000

# 前端（仓库根）
pnpm --filter web dev
```

前端默认打 `http://localhost:8000`（`apps/web/lib/api/client.ts` 的 `API_BASE`），
可用 `NEXT_PUBLIC_API_BASE` 覆盖。

**三个不报错、只会「全是 fetch 失败」的坑**（2026-11-28 实测）：

- **前端端口必须是 3000**：后端 CORS 只放行 `http://localhost:3000`
  （`apps/api/app/config.py`）。dev server 换到 3001 等端口，所有请求都失败。
- **`localhost` 在这台机器解析到 `::1`**，而 uvicorn 默认只听 IPv4 → 前端连不上后端。
  已建 `apps/web/.env.local`：`NEXT_PUBLIC_API_BASE=http://127.0.0.1:8000`。
- **同一目录只能开一个 Next dev server**：Next 16 会拒绝第二个（报
  「Another next dev server is already running」并给出占用的 PID）。要换端口先停旧的。

### 1.1 前端 dev 与 build 都用 webpack（`--webpack`）

**`dev` 与 `build` 脚本都固定带 `--webpack`**，不要改成裸 `next dev` / `next build`。

起因（实测 2026-11-01，Next 16.3.8）：**Turbopack 下 `next/font/google`
的字体 loader 解析不了**，dev 页面直接 500；2026-12 CI 的 `next build`
（Next 16 默认 Turbopack）也因同一个错误失败：

```
Error: Module not found: Can't resolve '@vercel/turbopack-next/internal/font/google/font'
next/font/google queries have exactly one entry
```

`@vercel/turbopack-next` 是 Next 的**虚拟模块**（不在 npm registry 上），
16.3.8 的包里没有对应的解析代码。

### 1.2 字体是本地打包的，不用 `next/font/google`（2026-12-08 起）

`app/layout.tsx` 用 `next/font/local` 加载 `@fontsource-variable/*` 包里的
woff2（字体随 lockfile 走），构建与运行都不联网——`next/font/google` 在
构建时要访问 Google，本机时通时不通，CI 上还撞了 §1.1 的 bug。

- 字体只能经 CSS 变量引用（`var(--font-instrument)` /
  `var(--font-jetbrains-mono)`）：next/font 会把 font-family 哈希成
  不可猜的名字，CSS 里字面写 `'JetBrains Mono'` 引用不到它
- 加新字体：`pnpm --filter web add @fontsource-variable/<name>`，在 `layout.tsx`
  里照现有写法加一个 `localFont`，**不要再引入 `next/font/google`**
- 去掉 `next/font/google` 后 Turbopack 是否已能用 `[未核实]`；
  `dev:turbopack` 脚本留着可以试

## 2. 改了后端代码 → 必须重启

**后端没开 `--reload`。** 改了 Python 文件不重启，进程跑的还是旧代码。

最容易踩的是 **schema 变更**（改了 `app/models/` 或 `app/schemas/`）：

| 你改了什么 | 不重启的后果 |
|---|---|
| 加了响应字段（如 `reports.truncated`） | 前端拿到 `undefined` —— 字段**静默消失**，不报错。列表页会全都显示成「已交叉验证」 |
| 加了请求字段 | 后端读不到，前端传了等于没传 |
| 改了分类逻辑 | 报错文案还是旧的，用户看到「暂时不可用」而不是具体原因 |

**判断方法**：改了后端却看到旧行为，先怀疑没重启。

前端是 Next.js dev server，有热更新，不用管。

## 2.1 重建 Python 环境（venv 坏了 / 换机器）

```bash
cd apps/api
uv sync --extra dev          # ⚠️ --extra dev 不能省
```

**`--extra dev` 不能省**：pytest / mypy / ruff 都在
`[project.optional-dependencies].dev`（`pyproject.toml:65`），而 `uv sync`
默认**只装主依赖**。漏掉它的症状是 `uv run pytest` 报
`ModuleNotFoundError: No module named 'pytest'`。

日常用 `uv run xxx` 不用管这些（`uv run` 会按需补装）；只有**重建环境**
时才要显式带 `--extra dev`。

**解释器装在哪**：uv 托管的 Python 默认在 `~/.local/share/uv/python/`
（持久目录，`uv python dir` 可查）。venv 里的 `.venv/bin/python` 是指向它的
符号链接。

⚠️ **别让它指向临时目录**（macOS 的 `$TMPDIR`）——那目录会被系统清理，
清掉之后 venv 就指向一个不存在的解释器，后端起不来，报错还很莫名其妙。

### 2.2 编辑器认不出依赖时

诊断里出现「无法解析导入 XXX」但 `uv run pytest` 是绿的 → **解释器选错了**，
不是缺包。

```bash
uv run python -c "import fastapi"   # 能导入 = 包没问题
```

修法：`Cmd+Shift+P` → `Python: Select Interpreter` → 输入解释器路径 →
`apps/api/.venv/bin/python`。

### 2.3 工作区 `.vscode/settings.json`（2026-11-23 按官方文档核对过）

编辑器认 Python 环境走四步，**优先级从高到低**（官方文档
`code.visualstudio.com/docs/python/environments`）：

| 优先级 | 来源 | 何时生效 |
|---|---|---|
| 1 | `python-envs.pythonProjects[]` | 按目录指定过 |
| 2 | `python-envs.defaultEnvManager` | **仅用户显式设置时**（默认值不算） |
| 3 | `python.defaultInterpreterPath` | 兼容旧设置 |
| 4 | 自动发现 | 默认扫 `./**/.venv` |

三个容易踩的点：

- **别写 `defaultEnvManager`**——哪怕写默认值 `venv` 也算「显式设置」，
  会锁死管理器、挡掉第 4 步的自动发现。本仓库的配置里**故意不写它**。
- **`python-envs.pythonProjects` 的 schema 是对象数组**
  （`[{path, envManager}]`），不是字符串数组。官方设计意图是
  **只写环境管理器、不写死解释器路径**——路径运行时解析，
  重建 `.venv` 也不会失效。
- **`python.envFile` 默认是 `${workspaceFolder}/.env`**（仓库根）。
  本项目的 `.env` 在 `apps/api/`，不显式指就注不进变量。

⚠️ **「VS Code 会跳过临时目录里的 venv」这条没有依据**——2026-11-23 复查
`ms-python.python` 与 `ms-python.vscode-python-envs` 两个扩展的打包代码，
**没有任何按临时目录过滤 venv 的逻辑**。当时列表里看不到目标 venv，
真正原因是 `defaultEnvManager` 被设成了 `system`（它挡在自动发现前面）。
别再照这条去猜。

## 3. 改了数据库结构 → 先跑迁移

```bash
cd apps/api
uv run alembic upgrade head          # 应用迁移
uv run alembic current               # 看当前版本
uv run alembic downgrade -1          # 回退一条（可逆才做）
```

**改了 `app/models/*.py` 就要写迁移**。仓库用 Alembic，迁移文件在
`alembic/versions/`。

### 3.1 SQLite 的坑

- **Alembic 的 `add_column` 对 SQLite 是「重建表」**，不是真的 ALTER。
  表越大越慢（argus.db 约 50MB，几十秒级）。
- **加 NOT NULL 列必须给 `server_default`**。ORM 里的 `default=False`
  只是 Python 层的默认值，SQLite 加列时拿不到 → 迁移会失败。
  写法：`sa.Column("truncated", sa.Boolean(), nullable=False, server_default=sa.false())`。
- **`downgrade` 里的 `drop_column` 同样走重建表**，数据会丢。回退前先备份。

### 3.2 备份

```bash
cp apps/api/argus.db /tmp/argus.db.backup
```

`argus.db` 是 dev 库，但里面有本地向量索引（`chunk_embeddings` vec0 表），
重建要重跑嵌入 —— 别随手删。

### 3.3 迁移要幂等

迁移文件的 `upgrade()` 里先检查列在不在：

```python
if _has_truncated_column():
    return
```

理由：`alembic stamp` 之后手工改过表、或从别的分支 merge 过来时，
schema 状态和版本号可能对不上。加 `truncated` 列那条迁移
（`e5f2a8c41b09`）就踩过这个。

## 4. 改了前端类型 → 两边都要改

前端类型**不是自动生成**的，是手写的镜像：

| 后端 | 前端 |
|---|---|
| `app/schemas/report.py` | `apps/web/lib/api/reports.ts` |
| `app/services/stream.py` | `apps/web/lib/api/sse.ts` |

改了后端 schema 要手动同步前端类型。`reports.ts` 的注释里写着
「改了那边必须同步改这里」。

## 5. 质量门（提交前必跑）

```bash
# 后端
cd apps/api
uv run ruff check app/ tests/ alembic/
uv run ruff format --check app/ tests/ alembic/
uv run mypy app/
uv run pytest tests/ -q --no-header -p no:cacheprovider

# 前端
pnpm --filter web lint
pnpm --filter web exec tsc --noEmit
```

**`pnpm --filter web tsc --noEmit` 是空命令**——`apps/web/package.json` 里没有
`tsc` script，它会打印「None of the selected packages has a "tsc" script」然后
**退出码 0**，什么都没跑。必须用 `exec tsc --noEmit`。

`ruff format --check` 在全库目前是红的（ruff 版本差异导致的既有状态，
改动前就红）。只保证**你改动的文件**干净，别去格式化别人的代码。

### 5.1 测试是并行的（2026-11-09 起）

`pyproject.toml` 的 `addopts` 里配了 `-n 4 --dist=worksteal --maxfail=1`，
所以 `uv run pytest tests/` **直接跑就是并行的**（全量 32.5s → 12.9s）。

- **不要用 `-n auto`**：容器里 `os.cpu_count()` 报的是宿主核数，会过度订阅
- **`--dist=worksteal` 不要改回 `loadscope`**：loadscope 按「模块/类」分组，
  我们的测试是函数级的（没类），会退化成按文件分 → 负载不均 → **间歇性失败**
  （实测 3 次里 2 次有测试红）
- **`--maxfail=1`**：首个失败就停。看到「681 passed」不是测试丢了，是它停了
  其余 worker

**编辑期跑相关的测试**（改一处 → 跑全量是最大的一笔浪费，实测一轮 116 次
全量 = 61 分钟纯等待）。相关文件按模块名匹配：改 `app/services/stages.py`
→ `tests/test_stages.py` + `tests/test_agent_stages.py`。全局有个
PostToolUse hook 会提示。

### 5.2 变异测试（验证测试真的有效）

```bash
cd apps/api
uv run python -m tests.mutation          # 全跑
uv run python -m tests.mutation M1 M3   # 只跑指定几条
```

清单在 `apps/api/tests/mutations.yaml`。它会区分「测试跑了但全绿」
（测试是废的）与「测试根本没跑」（变异太粗暴把代码改到无法导入）——
混为一谈会给出假阳性。

## 6. 已知的环境事实

- **数据库是 SQLite**（`apps/api/argus.db`），不是 Postgres。
  向量用 `sqlite-vec` 扩展，维度 1536（写死在 vec0 表 DDL 里）。
- **嵌入服务走阿里云百炼**（`EMBEDDING_API_KEY`）。欠费时
  `local_search` 的向量召回整个挂掉，报告会是 0 引用但**不报错**。
  实测：`cd apps/api && .venv/bin/python -c "import asyncio; from app.services.embedder import embed_texts; print(len(asyncio.run(embed_texts(['t']))[0]))"`
  返回 1536 就是正常。
- **模型服务走中转站** `llmapi.pro`（`ANTHROPIC_BASE_URL`）。它会在 SSE
  流消费途中随机断连，报 `RemoteProtocolError`。代码里有整轮重发兜底
  （`app/services/agent_turn.py` 的 `_run_turn`），但重发 3 次全失败就会
  看到「模型连接在生成途中被中断」。**这是上游问题，不是代码 bug。**
- **中转站的 key 有多套，额度各算各的**。`apps/api/.env` 的
  `ANTHROPIC_API_KEY` 与 `~/.claude/settings.json` 的
  `ANTHROPIC_AUTH_TOKEN` **不是同一个令牌**（格式一样、额度池不同）。
  中转站报 403「Trial quota used up」时先拿另一个 key 试一次——同一个
  base_url、同一个模型，一个能用一个不能，就是令牌不同，跟服务无关。
- **中转站的配额错误会伪装成权限错误**。试用额度用完时上游返回
  **403 + permission_error**，message 才是真因
  （「Trial quota (40 requests) used up」）。只看状态码会报成
  「没有该模型的权限」，把排查方向带偏。
- **流式请求的错误不走状态码**。响应头发出时是 **200**，错误随后以 SSE
  ``error`` 事件送达（Anthropic 官方说明：``overloaded_error`` 等在流式下
  就是 200 + 流内 error 事件，非流式才对应 529/429）。
  只按状态码分类的话，这类错误全落进「200 → 兜底」，报成
  「模型服务暂时不可用」——而上游 message 往往明写 "Please retry"，
  实际重试一次就能过。

  实测（2026-10-31，中转站 llmapi.pro）：
  `{"type":"error","error":{"type":"api_error","code":"subscription_identity_review_unavailable","message":"The protected subscription response could not be approved. Please retry."}}`

  处理在 `app/services/errors.py` 的 `_in_stream_error_classified`：
  按 `error.type` 分档（与**非流式同类型分到同一档**），未知类型落到
  `llm_upstream_error`（可重试）。
- **`httpx2` 与 `httpx` 的异常类不通用**。`httpx2.ConnectError` 不是内建
  `ConnectionError` 的子类，判网络类异常时两个都得认。
- **扩展思考会吃光输出预算**。请求里不设 `thinking.budget_tokens` 时，
  思考没有上限，会膨胀到把 `max_tokens` 吃光，正文一个字写不出来
  （表现为 `empty_response`）。**重试没用**——实测连打 5 次全部同样被
  吃光，是确定性的不是偶发。详见 `app/services/agent.py` 的
  `THINKING_BUDGET_TOKENS`。
- **中转站的流式是「越长越流式」**。短输出被上游缓冲成一次性吐完，
  长输出才逐字吐（实测 2026-10-30，同一个 prompt 连发 4 次）：

  | 正文长度 | 上游帧数 | 到达跨度 |
  |---|---|---|
  | ~100 字 | 5 | 0.00s（一次性到齐） |
  | ~300 字 | 14 | 0.44s |
  | ~1800 字 | 105 | 10.31s |

  所以**「等上游逐字吐」不能只靠上游**——短报告照样会「一下全出」。
  后端 `stream.py` 的 `Typewriter` 因此做了两件事：切片（粒度，8 字/片）+
  控速（节奏，令牌桶按 **80 字/秒** 限速）。上游缓冲时靠控速拆开；
  上游真流式时跟随上游速度，不拖慢它。
- **研究页 / 报告页的滚动宿主是页面自己的根 div，不是 `window`**（改版后
  `ResearchView` 与报告页根元素都是 `overflow-y-auto`，外壳面板不滚）。要做
  「跟随底部」之类的效果，ref 要挂在这个根 div 上（`scrollRef`）。贴底滚动在
  `lib/hooks/useStickToBottom.ts`：内容增长自动跟底，用户上滚则暂停并给
  「回到底部」浮标；追问框的收放观察的是报告末尾的哨兵元素（`CollapsibleComposer`）。
- **断流重发会重复正文**。上游有随机性（同一 prompt 连发 4 次，
  字数 1653/1155/1737/2164 各不相同），裁剪前缀去重不可靠。改成真流式
  后正文在流途中就发出去了，重发必须先发 `reset` 让前端清零——
  少了它用户会看到同一段正文出现两遍。
- **重发的退避必须是指数的**。固定 1 秒间隔会让所有重试落在同一个网络
  坏窗口里（实测 2026-11-01：3 次重发挤在同一秒全挂）。现在按
  `基数 * 2**(n-1)`（1s → 2s），见 `app/services/agent_turn.py` 的
  `_run_turn`。
- **研究流现在是「服务端持有」的**（2026-11-01）。agent 跑在**后台任务**
  里，事件先进 `app/services/runs.py` 的进程内注册表，HTTP 连接只是
  订阅者。所以**刷新 / 切页不会终止生成**——用户切回来靠
  `GET /api/v1/research/runs/{run_id}/stream` 接回那一轮。
  - run 存在**内存**里：后端进程重启后未完成的 run 会丢；多 worker 部署
    时不同进程看不见彼此的 run（本项目现在是单进程，不构成问题）。
  - run 保留 **30 分钟**（`RUN_TTL_SECONDS`）。**不能按「已收尾」删**——
    完成的那一刻删掉，用户切回来看到空白。
  - 重问会取消上一轮，**按 id 精确取消**（`cancel_by_id` + 前端传的
    `replace_run_id`）。**不能按「用户最近一轮」**——用户可能开着两个
    标签页各跑一个，按「最近一轮」会把另一个标签页的生成掐掉。
    生成在服务端跑着，不取消的话上一轮继续烧 token、继续占并发槽位
    （闸门只有 4 个）。
  - run id 在 **URL** 上（`/explore?run=xxx`），localStorage 只是「无 id
    时找回这一轮」的线索。
  - 「新建会话」= `DELETE /runs/{id}` + URL 去掉 run 参数。取消时**已生成
    的那半截正文会落盘**（标 `truncated=True`）——主流项目也是这个行为
    （ChatGPT 的停止按钮）。
- **后台任务的 DB session 必须走依赖注入**（`app/db.py` 的
  `get_sessionmaker`）。直接调 `SessionLocal()` 是普通函数调用，
  `dependency_overrides` 对它无效——测试里后台任务会静悄悄连上开发库
  `argus.db`，症状是「测试全绿，但开发库被写了」。
- **`useSearchParams()` 返回的每次渲染都是新对象**（Next 不做 memo）。
  放进任何 `useCallback` 的依赖里 → 那个回调每次渲染都变 → 依赖它的
  effect 每次渲染都重跑。

  **这个坑的实际代价（2026-11-04 实测）**：explore 页的 effect 依赖
  `session` 对象（hook 的返回值），而 `session` 的身份取决于内部那些
  回调 —— 链条：`useSearchParams` → `writeRunIdToUrl` → `start` →
  `session` → effect → **每次渲染都重连**。重连时服务端把缓冲里的正文
  一次性回放，用户看到「一下全出」，连接被反复重建 → 页面卡。
  实测同一个 run 被订阅了 **39314 次**。

  **ESLint 的 `exhaustive-deps` 不会报这个** —— 它只检查「依赖有没有漏」，
  不检查「依赖是不是稳定」。这是那条规则的盲区。

  两处都要做，缺一不可：
  1. 用 ref 读最新的 `searchParams`（`searchParamsRef`），依赖里换成
     稳定的东西
  2. **hook 的返回值用 `useMemo` 包起来** —— 页面 effect 依赖整个对象
     （lint 规则要求），「安全」的前提就是它 memo 了

- **hook 返回「内嵌 ref 的对象」会被 ESLint 判成「渲染期访问 ref」**。
  `react-hooks/refs` 规则（v7，React Compiler 基础）把「返回对象里含
  ref」的值整体当成「可能是个 ref」，于是在渲染期读它的**任何**属性都
  报错（`stick.ref`、`stick.paused` 都中招）。

  同一份代码在加了一个 hook 之前是绿的 —— 编译器分析的对象图变了，
  规则行为就跟着变。**规则报的「哪里」不可信，要看它真正在防什么**
  （它防的是「渲染期读 ref 可能拿到不一致的值」，而那时读的是 state）。

  修法：ref 改由调用方建、传进 hook（`useStickToBottom(scrollRef, len)`），
  hook 返回的只有普通值与函数。这也是 React 里更常见的写法：ref 归组件所有。

- **`CancelledError` 继承 `BaseException` 而不是 `Exception`**。所以
  `except Exception` **捕不到**它 —— 取消路径要单独一个分支
  （`app/services/agent.py` 的 `run_agent` 里那个）。想判「是不是取消」
  用 `except asyncio.CancelledError:`，它会先于 `except Exception` 命中。

- **取消 run 时要 `await` 后台任务结束**（`runs.py` 的 `Run.cancel`）。
  agent 捕到 `CancelledError` 后的落盘是 `await` ——不等的话结束标记先发，
  随后那个带 `report_id` 的 `done` 帧没人收，那份落盘的报告成了**孤儿**
  （用户看不到「查看完整报告」的入口）。

- **取消时用户已看到的正文要落盘**（`agent.py` 的正文攒取是**边流边攒**）。
  `report_body` 原来只从 `result.text` 攒（那一轮的**收尾**），而正文是
  边收边发的 —— 取消发生在一轮中途时，用户看到的那半截正文既不在
  `result.text` 里也不在 `report_body` 里，落盘出来是空的。变量要放在
  **循环外面**（取消分支是循环外的 `except` 块，看不到循环内的局部变量）。

- **`TestClient` 里的 `asyncio.Event` 不能跨循环用**。`TestClient` 把 app
  跑在另一个线程的另一个事件循环里（portal），测试代码跑在 pytest-asyncio
  的循环里——`asyncio.Event` 绑定创建它的那��循环，跨循环 `set()` 不唤醒
  等待者，测试**永久挂住**。用 `threading.Event`，agent 侧
  `await asyncio.to_thread(ev.wait, timeout)` 等它。

- **flush 失败后 session 会进入「已回滚」状态**（2026-11-08）。实测
  （SQLite + 开启 FK）：第一次 `flush()` 抛 `IntegrityError`，之后任何
  `db.add()` / `flush()` 都抛 `PendingRollbackError`。所以失败处理里
  **必须回滚**，否则一次写入失败会连累后面所有写入。

  用 `await db.begin_nested()`（SAVEPOINT）而不是 `await db.rollback()`：
  后者回滚**整个**事务，把这一轮里已写入的其它内容一起丢掉；
  SAVEPOINT 只回滚那一段。两者都能让 session 继续用，**「session 还能
  用」这个断言分不出它们**——要分开就得验「本轮之前写的东西还在不在」。

- **root logger 默认是 WARNING，应用自己的 `logger.info` 不会输出**
  （2026-11-08）。uvicorn 只配自己的 `uvicorn.*` logger，root 留在
  Python 默认的 WARNING。全仓曾有 9 处 `logger.info` 从没输出过——包括
  「研究被取消，落盘已生成的部分」这种关键事件。症状极隐蔽：代码明明
  写了日志，日志里就是没有，像是那段代码没执行。

  现在 `app/main.py` 的 `_configure_logging()` 把 `app.*` 设成 INFO
  （root 仍留 WARNING，免得第三方库的 INFO 涌进来）。

- **SQLite 的写锁是库级的，且 `flush` 不 commit 就会一直持有**
  （2026-11-08）。研究流跑 30-60 秒，主 session 在这期间如果有过写入
  （`flush` 了但没 `commit`），那个写锁就持有整轮研究——期间别的研究、
  用户的资料上传全被阻塞。

  实测：主 session `flush` 未 commit → 另一个 session 写 **5.3 秒后**报
  `OperationalError: database is locked`（SQLite 默认 busy_timeout 5 秒），
  而且那个 session 被毒化（`PendingRollbackError`）。

  两个结论：
  - 公开来源（`web_sources.py`）用**独立 session** 落库，写完立刻
    `commit` ——见 `ToolContext.session_maker`
  - `async with session_maker() as db:` 的**退出时**才提交。所以块内
    不显式 commit 的话，锁会持有到块结束

- **SAVEPOINT 不持有写锁，裸 flush 持有**（2026-11-08 实测）。同样两个
  session，A 用 `begin_nested()` + flush + `savepoint.commit()`，B 立刻能
  写；A 直接 flush 不 commit，B 5.3 秒后报锁超时。

  差别在于 SQLite 的事务层级：SAVEPOINT 是主事务里的嵌套事务，主事务
  没有写就不持锁。

- **pysqlite 下「RELEASE SAVEPOINT == COMMIT」**（2026-11-08 实测）。
  `begin_nested()`（SAVEPOINT）+ `savepoint.commit()` 会**真的提交**数据
  ——外层事务的 `rollback()` 救不回来。

  后果：任何「用 SAVEPOINT 隔离一段写入」的设计，在 SQLite 上都**不是**
  真正的隔离——它顺手提交了外层事务。切到 Postgres 更是立刻失效
  （那里 SAVEPOINT 不等于 COMMIT）。

  所以本仓里凡是要写库又不能影响主事务的地方，一律用**独立 session +
  立即 commit**（见 `ToolContext.session_maker`）。

- **SQLite 默认不查外键**。`app/db.py` 的 `_enable_sqlite_foreign_keys`
  要显式开。测试里用内存 SQLite 时**必须**开——不然 FK 违规不会报错，
  「造一个会失败的写入来验证降级路径」这类测试会静悄悄通过。

## 7. 前端 e2e（Playwright）

设计取舍与踩过的坑见 `docs/PLAN-e2e-playwright.md`。

```bash
# 首次：装浏览器（只装 Chromium）
cd apps/web
pnpm exec playwright install chromium

# 跑
pnpm run test:e2e              # 全部
pnpm run test:e2e -- explore   # 只跑某个文件
pnpm run test:e2e:ui           # 带界面的调试模式
pnpm run test:e2e:report       # 看上一次的 HTML 报告
```

**不需要起 Python 后端。** 用例在浏览器这一层把发往 `/api/v1/**` 的请求
全部拦下，返回固定数据（`apps/web/e2e/fixtures/mockApi.ts`）。数据请求
本来就全在浏览器里发出，所以拦得住全部。

**下载 Chromium 太慢时用系统装的 Chrome**（本机实测下载只有 ~1MB/s 且会
中断重下）：

```bash
PW_USE_SYSTEM_CHROME=1 pnpm run test:e2e
```

它走 `channel: 'chrome'`，用 `/Applications` 里的 Google Chrome，不下载
~200MB 的 Chromium。CI 不用这条——runner 上会装 Chromium。

四条要知道的：

- **端口是 3100**，不是日常 dev 的 3000。配置在
  `apps/web/playwright.config.ts`。本地会复用已经开着的 3100 server；
  端口被占时换一个。
- **本地用 `next dev --webpack`**（`package.json` 的 dev 脚本已带
  `--webpack`），CI 用 `build` + `start` 对生产构建测（`build` 同样带 `--webpack`，见 §1.1）。
- **文案变了定位器会失效**。断言用的是 `getByRole` + 可访问名称，
  而可访问名称来自 i18n 文案——改文案时测试要一起改。
- **测试要跑在沙箱外**。绑定端口在沙箱里会被拒（`EPERM`）。

**`playwright install` 报「Another process is using the browser cache」**：
上一次下载被中断留下了 stale 锁。清掉再装：

```bash
rm -rf ~/Library/Caches/ms-playwright/__dirlock
pnpm exec playwright install chromium
```

## 链接
- [AGENTS.md（仓库根）](../AGENTS.md) — 硬配置、收尾流程
- [apps/api/CONTRIBUTING.md](../apps/api/CONTRIBUTING.md) — 后端贡献指南
- [docs/CONVENTIONS.md](CONVENTIONS.md) — 编码与设计约定
- [docs/PLAN-e2e-playwright.md](PLAN-e2e-playwright.md) — e2e 决策记录
