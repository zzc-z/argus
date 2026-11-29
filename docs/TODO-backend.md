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

## 一、研究记录（会话）

### BE-1. 报告改名

- **要什么**：`reports` 加一列 `title`（`String(200)`，可空，空 = 用 `question` 显示）；
  新增 `PATCH /api/v1/reports/{id}`，请求体 `{ "title": string }`（去首尾空白，
  1–200 字；传空串 = 清掉自定义标题、恢复显示原问题），返回 `ReportSummaryV`。
  `ReportSummaryV` / `ReportDetailV` 加 `title: str | None`。
- **为什么**：侧边栏与研究记录页要能给会话改名。问题原文往往很长，或是
  「原问题 + 追问：…」的拼接，用户需要一个自己认得出的名字。
- **前端在等**：`components/argus/SessionMenu` 里的「重命名」（侧边栏与研究记录页共用，现在禁用并标「即将支持」）。
  补齐后：`lib/api/reports.ts` 加 `renameReport`，菜单里换成行内编辑，改完 `notifyReportsChanged()`；
  会话标题优先显示 `title`（`lib/research/threads.ts` 的归组也要按 `title ?? question`）。
- **注意**：要写 Alembic 迁移（加列，不回填）；归属校验与 `DELETE` 相同（不是自己的 → 404）。

### BE-2. 研究记录搜索

- **要什么**：`GET /api/v1/reports` 加查询参数 `q`（可选，1–100 字），按
  `title`（BE-1 之后）与 `question` 做包含匹配（`ILIKE '%q%'`，转义 `%` `_`）；
  `total` 是**匹配后**的总数。
- **为什么**：研究记录页的搜索框；会话多了以后用户靠关键词找。
- **前端在等**：研究记录页（`app/(dashboard)/reports/page.tsx`）的搜索框。后端补齐前前端只在
  **已加载的记录**里筛，界面上写明「搜索只在已加载的 N 条里查找，全量搜索即将支持」。

### BE-3. 追问与原问题的关联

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

- **要什么**：`lifespan` 启动时把 `status` 处于 `pending` / `parsing` / `chunking` /
  `embedding` 且超过 N 分钟没更新的资料标成 `failed`，`error_message` 写「处理被中断，
  请重新上传」，`chunk_count` 归零（同 `mark_failed` 的口径）。
- **为什么**：摄取用 `asyncio.create_task` 跑在 API 进程里，进程重启（含开发时的
  `--reload`）会让资料永远停在中间态；前端资料库页因此会一直轮询。
- **前端在等**：资料库列表轮询已加 10 分钟上限兜底（`library/page.tsx` 的
  `LIST_POLL_MAX_MS`），后端回收补齐后中间态不会再永久存在。
- **注意**：补偿要覆盖四处状态（正文行 / FTS / 向量 / `chunk_count`），见根 `CLAUDE.md` §2。

### BE-7. 扫描件 PDF 的报错文案

- **要什么**：`parser.py:86` 的 `ParseError("PDF 里没有可提取的文字，可能是扫描件（需 OCR）")`
  改成画板文案「这是扫描件，暂不支持。请上传文本型 PDF，或先用文字识别工具把它转成
  文字，再重新上传。」；同步改 `tests/test_parser.py:151` 的 `match="OCR"` 断言。
- **为什么**：设计规范要求文案不出现内部术语（OCR），画板 `LibAdd.dc.html` 写的是上面那句。
- **注意**：改的是对外文案与测试断言，改前需用户确认（全局规则：不为变绿改断言）。
  若要像画板那样「粗体标题 + 说明」两层显示，可让后端返回 `error_title` + `error_message`
  两个字段，前端 `QueueMonitor` 的失败框分两行渲染。
