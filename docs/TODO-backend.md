# 待办：后端要补的接口与逻辑

> 2026-11-29 立。**从这天起，涉及后端的功能先只做前端页面，后端代码不改**，
> 要补的接口、字段、表、逻辑统一记在这里，后端集中排期。
>
> 每条写清四件事：**要什么**（契约）、**为什么**、**前端哪里在等**、**注意**。
> 前端在等的地方都按「字段可选 / 接口未就绪就如实标注」处理，后端补齐后
> 回来对照本文把前端的占位换掉。
>
> 设计稿里「后端给不出数据」的条目另见 `TODO-design-gaps.md`（A 类），
> 本文只记新增的。
>
> ⚠️ **例外：联网搜索的多 provider 改造已经做完了**（见 §〇）——
> 用户明确要求做后端，那条约定在它上面破了一次例。
> **§〇 到 §一 之间的内容是「已完成的记录」，不是待办。**

## 〇、已完成：联网搜索的多 provider（2026-11-29）

**「后端代码不改」那条约定在这一条上破例了**——用户明确要求做搜索的
provider 改造（见本文末尾的「本轮破例记录」）。

### 现在的三级回退

| 级别 | provider | 需要 key | 结果质量 |
|---|---|---|---|
| 1 | Tavily（原有，行为不变） | `TAVILY_API_KEY` | 标题 + 摘要 |
| 2 | Firecrawl（新增） | `FIRECRAWL_API_KEY` | 标题 + 摘要 + **正文全文** |
| 3 | 模型自带搜索（Anthropic 服务端 `web_search`） | 只要 Anthropic key | 标题 + 链接（服务端只给这两样，**正文要另抓一次网页**） |

**按顺序尝试，一个失败退到下一个。** Tavily 优先是因为它是现有实现——
配了它的用户行为完全不变（角标编号、落库、引用全照旧）。

### 代码落点

| 文件 | 作用 |
|---|---|
| `app/services/search.py` | provider 的选择与 Firecrawl 实现 |
| `app/services/server_search.py` | 模型自带搜索（独立的一次模型请求） |
| `app/services/errors_search.py` | 搜索 provider 的错误分类 |
| `app/services/tools.py` | `_search_providers` / `_try_providers` / `_search_with` |

### 实测到的三条外部事实（2026-11-29，中转站 d.llmapi.pro）

1. **中转站支持服务端 `web_search`**——`web_search_20260209` 与
   `web_search_20250305` 都能用，且与 argus 自己的自定义工具**共存**
   （`tool_use` 块照常识别）。
2. **不是所有模型都支持服务端搜索**：`claude-sonnet-5` ✅ 8 条结果；
   `claude-haiku-5-5` 与 `claude-opus-5-5` ❌ 0 条。失败的样子是
   **HTTP 200、不抛异常、响应里没有 `web_search_tool_result` 块**，
   模型回一句「工具未提供」。所以 `config.py` 的 `search_model`
   **固定成实测可用的模型**，不跟着用户配的 complex_model 走。
3. **新版工具便宜得多**：同一查询 out tokens 5 vs 62（动态过滤在
   模型侧筛掉了冗余）。

### Firecrawl 用的是 v2 端点

`POST https://api.firecrawl.dev/v2/search`。

**v1 的 search 端点在 2026-12-10 停用**（之后返回 HTTP 410）——官方
迁移文档（`firecrawl-docs/migrate-to-v2.mdx`）原话：

> The v1 scrape, crawl, batch scrape, search, map, and account endpoints
> stop working on Thursday, December 10, 2026, 15:00 UTC, and from then on
> they return HTTP 410.

**v2 的请求形状也变了**（照 v1 写会被拒）：

| 字段 | v1 | v2 |
|---|---|---|
| `sources` | `["web"]` | `[{"type": "web"}]`（**对象形式**，见下） |
| `scrapeOptions.formats` | `["markdown"]` | `[{"type": "markdown"}]` |
| 结果位置 | `data` | `data.web`（官方 openapi：`data` 是对象，键为 `web` / `images` / `news`） |
| **`success`** | 有 | **有，且必填**——失败时是 `false` |

⚠️ **`success` 必看**：Firecrawl 的错误是 **HTTP 200 + `success: false`**
（官方错误文档：「``success`` | boolean | **Always ``false`` on errors.**」），
错误体带 `code` / `error` / `jobId`。不看它的话，服务端失败会被当成
「空结果」——模型于是说「网上没有相关资料」，而真因是 Firecrawl 挂了。

⚠️ **响应有两种形状，都认**（`services/search.py` 的 `_parse_firecrawl`）：
不抓正文时结果在 `data.web`；**带 `scrapeOptions`（抓正文）时 `data`
直接是数组**。写成只认一种就会**静默丢掉整批结果**。

`tests/test_search_provider.py` 里有两条测试守住这些（端点路径 +
请求体形状），另有 410 的专门处理——文案要说「端点已停用」而不是
笼统的「服务不可用」。

#### v2 请求形状：对着官方 openapi 核过（2026-11-29）

上一版这里写的是「只对着官方文档核对过，没有对着真 API 实测」。现在
**对着官方 openapi 逐字段核对过**（`firecrawl-docs` 的
`v1/api-reference/v2-openapi.json`，`POST /search` 的 requestBody），
结论：**我们代码里写的 payload 与官方 schema 完全一致，不需要改。**

逐字段对照：

| 字段 | 我们的写法 | 官方 openapi | 判定 |
|---|---|---|---|
| `query` | 字符串 | `{"type": "string"}`，**required** | ✅ |
| `limit` | `max(1, min(max_results, 5))` | integer，min 1 / max 100 | ✅ |
| `sources` | `[{"type": "web"}]` | array，items 是 `oneOf` 对象（`Web`/`Images`/`News`），**每项 required `type`** | ✅ 用的是对象形式 |
| `scrapeOptions.formats` | `[{"type": "markdown"}]` | `$ref: Formats`，items 是 `oneOf` **对象**（`Markdown`/`HTML`/…），required `type` | ✅ |
| `scrapeOptions.onlyMainContent` | `true` | boolean | ✅ |
| `scrapeOptions.timeout` | `25000` | integer，「Timeout in milliseconds」 | ✅ 单位是毫秒 |
| `timeout`（顶层） | `25000` | integer，「Timeout in milliseconds」，default 60000 | ✅ 顶层也有 |

⚠️ **修正上一版的一处说法**：上一版写「`sources` 的字符串形式 `["web"]`
也接受」。**官方 openapi 里 `sources.items` 只有对象变体，没有字符串
变体**（`oneOf` 里三个分支全是 `type: object`）。字符串形式只出现在
`docs.firecrawl.dev/features/search` 的示例里（那是 SDK 层的糖，
SDK 帮你转成对象）。**直接打 HTTP 时应当用对象形式**——我们代码用的
正是对象形式，所以没问题。

⚠️ **仍未实测的部分**：本机没有 Firecrawl key，**真 API 没有成功跑过一次**
（用假 key 打过去，四个 payload 变体——对象/字符串 `sources`、
对象/字符串 `formats`、外加一个未知字段——**全部先返回 HTTP 401
`{"success":false,"error":"Unauthorized: Invalid token"}`**）。
即：**鉴权在 body 校验之前**，所以探针无法区分 body 形状对错，
只证明了「错误形状也不会漏 400」。**首次部署时若报 400，第一处要查的
就是这里的 payload**（对照上表）。

### 为什么第 3 级是「独立的一次模型请求」

服务端工具的结果**内联**在响应里，不走 argus 的 `tool_result` 通道——
模型看不到 argus 生成的角标编号 `[n]`，结果也不会落成
`document_chunks` 行（即：**不会成为可引用的来源**，角标点不动）。
加进主循环的 tools 还会让「流被掐断后整轮重发」的 `reset_keep_chars`
语义难以保证正确。

所以做法是：**单独发一次请求只要搜索结果**，自己解析、自己落库、
自己编号，再作为普通文本喂回主循环。

### 已知限制

- **服务端搜索要多抓一次网页**。服务端搜索只给标题与链接，而落库会
  跳过正文为空的结果——所以它要为每条结果**抓一次网页正文**
  （并发抓，最多 5 条）。抓不到时退回用标题，那条结果仍然可引用，
  但 critic 只能核到标题、核不了原文。这是它排在最后的原因之一。
- **Firecrawl 的 key 在页面上配不了**（前端未改，设置页没有这一格）。
  但**后端接口已经能写**（`provider_credentials.firecrawl_api_key` 列 +
  `PUT /api/v1/settings/credentials` 接受 `firecrawl_api_key`）——所以
  除了环境变量 `FIRECRAWL_API_KEY` 与
  `scripts/set_default_credentials.py --firecrawl-key` 写共享默认行，
  也可以直接调接口写用户行。前端加一格就能在页面上配。

  ⚠️ 用户层的 Firecrawl key 打**官方**端点（`firecrawl_base_url` 只有
  部署层能配）——那正是「用户填的是官方 key」时的正确行为。

### ✅ 开发库已跑迁移（2026-11-29）

`apps/api/argus.db` 已从 `b2c3d4e5f6a7` 升到 `d5e9f2a30b81 (head)`，
`firecrawl_api_key` 列已就位：

```
$ .venv/bin/python -m alembic current
d5e9f2a30b81 (head)
```

**不跑会 500**——不是「Firecrawl 那格读不到」，而是**整个凭据解析路径
都挂**。实测（用真实 schema 造一个缺该列的库）：

```
OperationalError: no such column: provider_credentials.firecrawl_api_key
[SQL: SELECT provider_credentials.id, ...]
```

原因是 ORM 的 `select(ProviderCredentials)` 会列出**全部列**，少一列
就整条查询失败——而凭据解析在每次研究、每次资料上传时都要跑。

这与 `apps/api/CONTRIBUTING.md` §10.1 说的「不重启跑的还是旧代码」是
同一类问题：**不报错不等于没问题**，这里是「报的是另一个错」。

迁移本身已验证：`tests/test_migrations.py` 的
`test_upgrade_head_produces_schema_matching_orm` 跑完所有迁移后
schema 与 ORM 声明**完全一致**（含新列）。

⚠️ **换个开发库/新机器时仍要跑一次**——`argus.db` 不入库，
迁移记录在 `alembic/versions/`，库文件是各自本地的。

## 一、研究记录（会话）

### BE-1. 报告改名

> ✅ **已完成（2026-11-29）**。落地实况见下方「落地实况」。

- **要什么**：`reports` 加一列 `title`（`String(200)`，可空，空 = 用 `question` 显示）；
  新增 `PATCH /api/v1/reports/{id}`，请求体 `{ "title": string }`（去首尾空白，
  1–200 字；传空串 = 清掉自定义标题、恢复显示原问题），返回 `ReportSummaryV`。
  `ReportSummaryV` / `ReportDetailV` 加 `title: str | None`。
- **为什么**：侧边栏与研究记录页要能给会话改名。问题原文往往很长，或是
  「原问题 + 追问：…」的拼接，用户需要一个自己认得住的名字。
- **前端在等**：`components/argus/SessionMenu` 里的「重命名」（侧边栏与研究记录页共用，现在禁用并标「即将支持」）。
  补齐后：`lib/api/reports.ts` 加 `renameReport`，菜单里换成行内编辑，改完 `notifyReportsChanged()`；
  会话标题优先显示 `title`（`lib/research/threads.ts` 的归组也要按 `title ?? question`）。
- **注意**：要写 Alembic 迁移（加列，不回填）；归属校验与 `DELETE` 相同（不是自己的 → 404）。

#### 落地实况（2026-11-29）

- **迁移**：`a7d3b8e4f102`（`reports` 三列一次加齐，含 BE-2/BE-3/BE-8 的列）。
- **`title` 的存储语义与原文有一处修正**：去首尾空白后**为空一律存 NULL**，
  而不是存空串。这样 `title` 只有「无标题 / 有标题」两种取值，前端不必
  单独判空串（`'' ?? question` 会得到 `''`，界面会渲染出空白标题）。
- **`title` 是必填字段**（漏传 → 422）：「没传字段」与「传空串」必须区分，
  后者是明确的破坏性动作（清除标题），不该由一次字段漏传顺手触发。
- **前端**：`SessionMenu` 的「重命名」改成**行内编辑**——输入框**不在**菜单面板里
  （面板监听 `window` 的 scroll，一滚动就关，输入框会跟着消失）。
  空格卡片不传 `onRename`，因此没有这一项。

### BE-2. 研究记录搜索

> ✅ **已完成（2026-11-29）**。

- **要什么**：`GET /api/v1/reports` 加查询参数 `q`（可选，1–100 字），按
  `title`（BE-1 之后）与 `question` 做包含匹配（`ILIKE '%q%'`，转义 `%` `_`）；
  `total` 是**匹配后**的总数。
- **为什么**：研究记录页的搜索框；会话多了以后用户靠关键词找。
- **前端在等**：研究记录页（`app/(dashboard)/reports/page.tsx`）的搜索框。后端补齐前前端只在
  **已加载的记录**里筛，界面上写明「搜索只在已加载的 N 条里查找，全量搜索即将支持」。

#### 落地实况（2026-11-29）

- 实现用 SQLAlchemy 的 `icontains(term, autoescape=True)`（SQLite 上已实测：
  `%` 与 `_` 转义成字面量，且大小写不敏感）。
- `total` 与 items **共用同一个 where 条件**——全量 count 会让页码算错。
- 前端加了 **300ms 防抖**（原来零防抖，改成服务端搜索后每敲一个键打一次请求），
  并保留了原有的请求序号机制（`seqRef`）来丢弃过期响应。
- 前端保留了一条**后端未就绪时的兜底**：判据是「带搜索词请求回来的每一条
  都含那个词」，不成立就退回本地过滤并如实显示旧文案。

### BE-3. 追问与原问题的关联

> ✅ **已完成（2026-11-29）**。

- **要什么**：`reports` 加一列 `parent_report_id`（可空，外键指向 `reports.id`，
  `ON DELETE SET NULL`）；`AskRequest` 加可选 `parent_report_id`，研究落盘时写进去
  （需校验那份报告属于同一用户）。`ReportSummaryV` 加 `parent_report_id: int | None`。
- **为什么**：侧边栏要把同一个问题的多轮追问折成一组。现在每轮追问都是一份
  独立报告，前端只能靠问题文本里的「\n\n追问：」推测归组——用户改了问题文本、
  或从别处复制问题，推测就会错。
- **前端在等**：侧边栏与研究记录页的多轮追问分组。补齐前按文本推测（`lib/research/threads.ts`
  的 `splitQuestion` / `groupThreads`），补齐后改成按 `parent_report_id` 链归组。
- **注意**：历史数据没有关联，迁移可以按「问题以另一份报告的问题 + `\n\n追问：`
  开头」回填一次；回填不了的保持空。另：追问现在**没有带上一轮报告的内容**
  （只拼了问题文本），要不要让追问真正接上前文是另一个产品决定，与本条分开。

#### 落地实况（2026-11-29）

- **校验做两次**：开流前（`POST /ask`，抢并发槽位**之前**——404 是请求本身的问题，
  不该占着槽位）+ **落盘前再复核一次**。研究要跑 30–60 秒，期间用户可以在
  另一个标签页删掉父报告；那时 INSERT 会撞外键，**整份报告连同正文一起回滚**，
  而正文已经流给用户了。复核发现父报告已失效就退回成独立报告（`persistence.py`
  的 `_resolve_parent_report_id`）。
- **`parent_report_id` 挂在账本上**（`TurnLedger`），不是给每个函数加参数——
  三条落盘路径（正常 / 取消 / 崩溃）都只拿到账本，挂账本上一次也不会漏。
- **历史数据没有回填**（原文说「可以回填一次」）：前端保留了按文本推测的兜底，
  回填的收益不大而写错的风险实在。回退到文本推测时界面与现在一致。
- **前端归组**：`groupThreads` 改按 `parent_report_id` 链归组，链断或成环时
  回退到文本推测。`lib/research/spaces.ts` 的 `claimReports`（第三处按文本
  匹配的地方）同样改成优先用链。

### BE-8. 会话置顶

> ✅ **已完成（2026-11-29）**。

- **要什么**：`reports` 加一列 `pinned_at`（`UtcDateTime`，可空，空 = 没置顶）；
  新增 `PUT /api/v1/reports/{id}/pin` 与 `DELETE /api/v1/reports/{id}/pin`（幂等，返回 `ReportSummaryV`），
  `ReportSummaryV` 加 `pinned_at: datetime | None`；`GET /api/v1/reports` 加可选 `pinned=true`
  只列置顶的（按 `pinned_at` 倒序）。
- **为什么**：侧边栏要把常用的会话固定在最上面。现在前端先存在浏览器本地
  （`lib/research/pins.ts`，键 `argus.pinnedThreads.<userId>`），有三个缺口：
  换浏览器 / 清缓存就丢；按原问题文本记，会话改名（BE-1）后对不上；
  只能置顶最近 30 份报告里的会话——更早的会话不在侧边栏那份列表里，置顶了也显示不出来。
- **前端在等**：`components/argus/SessionMenu` 的「置顶 / 取消置顶」、侧边栏的置顶排序
  （`app/(dashboard)/components/NewShell` 的 `withPins`）。补齐后：侧边栏另取一次
  `pinned=true` 的列表放在最上面；置顶记在会话的**首轮**报告上（BE-3 之后按根报告），
  首次加载时把本地存的置顶迁到后端一次再清掉本地键。
- **注意**：要写 Alembic 迁移（加列，不回填）；归属校验与 `DELETE` 相同（不是自己的 → 404）。

#### 落地实况（2026-11-29）

- **用「时间」而不是布尔位**：重复置顶时保留**首次**置顶的时间，侧边栏才有
  稳定的排序依据（布尔位做不到「保持原值」）。
- **置顶记在根报告上**（`parent_report_id` 为 null 的那一轮），不是每一轮都记。
- **本地旧置顶的迁移**：首次加载时按「原问题文本」找回对应的根报告并置顶，
  **每条都找到且全部置顶成功**才清本地键；任何一条失败或没匹配上都保留
  本地键（下次加载再迁）——先清本地再置顶，中途失败用户的置顶信息就永久丢了。
- `lib/research/pins.ts` 的 `usePinnedThreads` / `PinnedThreads` 迁移后已无调用方，
  文件保留（迁移逻辑还要用它读旧数据）。

## 二、来源卡

### BE-4. 引用带日期

- **要什么**：SSE 的 `ReferenceV` 与 `ReportCitationV` 各加两个可选字段：
  - `uploaded_at`：用户资料的上传时间（`sources.created_at`，ISO 8601 UTC）；公开来源不给。
  - `published_at`：公开网页的发布日期（Tavily 结果里有 `published_date` 时才给）；
    没有就不给，**不用检索时间冒充**。要在 `web_sources.py` 建公开来源时把它存下来
    （`sources` 加一列 `published_at`，可空，要迁移）。
- **为什么**：来源卡显示资料日期，帮用户判断时效（参考 Kimi 的来源卡）。
- **前端在等**：悬停来源卡、来源清单。字段可选：有就显示，没有就不显示。
- **注意**：Tavily 普通搜索不一定返回 `published_date`（新闻类才稳定有），以实测为准。

### BE-5. 来源与报告的点赞点踩

- **要什么**：新建表 `feedback`：`id`、`user_id`、`report_id`（可空：还没落盘的那一轮
  用 `run_id`）、`run_id`（可空）、`chunk_id`（可空：空 = 对整份报告的评价）、
  `vote`（`up` / `down`）、`created_at`、`updated_at`；唯一约束
  `(user_id, report_id/run_id, chunk_id)`。接口：
  - `PUT /api/v1/feedback`，请求体 `{ report_id?, run_id?, chunk_id?, vote: 'up'|'down' }`，幂等（同一目标再投 = 改票）；
  - `DELETE /api/v1/feedback`（同样的目标键）= 撤销；
  - 报告详情与 SSE 的引用表里带上当前用户已投的票（`my_vote?: 'up'|'down'`），刷新后能还原。
- **为什么**：用户标出「这条来源有用 / 没用」「这份报告好 / 不好」，以后用来统计
  哪些来源常被踩、优化检索与写作流程。
- **前端在等**：悬停来源卡右上角、报告末尾的点赞点踩。补齐前前端只在页面内切换
  选中态，**刷新即丢**，按钮旁如实写「暂不保存」。
- **注意**：要迁移；按 `user_id` 隔离；`chunk_id` 被删（资料删除级联）时反馈保留但置空，
  统计时按 `report_id` 归档。

## 三、资料库

### BE-6. 启动时回收卡住的摄取

> ✅ **已完成（2026-11-29）**。

- **要什么**：`lifespan` 启动时把 `status` 处于 `pending` / `parsing` / `chunking` /
  `embedding` 且超过 N 分钟没更新的资料标成 `failed`，`error_message` 写「处理被中断，
  请重新上传」，`chunk_count` 归零（同 `mark_failed` 的口径）。
- **为什么**：摄取用 `asyncio.create_task` 跑在 API 进程里，进程重启（含开发时的
  `--reload`）会让资料永远停在中间态；前端资料库页因此会一直轮询。
- **前端在等**：资料库列表轮询已加 10 分钟上限兜底（`library/page.tsx` 的
  `LIST_POLL_MAX_MS`），后端回收补齐后中间态不会再永久存在。
- **注意**：补偿要覆盖四处状态（正文行 / FTS / 向量 / `chunk_count`），见根 `CLAUDE.md` §2。

#### 落地实况（2026-11-29）

- 阈值 **30 分钟**（`STUCK_INGEST_TIMEOUT`）。不能更小——10 分钟会误杀「慢但正常」
  的大 PDF（用户正看着进度条，它被标成失败并清掉切片）。
- **四处补偿抽成 `_purge_source_chunks`**，原来的 `_clear_stored` 改为复用它——
  两处口径不可能漂移。
- **逐条独立**：一条资料回收失败不影响下一条，失败用 `logger.exception` 留下
  「是哪条没清干净」的线索，不静悄悄咽掉。
- **依赖必须走 `dependency_overrides`**（lifespan 不是路由，没有依赖求解器，
  得手动查覆盖表）——直接调 `SessionLocal()` / `get_vector_engine()` 会让测试
  静悄悄连上开发库 `argus.db`（项目规矩：测试绝不碰开发数据库）。
- **test 环境整个跳过**：`TestClient(app)` 会跑 lifespan，而不少测试直接构造它，
  那时覆盖表是空的。回收逻辑本身由 `tests/test_stuck_ingest_recovery.py` 直接调
  `recover_stuck_ingests` 覆盖。
- 覆盖不合法时**不回落到真实实现**（回落就是连开发库）——宁可报错，错误被调用方
  吞掉，API 仍起得来。

### BE-7. 扫描件 PDF 的报错文案

- **要什么**：`parser.py:86` 的 `ParseError("PDF 里没有可提取的文字，可能是扫描件（需 OCR）")`
  改成画板文案「这是扫描件，暂不支持。请上传文本型 PDF，或先用文字识别工具把它转成
  文字，再重新上传。」；同步改 `tests/test_parser.py:151` 的 `match="OCR"` 断言。
- **为什么**：设计规范要求文案不出现内部术语（OCR），画板 `LibAdd.dc.html` 写的是上面那句。
- **注意**：改的是对外文案与测试断言，改前需用户确认（全局规则：不为变绿改断言）。
  若要像画板那样「粗体标题 + 说明」两层显示，可让后端返回 `error_title` + `error_message`
  两个字段，前端 `QueueMonitor` 的失败框分两行渲染。

---

## 四、新模块：研究空间 / 知识图谱 / 概览（2026-11-29 设计稿已过）

> 设计稿：`docs/design/proposals/new-modules.html`（用户 2026-11-29 评审通过）。
> 前端先按设计稿做页面；下面是各模块要后端补的部分。

### BE-9. 研究空间

- **要什么**：
  - 新表 `spaces`（`id`、`user_id`、`name` 1–60 字、`description` ≤ 500 字、`instructions` ≤ 2000 字
    研究要求、`created_at`、`updated_at`）；新表 `space_sources`（`space_id`、`source_id`，联合主键）；
    `reports` 加 `space_id`（可空，外键 `ON DELETE SET NULL`）。
  - 接口：`GET/POST /api/v1/spaces`、`GET/PATCH/DELETE /api/v1/spaces/{id}`、
    `PUT/DELETE /api/v1/spaces/{id}/sources/{source_id}`、`PATCH /api/v1/reports/{id}` 支持改 `space_id`
    （「⋯ 移到空间」）；`GET /api/v1/reports` 加可选 `space_id` 过滤。
    列表项带 `report_count`、`source_count`、`updated_at`（标量子查询，避免 N+1）。
  - `AskRequest` 加可选 `space_id`：检索只在该空间绑定的资料里找（向量与 BM25 两路都要过滤），
    并把 `instructions` 拼进写作阶段的提示；报告落盘写 `space_id`。另加可选 `web: bool`（公开网络开关）。
- **为什么**：一个课题一个空间，研究、资料、研究要求放在一起；提问时检索范围可控。
  顺带补上研究页「你的资料和公开网络」那个点不动的范围下拉（`TODO-design-gaps.md` A 类）。
- **注意**：归属校验——空间、资料、报告都必须属于当前用户（不是自己的 → 404，不能把别人的资料绑进来）；
  删空间不删报告和资料，只解除关联。检索过滤要在 sqlite-vec 查询里做，而不是取回来再筛
  （取 top-k 后再筛会让空间内的结果被挤掉）。要写 Alembic 迁移。
- **第二期**：空间的「结论」标签页——从每份报告抽出核心结论存下来（新表 `space_findings`），
  后一次推翻前一次时标出来。先不做。

### BE-10. 知识图谱的关系接口

- **要什么**：`GET /api/v1/graph?space_id=`，一次返回当前用户的
  `nodes`（研究：`id`、`question`、`space_id`、`created_at`；资料：`source_id`、`title`、`source_type`、
  `space_ids`；公开网络来源：按规范化后的 `url` 合并，`url`、`title`）与
  `edges`（研究 → 来源，`weight` = 该来源在这份报告里被引用的切片数之和）。
- **为什么**：图谱要全量关系。现在只能逐份报告拉 `citations`（N+1），报告一多首屏就很慢。
- **注意**：公开网络来源不落 `sources` 表（联网搜索结果只在报告引用里有 `url`），合并键要在后端定：
  去掉协议、`www.`、末尾斜杠和追踪参数；节点数设上限（如 500），超了按引用次数截断并在响应里带 `truncated`。

### BE-11. 概览的汇总接口

- **要什么**：`GET /api/v1/stats/overview?range=7d|30d|all`，返回研究次数、平均 / 最长用时、
  输入 / 输出 Token 合计、引用处数、存疑处数、被引资料份数、与上一个同长周期的对比；
  按天的研究次数与 Token（输入、输出）序列；被引最多的资料 Top N；用时最长的研究 Top N。
- **为什么**：前端可以先拉全量报告自己算（字段都有：`input_tokens`、`output_tokens`、`elapsed_ms`、
  `citation_count`、`created_at`），但报告多了不可行；存疑数只在报告详情里，列表拿不到。
- **注意**：按天分桶要按用户时区（前端传 `tz`，或返回 UTC 时间戳由前端分桶），否则跨零点的研究会算错天。
  旧的 `/dashboard` 页没有入口，概览上线后可以替换它。

## 五、资料预览与加载性能（2026-11-30 前端排查得出，后端未改）

前端已做：资料预览抽屉（用 `/sources/{id}` + `/chunks` 拼回解析后的正文）、来源卡文件名跳资料库
（`/library?source=<id>`）、`fetchChunks` 进行中请求去重、GET 不再带 `Content-Type`（省掉预检）、
侧边栏不再每次换页重拉。下面是只能后端做的部分。

### BE-12. 原始文件下载

- **要什么**：`GET /api/v1/sources/{id}/file`，走 `_owned` 校验归属；`storage_path` 为空（联网来源）
  或文件不在返回 404。`Content-Type` 按 `source_type`（pdf → `application/pdf`；docx → 对应 MIME；
  html / text → `text/plain; charset=utf-8`）；pdf 用 `inline`，其余 `attachment`，`filename*=UTF-8''<title>`；
  加 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox`。
- **为什么**：预览抽屉的「原文件」现在标「即将支持」，PDF 看不到版式。
- **安全**：API 与前端共用 cookie，用户上传的 HTML 若按 `text/html` 内联返回就是存储型 XSS——**禁止**内联 HTML。

### BE-13. 拼好的全文 / 分段取切片

- **要什么**：`GET /api/v1/sources/{id}/text` 返回 `{ text, pages: [{page, start, end}], chunks: [{id, chunk_index, page, start, end}] }`
  （全文偏移）；或给 `/chunks` 加 `offset/limit/around_chunk_id`；以及单切片 `GET /sources/{id}/chunks/{chunk_id}`。
- **为什么**：`/chunks` 一次返回全量，大文件可能上万片；报告页悬停角标也要拉整份资料。前端
  `lib/sourceText.ts` 的拼接因切片重叠，被引片段开头约 64 字会归到上一片显示。

### BE-14. 引用带来源类别

- **要什么**：`ReferenceV`（SSE reference 事件）与 `ReportCitationV` 加 `origin: 'web' | 'upload' | 'url_import'`
  （前端类型已有可选字段，`explore/sources.ts` 的 `citationTargetOf` 有值就用）。顺带：前端 `SourceTypeV` 没有 `'web'`，
  后端 `GET /sources/{id}` 对联网来源会返回它，补字段时一起对齐。
- **为什么**：网址导入的用户资料也带 `url`，现在点来源卡文件名会被当成网页在新标签打开；用户定的是**跳资料库**。

### BE-15. 列表接口不读正文

- `GET /api/v1/reports` 用 `select(Report, …)` 取整行（`app/gateway/reports.py:103`），把 `content` 全文也读出来，
  `ReportSummaryV` 并不需要。改 `.options(defer(Report.content))` 或只选摘要列。验收：SQL 里不出现 `reports.content`。

### BE-16. `runs/latest` 没有进行中研究时不回 404

- `app/gateway/research.py:249-251` 在正常的「没有 run」状态回 404，浏览器 Network / 控制台每次都有一条红色 404，
  用户会以为出错。改成 200 + `null`（或 204），前端 `lib/api/research.ts:32` 同步改——契约变化，两边一起改。

### BE-17. SQLite 开 WAL + busy_timeout

- `app/db.py:28-32` 的 connect 事件只设了 `foreign_keys=ON`；业务 engine 与向量 engine（`services/vectorstore.py:185`）
  共写同一个文件，摄取提交时会挡住 `GET /sources` 等读请求（资料库「有时卡」的可能原因之一）。两个 engine 都执行
  `PRAGMA journal_mode=WAL` 与明确的 `busy_timeout`。先确认当前模式：`sqlite3 apps/api/argus.db 'PRAGMA journal_mode'`（[未核实]）。
- 可选：CORS 中间件（`app/main.py:211-216`）设 `max_age`，减少 PATCH/PUT/DELETE 的预检次数。

## 六、模型提供方（2026-11-30 读代码与官方文档核对，后端未改）

### BE-19. 直连 Anthropic 官方 API 会被 `budget_tokens` 挡住（**已修 2026-11-30**，用户明确要求，属本阶段破例）

> **落地**：`agent_turn._build_turn_request` 改为 `thinking: {type: "adaptive", display: "summarized"}` +
> `output_config: {effort: "medium"}`（`THINKING_EFFORT`）；`MAX_OUTPUT_TOKENS` 4096 → 16000（adaptive 无独立思考上限）。
> 测试 `test_request_uses_adaptive_thinking_with_room_for_text`、`test_request_asks_for_summarized_thinking`
> 改为守新契约，放到旧实现上会红。ruff / mypy 通过；全量 pytest 1173 过、9 败，9 条在改动前代码上同样失败
> （本机沙箱断网 + 测试环境凭据，集中在 Tavily / 搜索兜底，与本改动无关）。
> **[未核实] 还没用真实 key 跑过**：官方 API 与中转站上 adaptive 是否都接受、medium effort 下正文长度是否够，
> 都要实测一次（会产生少量费用）。下面是原始分析，保留作依据。

- **现象**：设置页只填官方 key、中转站地址留空（→ base_url 为 None，走 `api.anthropic.com`），模型填
  `claude-sonnet-5` / `claude-haiku-5-5`，研究**第一轮就 400**。
- **根因**：`services/agent_turn.py:388` 每轮都发 `thinking: {type: "enabled", budget_tokens: 2048, display: "summarized"}`。
  按 claude-api 官方参考，`budget_tokens` 在 Sonnet 5 / Sonnet 5.5 / Opus 5.5 / Opus 5 / Haiku 5.5 / Fable 5.x 上
  **已移除，发了直接 400**；当前生效的写法是 `thinking: {type: "adaptive", display: "summarized"}`，深度用
  `output_config: {effort: ...}` 控制。现在能跑，是因为中转站（llmapi.pro）对这个字段做了兼容——
  `agent_turn.py` 的实测表是在中转站上测的，不代表官方 API。
- **改法**：改成 adaptive + 显式 effort；重跑 docstring 里那组实测（官方 API 与中转站各一遍），确认
  「thinking 吃光 max_tokens、正文 0 字」的老问题在 adaptive 下不复现（effort 不是硬上限，可能要配合调 `MAX_OUTPUT_TOKENS`）。
- **顺带核对**：
  - 模型 ID：`claude-sonnet-5`、`claude-haiku-5-5` 在官方 API 上有效；当前 Sonnet 是 `claude-sonnet-5-5`。
  - 服务端搜索 `web_search_20260209` 在 Sonnet 5 / 5.5、Opus 5.5 上可用，**Haiku 5.5 不在 20260209 的支持列表里**——
    `config.search_model` 默认 `claude-sonnet-5`，不受影响；但它是部署级配置、用户改不了，直连时也照样用它。
  - 官方 API 上 web search 是否需要在 Console 里先给组织开启 [未核实]，失败表现是静默的（HTTP 200、没有结果块）。
  - 设置页「中转站地址」的文案要补一句「直连官方留空」（前端改动）。

### BE-18. 支持任意模型：加一条 OpenAI 兼容通路

- **要什么**：保留现有 Anthropic Messages 通路不动，新增一条 **OpenAI 兼容 Chat Completions** 通路，覆盖 GPT、DeepSeek、
  通义千问、Kimi、智谱、OpenRouter、Ollama、vLLM、Gemini 兼容端点等。用已装的 `openai` SDK（嵌入已在用），
  **不引入 LiteLLM**：LiteLLM 官方文档自己标注了「Anthropic 扩展思考 + 工具调用」与 OpenAI 兼容格式不完全兼容，
  而这正是本项目主循环的核心链路。
- **字面意义的「任意模型」做不到**：模型至少要支持工具调用、上下文够长、能稳定按格式输出 `[n]` 引用与 JSON。
- **要改的地方**：
  1. **凭据**：`provider_credentials` 加 `protocol`（`anthropic` | `openai_compatible`），字段名去掉 `anthropic_` 前缀
     或另起一组；迁移要向后兼容。两条硬边界照旧：key 与 base_url 成对解析（`credentials._pair`），
     base_url 写入过 `validate_base_url`（SSRF）。client 缓存按 `(protocol, key, base_url)` 分桶。
  2. **请求构造**（`agent_turn._build_turn_request`）：按协议分支。OpenAI 通路不发 `thinking`，工具定义转 OpenAI 的
     `tools: [{type: "function", function: {...}}]`。
  3. **流式解析**：另写一份——工具调用参数分段到达要自己拼；DeepSeek / Kimi 等的 `reasoning_content` 可接到
     「AI 正在想什么」，没有就不显示。
  4. **多轮回传**：OpenAI 通路没有 thinking signature 约束，但 `tool` 角色消息格式不同。
  5. **错误分类**：`classify_llm_error` 补 openai SDK 的异常类型（仍按**类型**分档，不按字符串）。
  6. **服务端搜索兜底**：只有 Claude 有；OpenAI 通路只走 Tavily → Firecrawl，两级都失败如实报错。
  7. **Supervisor / Analyst / 引用校验**（`stages.py`、`faithfulness.py`）：同样按协议分支；它们依赖 JSON 结构化输出，
     要在几款主流模型上实测稳定性。
  8. **能力检测接口**：`POST /api/v1/settings/credentials/test` 发一次带工具的小请求，返回
     `{ok, supports_tools, error_code}`；不支持工具调用时设置页直接提示「这个模型不能用于研究」。
- **前端**（阶段内可先做）：设置页加「协议」选择与「测试连接」；接口未就绪前如实标「即将支持」。

## 破例记录（2026-11-30）：直连官方 API 的 thinking 参数

用户原话：「提交一下文档并且修复一下直连的问题」。改动范围只有主循环的请求构造（BE-19）：
`app/services/agent_turn.py`、`app/services/agent.py`（再导出名 `THINKING_BUDGET_TOKENS` → `THINKING_EFFORT`）、
`tests/test_agent_loop.py`、`tests/test_thinking_stream.py`。没有模型 / 迁移 / 接口契约变化。

## 本轮破例记录（2026-11-29）

**「涉及后端的功能一律不写后端代码」这条约定，在联网搜索这一条上被用户明确推翻了。**

原话：搜索部分不一定就要用 tavily，也可以用别的（比如 firecrawl），
然后用默认的模型自带的搜索兜底。其余的就做你能做的。

于是本轮改了 `apps/api/**`。**改动范围**：

| 类别 | 内容 |
|---|---|
| 新增文件 | `app/services/search.py`、`app/services/server_search.py`、`app/services/errors_search.py`、`alembic/versions/d5e9f2a30b81_*.py`、`tests/test_search_provider.py` |
| 改动文件 | `app/config.py`、`app/models/credentials.py`、`app/schemas/credentials.py`、`app/services/credentials.py`、`app/services/errors.py`、`app/services/tools.py`、`app/gateway/credentials.py`、`app/gateway/dashboard.py`、`scripts/set_default_credentials.py`、`tests/test_dashboard.py`、`tests/test_credentials_resolution.py`、`tests/test_credentials_security.py` |

**顺带修的两处旧账**（都是本轮改动碰到的行，不修就是「本轮引入」）：

- `app/services/credentials.py` 的 `_build` 早先就超了 ruff 的
  参数上限（16 个）与语句上限（57 > 50）。加 Firecrawl 的两个参数只会
  更糟，所以**把三层收敛成 `CredentialLayer` 数据类**——加能力不用加
  参数，两条违规一并消失。
- `app/services/errors.py` 的 `classify_tool_error` 返回数 9 → 仍是 9，
  但把「provider 自己的异常」抽成 `_provider_error_class`，新增 Tavily
  与搜索两个来源时不用再堆分支。

**自查时抓到的 bug**（已修并补了测试）：

1. **兜底不可达**（`tools.py`）：「一个外部 provider 都没配」的判断在
   兜底**之前**抛异常，于是「模型自带搜索」永远走不到——而那正是它
   存在的唯一理由（它不需要任何 key）。改成兜底之后才判断。
2. **全空格查询会真的发请求**（`tools.py`）：空查询的检查写成
   `if not query`，而 `"   "` 是真值。要 `strip()` 之后才判。
3. **服务端搜索的结果一条都落不了库**（`server_search.py`）——
   **最严重的一个**。服务端搜索只给标题与链接，而
   `web_sources.register_web_sources` 会跳过正文为空的结果
   （`if not content.strip(): continue`）——于是整条路径拿不到任何
   **可引用来源**（角标点不动、没有出处）。
   修法：为每条结果抓一次网页正文（与 Firecrawl 的 `scrapeOptions`
   同一个效果），**并发抓**（最多 5 条，最坏 20 秒而不是 100 秒）。
4. **常量重复**（`search.py` 与 `tools.py` 各一份
   `SEARCH_MAX_RESULTS` / `RESULT_CONTENT_CHARS`）：常量归位到
   `search.py`（更底层的一方），`tools.py` 从那里 import。

**测试的缺口**（第 3 条暴露的）：原来的测试只断言 `url` 与 `title`，
**没断言正文非空**——所以「结果能不能落库」这条关键性质没被守住。
变异测试（把 `excerpt` 填成标题）时测试**不会变红**。现在补了
断言。

## 一轮 CR 的发现（`/code-review high`，2026-11-29）

CR 报了 10 条，**逐条独立验证后**：8 条成立、2 条不成立（`_fallback_key`
死代码那条——修 #6 时删了它又加回来了，现在有真实调用点；`.env.example`
被删那条是沙箱 Read-deny 造成的假象，见下）。成立的都已修并补了回归测试。

### 成立且已修

| # | 发现 | 严重度 | 修法 |
|---|---|---|---|
| 1 | **「模型自带搜索」在生产路径上是死代码** | important | `available_tools` 只看外部 provider 决定要不要暴露搜索工具 → 「只配了 ANTHROPIC_API_KEY」的部署**看不到搜索工具**，第三级永远走不到。修法：`_search_providers` 在有 Anthropic key 时把 `"server"` 加进链，`available_tools` 据此判断 |
| 2 | **工具名与实际 provider 不符** | important | 工具名对模型是 `tavily_search`（契约，改名会破坏 prompt 缓存），但实际跑的可能是 Firecrawl。文案只说「工具 tavily_search 鉴权失败」会让人以为 Tavily 坏了。修法：文案附上「失败的是 firecrawl 这一路」 |
| 3 | **兜底的错误覆盖了真因** | important | 早先「保留前一个错误、丢弃兜底的」——于是 Firecrawl 401（key 无效）被报成「稍后重试」，模型反复重试烧光轮次。修法：记第一个**不可重试**的错误，优先报它 |
| 4 | **服务端搜索没有超时** | important | `SERVER_SEARCH_TIMEOUT_SECONDS` 定义了却没用。中转站挂起时 SSE 流停在那里不结束也不发 error 帧。修法：`asyncio.wait_for` 包住 |
| 5 | **拿标题冒充正文** | important | 抓不到正文时用标题落库 → critic「用标题证明标题」，校验假通过。修法：**丢掉那一条**（模型只看得到已登记成功的条目，丢掉不会被引用） |
| 6 | **`_pair` 丢掉了 env 的 base_url** | important | 默认行有 key 时 `_pair` 返回 `(key, None)` → env 的 `FIRECRAWL_BASE_URL` 被静默丢弃 → 自建部署的 key 打到官方端点必然 401。修法：改回「base_url 只从部署层取，key 三层回落」 |
| 7 | **超时归错档** | important | `SearchProviderTimeoutError` 定义了却从不抛 → 超时（可重试）与「响应不是 JSON」（不可重试）给同样的处置。修法：超时抛专门的异常 |
| 8 | **参数错的优先级低于「未配置」** | nit | 空查询 + 没配 key 时报「未配置」——模型以为问题在 key 上，而真正能自己修的（换参数）被埋了。修法：参数错优先 |

另外两条**不成立**：`_fallback_key` 死代码（CR 报的时候是——我后来在修
#6 时删了它又加回来了，现在有真实调用点）；`.env.example` 被删（见下）。

顺带清掉一处旧账：`scripts/set_default_credentials.py` 里的
`SECRET_FIELDS` 常量**从来就没被用过**（加密靠 `_FIELD_MAP` 的
`is_secret` 标记决定）。它在本轮之前就是死的——但本轮我动了那个元组
（加 `firecrawl_api_key`），所以一并删掉。

### 两个「背景点」（不是 finding，但要处理）

- **开发库不跑迁移会 500**——不是「Firecrawl 那格读不到」，而是**整个
  凭据解析路径**都挂（ORM 的 `select` 列出全部列，少一列整条查询失败，
  而凭据解析在每次研究、每次资料上传时都要跑）。实测确认。
- **前端的「外部能力 N/M 已就绪」分母会变**——前端按
  `providers.length` 算。前端不能动，所以**后端把 Tavily 与 Firecrawl
  合成一项**（它们是同一项能力的两条路），分母保持 3。

### 关于 `.env.example`

CR 报它被本轮删除了——**核实后不成立**：该路径在本机的权限设置里是
**Read-deny**（`os.path.exists` 返回 False、`git checkout` 报
"File exists"、shell 写也报 "Operation not permitted"）。CR 看到的
「文件不存在」是**沙箱假象**，文件本身完好（git index 与 HEAD 一致，
74 行）。

不过它**确实缺**本轮新增的三个配置项。已补上并单独提交
（`e4ae006`）：

```
FIRECRAWL_API_KEY=      # 第二个联网搜索 provider
FIRECRAWL_BASE_URL=     # 自建部署才填，留空走官方
SEARCH_MODEL=claude-sonnet-5   # 模型自带搜索用的型号
```

**前端一个字没改**（用户明确要求）。

**验证**：
- ruff：`app/` `tests/` `scripts/` `alembic/` 全量 **103** 条，
  改动前是 **105** 条——**少了两条**（上面那两个）。
- mypy：`app/` 69 个文件全过。
- pytest：**995 通过**；110 个失败与改动前的基线**逐条一致**（都是既有的、
  缺真实 `ANTHROPIC_API_KEY` 的失败），新增的
  `tests/test_search_provider.py` **35 条**全过（含针对两轮 CR 那 16 条的
  回归测试）。

**端到端实测**（真实中转站 + 真实抓取 + 真实落库）：只配
`ANTHROPIC_API_KEY` 的情况下，「模型自带搜索 → 抓网页正文 → 落库 →
拿到角标号 [1]~[5]」整条链路走通，chunk 里是真实网页正文。

**回退链实测**：`('tavily', 'firecrawl', 'server')` 三级链上，前两个
都失败时确实走到 server 并成功——「模型自带搜索兜底」是真的在兜底，
不是纸面上的设计。

## 复审的发现（第二轮 `/code-review high`，2026-11-29）

复审报了 10 条。**逐条独立验证后 8 条成立、2 条不成立**，成立的都已修
并补了回归测试（`tests/test_search_provider.py` 35 条）。

### 成立且已修

| # | 发现 | 严重度 | 修法 |
|---|---|---|---|
| 1 | **Firecrawl 的错误是 HTTP 200 + `success: false`**，不看它就会把服务端失败当成「没搜到」——模型于是跟用户说「网上没有相关资料」 | important | `firecrawl_search` 里判 `success is False` → 抛 `SearchProviderError`（带 `code`/`error`）。官方错误文档：「``success`` | boolean | **Always ``false`` on errors.**」 |
| 2 | **服务端搜索的 401/429 报成「暂时不可用」**——模型会反复重试一把坏 key 直到轮次耗尽 | important | 按 `anthropic.AuthenticationError` / `PermissionDeniedError` / `RateLimitError` 抛对应的子类 |
| 3 | **宽 `except Exception` 吞掉我们自己的 bug**——TypeError 被报成「工具内部出错…请不要重复调用它」，真 bug 埋在 warning 日志里 | important | 只捕 `_PROVIDER_FAILURES`（本项目的 provider 异常 + 传输层异常），别的冒到 `execute_tool` 的兜底 |
| 4 | **provider 名与被报出的错误可能对不上**——「先失败的是 firecrawl、后失败的是 server」时报 server 的错却说「失败的是 firecrawl 这一路」 | important | 错误与 provider 名**成对记**（`last_error`/`last_provider`、`unretryable_error`/`unretryable_provider`） |
| 5 | **客户端 30 秒 < Firecrawl 服务端 60 秒**——客户端先断开，而它那边还在抓（抓取按页计费，白烧额度），我们还收不到它的错误 | important | 请求体里带 `timeout` / `scrapeOptions.timeout` = 25 秒（**≤ 客户端**），让服务端先放弃 |
| 6 | **「没有结果块」与「结果块是空的」被当成同一件事**——前者是线路不支持，后者是真的没搜到 | important | 拆开：有块但空 → 返回空元组（如实说「没搜到」）；没块 → 服务不可用 |
| 7 | **dashboard 说「未配置」但 agent 其实能搜**——只配了 Anthropic key 时走服务端搜索 | nit | `search_ok` 也算上「模型自带搜索」，与 `available_tools` 的判据一致 |
| 8 | **报错点名错的 key**——用户配了 Firecrawl 却被告知去配 TAVILY_API_KEY | nit | `_missing_search_key` 看两个都缺不缺，点名真正缺的那个 |

另外两条**不成立**：`_fetch_bodies` 的 `gather` 无超时（那条说的是
`server_search` 的 60 秒预算不覆盖抓正文阶段——**成立**，已修：抓正文
整体套 30 秒 `wait_for`）；`search_model` 的门控（该字段**总有默认值**，
门控它等于没门控，且它本来就是为了固定成实测可用的型号）。

### 复审明确核对过、判定没问题的

Firecrawl v2 的请求形状（`sources` / `scrapeOptions.formats` / `data.web`）
与官方 v2 API reference 一致；两个 Anthropic 工具版本号都是真实存在的；
Firecrawl 用 `_fallback_key` 而非 `_pair` 的推理成立（base_url 只有部署层
能配，没有跨层外泄路径）；alembic 迁移链与可空列不加 `batch_alter_table`
的说法正确；`CredentialLayer` 重构保留了「不可用 ≠ 未配置」的不变量。

**BE-1 ~ BE-7 这七条本轮没做**——它们是独立的后端接口工作，与搜索
provider 无关。要接着做的话按 BE 编号顺序即可，每条都有契约。

## 收尾记录（2026-11-29 续）

- **开发库迁移已跑**：`argus.db` → `d5e9f2a30b81 (head)`，见上文
  「✅ 开发库已跑迁移」。
- **Firecrawl v2 请求形状已对着官方 openapi 逐字段核对**（结论：代码
  不用改），见上文「v2 请求形状：对着官方 openapi 核过」。
  ⚠️ **真 API 仍未成功跑过一次**（本机无 key），首次部署若报 400 看那里。
- **✅ `stash@{0}` 已丢弃**（2026-11-30）：
  - 它的内容已核实是 HEAD 的**严格子集**（12 个文件里 9 个 blob 完全
    相同，3 个不同的差异全部是「复审的修复」，方向是 HEAD 更新）。
  - 丢弃时发生了插曲：`git stash pop` 把这份残留应用了进来，造成
    `gateway/dashboard.py`、`services/tools.py`、
    `scripts/set_default_credentials.py` 三个文件冲突。已核对冲突两侧
    （HEAD 侧含「模型自带搜索」的正确判据，是较新的一版）并全部恢复成
    HEAD，`argus.db` 与 `.env.example` 均未受影响。
  - **教训**：`git stash` 在本机会被 `apps/api/.env.example` 的权限
    拦住（Read-deny），`stash push` 失败但 `stash pop` 仍会执行——
    **两者不是原子的**。要暂存改动用 `cp` 到 `$TMPDIR` 再覆盖回去，
    别用 stash。


## 本轮：会话管理四条 + 启动回收（2026-11-30）

### 做了什么

| 条目 | 内容 | 状态 |
|---|---|---|
| BE-1 | 报告改名（`title` 列、`PATCH /reports/{id}`） | ✅ |
| BE-2 | 报告列表搜索（`q`，`total` 是匹配后总数） | ✅ |
| BE-3 | 追问关联（`parent_report_id` 链归组） | ✅ |
| BE-6 | 启动时回收卡住的摄取 | ✅ |
| BE-8 | 会话置顶（`pinned_at`，从浏览器本地迁到后端） | ✅ |

**迁移**：`a7d3b8e4f102`（`reports` 三列一次加齐）。开发库已升到该版本。
**新增测试**：`tests/test_report_session_api.py`（34 条）、
`tests/test_stuck_ingest_recovery.py`（16 条）。

### 三处契约修正（与上文原文不同，以这里为准）

1. **`title` 的存储语义**：去首尾空白后**为空一律存 NULL**（不是空串）。
   这样 `title` 只有「无标题 / 有标题」两种取值，前端不必单独判空串
   （`'' ?? question` 得到 `''`，界面会渲染出空白标题）。
2. **`title` 是必填字段**（漏传 → 422）：「没传字段」与「传空串」必须
   区分——后者是明确的破坏性动作（清除标题），不该由一次字段漏传触发。
3. **BE-3 不回填历史数据**：前端保留按文本推测的兜底，回填的收益不大
   而写错的风险实在。

### `/code-review high` 首审的 10 条（逐条独立验证后处理）

| # | 发现 | 判定 | 处置 |
|---|---|---|---|
| 1 | **组排序方向反了**（组间升序、组内倒序） | ✅ 成立 | 已修：组间改倒序 |
| 2 | **父报告复核在超时块外**——DB 卡住时落盘路径永久挂住，槽位泄漏 → 全部 503 | ✅ 成立 | 已修：移进 `asyncio.timeout` |
| 3 | **侧边栏没拉 `pinned=true`**——置顶 30 份之外的会话会从侧边栏消失，像置顶失败 | ✅ 成立 | 已修：并发起置顶查询 + 去重 |
| 4 | **「新建会话」不清 `parentReportIdRef`**——新会话的首轮会挂到旧报告下 | ✅ 成立 | 已修 |
| 5 | **422 的数组 `detail` 显示成 `[object Object]`** | ✅ 成立 | 已修根因：`detailText` 抽到 `client.ts`，`sources.ts` 复用 |
| 6 | `claimReports` 跨空间抢占 | ⚠️ **CR 的机制描述有误，但风险真实** | 已修：排除其它空间已认领的报告 |
| 7 | dev 环境也跑启动回收 | ❌ **不成立** | BE-6 的设计意图正是修 dev 下 `--reload` 卡住；CR 说「正在跑的摄取会被误杀」不成立（正在跑的会更新 `updated_at`） |
| 8 | **「加载更多」的 offset 用错搜索词**（防抖窗口内 `search` 与 `reports` 不同源） | ✅ 成立 | 已修：`loadedSearchRef` 记同源词 |
| 9 | 改名输入框固定 132px | ❌ 不成立 | 已有 `max-w-full`；且 nit 级 |
| 10 | `pins.ts` 的 `usePinnedThreads` 无调用方 | ✅ 成立 | 已删（保留 `readLocalPins` / `clearLocalPins`，迁移要用） |

**第 6 条的细节**：CR 举的场景自相矛盾——若报告 20 的 `parent_report_id`
指向 10，它就是 10 的追问轮，归到空间 A 是对的。但它指向的真实风险是：
两个空间问了同一个问题时，按问题文本匹配会**两边都命中**，后认领的那个
会把已被认领的报告抢过来。按这个机制修了。

### 顺带修的两处 BE-1 遗漏

- **资料库的「引用了这份资料的研究」列表**显示的还是原问题，不是用户改过
  的标题——同一份报告在侧边栏与资料库显示不同名字。已修（后端
  `SourceCitationResponse` 加 `title` 字段，前端改 `title ?? question`）。
  顺带修掉该处**过时的错误注释**（「后端不另存标题」——BE-1 之后已不成立）。
- **追问关联的传递链没有端到端守住**：原有测试守「落盘写入」与「越权 404」，
  没守「HTTP → 网关 → agent」这段——漏传的话追问会落成独立报告，而界面
  上看不出异常。已补一条。

### 验证

- 后端：`test_report_session_api.py` 34 passed、`test_stuck_ingest_recovery.py`
  16 passed、相关 6 个文件 105 passed、**全量套件的失败清单与改动前逐条一致**
  （9 条 Tavily/联网类，沙箱拦出网，与本轮无关）。
- mypy strict：69 files 全过。项目 ruff：只剩 2 条 `I001`（存量，两文件未改）。
- 全局门禁：改动文件全过；`agent.py` 的 5 条、`explore/` 的 12 条、
  `client.ts` 的 1 条均与 HEAD 基线**逐条一致**（仅行号偏移）。
- 前端：`tsc --noEmit` 0 错、`pnpm lint` 0 问题、`pnpm build` **通过**
  （15 条路由全部产出，无警告无报错）、门禁零新增。
- ⚠️ **未验证**：浏览器里的实际视觉效果（行内改名输入框的定位、Esc/Enter
  行为、置顶排序、搜索防抖手感）——需用户在浏览器里看。

### 复审（第二轮 `/code-review high`）的 12 条

| # | 发现 | 判定 | 处置 |
|---|---|---|---|
| 1 | Firecrawl 凭据回落不守「用户层不可用不回落」 | ❌ 不成立 | `_fallback_key` 第一行就是 `if not user_ok: return None`；且这是上一轮的代码，CR 自己写了「需要复核」 |
| 2 | 置顶超过 100 条拉不到（`MAX_PAGE_SIZE`） | ⚠️ 边界 | **不修**：置顶 101 个会话不现实，侧边栏也显示不下 |
| 3 | `created_at` 可能被当本地时间解析 | ❌ 不成立 | 实测 `UtcDateTime` 读回是 `tzinfo=UTC`，序列化带 `+00:00` |
| 4 | **`user` 作 effect 依赖**——改一次显示名就重发一轮请求 | ✅ 成立 | 已修：改用 `user?.id`（id 才稳定） |
| 5 | Core UPDATE 不触发 `onupdate` | ❌ 不成立 | 改 `status` 的路径（`_set_status` / `mark_failed`）全是 ORM 赋值；Core UPDATE 只改 `chunk_count` |
| 6 | lifespan 路径在测试里从未生效 | ❌ 不成立 | `test_lifespan_recovery_runs_outside_test_env` 构造真实 `TestClient(app)` 走完整 lifespan（用的是 `shared_db`，覆盖是合法 AsyncEngine） |
| 7 | 向量侧写锁与 ORM 事务互相阻塞 | ❌ 不成立 | 实测写侧 0.00s 完成；向量侧事务在 ORM DELETE 之前就结束，两者不重叠；失败路径有回滚 |
| 8 | **搜索的「匹配 N 条」用的是当前页命中数** | ✅ 成立 | 已修：用后端返回的 `total`（匹配后总数），不再与「共 N 次研究」自相矛盾 |
| 9 | `.env.example` 被删 | ❌ 不成立 | index blob 与 HEAD 一致（`5c53d1c`）——沙箱 Read-deny 假象，`TODO-backend.md` 里早有记录 |
| 10 | `fetchAllReports` 1000 上限导致追问链断 | ⚠️ nit | 不修 |
| 11 | 迁移匹配不上的键每次加载都重试 | ❌ 不成立 | `migratedRef` 使迁移只跑一次 |
| 12 | **Tavily 的错误类不在 `_PROVIDER_FAILURES`** | ✅ 成立 | 已修（见下） |

**第 12 条的说明**：那是**上一轮**（联网搜索 provider 改造）的代码，不在本轮改动范围。
但它是**真 bug**：Tavily SDK 的错误类全是裸 `Exception` 子类，不在捕获列表里时
会直接冒到 `execute_tool` 的兜底——**不会退到下一个 provider**。症状是用户配了
Tavily（key 过期）+ Firecrawl（key 有效），Tavily 的 401 让三级回退断在第一级，
Firecrawl 根本没被尝试。修法是把 Tavily 的六个错误类加进 `_PROVIDER_FAILURES`
（分类仍由 `errors_tavily.py` 按**类型**做，不看状态码）。

**变异测试确认这条测试真的守得住**：把 Tavily 错误类从 `_PROVIDER_FAILURES`
去掉后，`test_tavily_auth_error_falls_back_to_next_provider` 与
`test_tavily_rate_limit_error_falls_back_to_next_provider` 两条都变红
（异常直接冒出，没退到下一个 provider）。
