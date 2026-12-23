/**
 * SSE 事件的前端类型镜像。
 *
 * 唯一事实源是后端 `apps/api/app/services/stream.py` 的 dataclass——改那边
 * 必须同步改这里。字段全 snake_case：`encode_frame` 直接 `asdict()` 输出，
 * 没做 camelCase 转换。
 *
 * 为什么要单独一份：消费端散落在各页面时，后端加一个字段要挨个找；
 * 之前 `explore/page.tsx` 就手写了三份 DTO 且漏了 `preview`。
 */

/** 智能体节点生命周期。后端只发 active / completed，pending 是前端初始态。 */
export type NodeLifecycle = 'pending' | 'active' | 'completed' | 'failed'

/**
 * `type: "run"` —— 流的**第一帧**，带这次研究的 run id。
 *
 * 前端把它存下来：刷新页面或切到别的页面再回来时，拿它调
 * `GET /api/v1/research/runs/{run_id}/stream` 接回那一轮——**不重新提问**，
 * 已烧的 token 不白烧（服务端把会话持有住了）。
 *
 * 必须是第一帧：它要先于正文到达，否则用户在正文出来之前刷新，
 * 前端手里没有 run id，接不回来。
 */
export interface RunEventV {
  run_id: string
  /**
   * 本轮的问题原文。
   *
   * 重连时前端是空的——它不知道这一轮问的是什么。服务端知道（run 里有），
   * 所以由第一帧带过来，省得前端再存一份到 localStorage（也避免两份
   * 数据不一致：前端存的那份可能是上一轮的）。
   */
  question: string
}

/** `type: "node"` —— 节点生命周期变化。任一时刻只允许一个 active。 */
export interface NodeEventV {
  node_id: string
  lifecycle: string
  detail: string
  elapsed_ms: number | null
  /**
   * 这个节点的产出摘要（完成时才有）。
   *
   * 与 `detail` 互补：`detail` 是**进行时**的描述（「正在校验引用」），
   * 节点完成后后端发 completed 且 detail 为空串，此时前端回落到静态
   * `role`；`note` 则是**做完了什么**（「核对 12 条引用，10 条有据支撑」）。
   *
   * 没有它，DAG 上只有角色的静态说明——用户看不到执行的实际产出。
   */
  note?: string
}

/** `type: "delta"` —— 正文增量。前端 `streamedText += text`。 */
export interface DeltaEventV {
  node_id: string
  text: string
  /**
   * `true` 表示「把已收到的正文清掉，从这里重新开始」。
   *
   * 只在**流被掐断后整轮重发**时出现——重发会从头再生成一遍，
   * 而上游有随机性（实测同一 prompt 连发 4 次，字数 1653/1155/1737/2164
   * 各不相同），没法靠裁剪前缀去重，只能清零重来。
   *
   * 少了这个处理，用户会看到同一段正文出现两遍。
   */
  reset?: boolean
  /**
   * reset 时**保留**的已落盘正文长度（字符数）。
   *
   * 前端的 `streamedText` 是全篇累积，而后端落盘的是每轮追加——
   * 无脑清空全文会让屏幕内容比落盘报告少一截（用户看过的正文消失，
   * 但历史里还在）。前端按这个长度裁剪：保留已落盘部分，只清本轮。
   *
   * 缺省 0 表示「全清」——等价于旧行为，兼容旧后端。
   */
  reset_keep_chars?: number
}

/**
 * `type: "tool_call"` —— 一次工具调用的 start / end 两段。
 *
 * ⚠️ end 帧的 `tool_input` 是空对象，参数只在 start 帧里。要展示入参必须
 * 按 call_id 拿 start 帧那份，不能只读 end。
 */
export interface ToolCallEventV {
  call_id: string
  phase: string
  name: string
  tool_input: Record<string, unknown>
  ok: boolean
  elapsed_ms: number
  /** 结果概要，仅 end 帧有值。 */
  preview: string
  /**
   * 这一档的错误码，仅 end 帧有值（空串 = 没有）。
   *
   * 与 `ok` 互补：`ok=false` 是「工具坏了」；`error_code` 非空而 `ok=true`
   * 是「工具正常跑完，但结果落在特殊情况里」——比如 `retrieval_no_match`
   * （私有资料与问题不相关，资料被跳过了）。用户需要看见它。
   */
  error_code?: string
}

/**
 * 单条引用。形状对应后端 `app/services/citation.py` 的 `Reference`。
 *
 * `n` 从 1 起（0 被刻意排除，避免与「未标注」混淆），与正文里的 `[n]` 一一对应。
 */
export interface ReferenceV {
  n: number
  chunk_id: number
  source_id: number
  /** 0-based，展示时是「第 n+1 段」。 */
  chunk_index: number
  /** PDF 页码；null = 非 PDF（网页 / 纯文本）。 */
  page: number | null
  title: string
  /** 原文前缀，后端截到 120 字，给角标 tooltip 用。 */
  excerpt: string
  /** 召回来源：'向量+BM25' | '向量' | 'BM25' | '网页搜索'。 */
  recall: string
  /**
   * 来源的 URL。**只有联网搜索来的公开来源有**；用户上传的资料没有
   * （那是文件，不是链接）。
   *
   * 空串 = 没有 URL（不是「查不到」——后端查不到时也返回空串）。
   */
  url?: string
  /**
   * 资料版本标记，如「第 2 版」。空串 = 无版本信息。
   *
   * 同名资料的引用角标在页面上长得一模一样——两份都叫「张建鹏简历.pdf」
   * 时，用户点角标才发现跳到了不同的原文。带这个标记才能分辨。
   *
   * **由后端算好**：拼法要跟「什么算一组」保持一致。
   */
  version_label?: string
  /**
   * 用户资料的上传时间（ISO 8601 UTC）。公开来源没有。
   *
   * **后端待补（BE-4，`docs/TODO-backend.md`）**：现在后端不下发，前端有就显示。
   */
  uploaded_at?: string
  /**
   * 公开网页的发布日期。网页没有发布日期就不给——不用检索时间冒充。
   *
   * **后端待补（BE-4）**：同上，有才显示。
   */
  published_at?: string
  /**
   * 来源出处：`web` 联网搜索，`upload` 上传的文件，`url_import` 网址导入的资料。
   *
   * **后端未下发，见 `docs/TODO-backend.md`**：没有它时前端只能靠 `url` 是否为空判断，
   * 「网址导入」的资料会被当成网页。有值就以它为准（`citationTargetOf`）。
   */
  origin?: 'web' | 'upload' | 'url_import'
}

/**
 * `type: "reference"` —— 引用表下发。
 *
 * ⚠️ 是**累积全量**，不是增量：后端 `ReferenceTable.all` 按编号升序返回
 * 已编号的全部引用。所以要整体替换 setState，不能 append。
 *
 * 单独一个事件而不是塞进 done，是因为引用要在正文之前就到，否则用户读到
 * `[3]` 时还没法点击。
 */
export interface ReferenceEventV {
  references: ReferenceV[]
}

/** `type: "done"` —— 正常收尾。 */
export interface DoneEventV {
  session_id: string
  elapsed_ms: number
  turns: number
  input_tokens: number
  output_tokens: number
  /**
   * **正文**被截断——用户看到的报告少了一截。
   *
   * 两种触发：max_tokens（响应被切断）、研究被取消（只落了已生成的部分）。
   */
  truncated: boolean
  /**
   * 轮数用尽，被强制收尾。
   *
   * 与 `truncated` 分开：那种情况下模型写出的答案是**完整的**，只是没有
   * 继续检索。混同会让用户在一份完整的报告上看到「已截断」。
   */
  turn_limit_reached?: boolean
  /**
   * 刚落盘的报告 id。没有 db 或落盘失败时为 null。
   *
   * explore 页读它渲染「查看完整报告」链接，跳 `/report/${report_id}`
   * （注意是单数 `report`，`/reports` 是列表页、没有 `[id]`），因为报告
   * 只在落盘后才在 `/api/v1/reports` 里存在，session_id 不是列表的查询键。
   *
   * ⚠️ 目标页 `app/(dashboard)/report/[id]/page.tsx` 当前**仍是 mock 数据**。
   * 链接会跳过去，但显示的是编造的基准与 TCO 数字。改那一页之前，
   * 这个链接是有害的。
   */
  report_id: number | null
}

/**
 * `type: "thinking"` —— 模型的思考摘要增量。
 *
 * 形状对应后端 `app/services/stream.py` 的 `ThinkingEvent` dataclass。
 *
 * ⚠️ **是摘要，不是原始思维链**——上游请求里要了 `display="summarized"`。
 * 拿到的是模型自己写的概述，可以展示给用户。
 *
 * 按 `turn` 分组累积：`thinking[turn] += text`。一次研究有多轮模型请求，
 * 每轮各有一段思考——要能显示「第 2 轮在想什么」，而不是把几轮拼成一段。
 *
 * `reset` 只在流被掐断后整轮重发时出现：该轮已收到的思考作废，
 * 前端清掉 `thinking[turn]` 再重收（与 `DeltaEvent.reset` 同理）。
 *
 * 单独一个事件类型而不是复用 delta：思考不是正文，不进 `report_body`，
 * 也不参与 `reset_keep_chars` 的已落盘长度计算——混进 delta 通道，
 * 前端的正文与落盘报告就对不上了。
 */
export interface ThinkingEventV {
  /** 第几轮模型请求（从 0 起）。 */
  turn: number
  /** 本次增量。 */
  text: string
  /** 该轮已收到的思考作废，从这里重新开始。 */
  reset?: boolean
}

/** 一条未被原文支撑的引用。 */
export interface UnsupportedV {
  /** 角标编号，对应正文里的 `[n]`。 */
  footnote: number
  /**
   * 同一角标内的**变体序号**（从 0 起）。
   *
   * 角标 n 被多个句子引用时，每个句子是独立的一条待判项——后端逐条
   * 判定，因此**一个角标可能产出多条 Unsupported**。这是 React key 的一部分。
   */
  variant: number
  /** 带角标的原句。 */
  sentence: string
  /** 模型给的中文理由，一句话。 */
  reason: string
  /**
   * 哪条通道判的：`llm` = 模型判定；`numeric` = 确定性数字通道（数字对不上）。
   * 旧数据没有这个字段，按 `llm` 处理。
   */
  channel?: 'llm' | 'numeric'
}

/**
 * `type: "faithfulness"` —— Critic 对引用忠实度的校验结论。
 *
 * 刻意**不阻断**：模型已跑完多轮检索，剔除内容等于让它白跑；把结论
 * 标注出来让用户自己判断，成本为零。
 *
 * `skipped` 为真时只带 `reason`——没有原文可比（无检索上下文）、模型
 * 客户端未配置、或 LLM 调用失败时都走这条路。
 */
export interface FaithfulnessEventV {
  checked: number
  supported: number
  unsupported: UnsupportedV[]
  /** 正文引用了但引用表里没有的编号——标注层面的错，不是忠实度问题。 */
  missing: number[]
  skipped: boolean
  reason: string
  /**
   * 剪过多余角标后的**整篇正文**（后端 `prune.prune_redundant_markers`）。
   * 有值时前端整篇替换已流式收到的正文——否则当次页面与重开后（读落盘正文）不一样。
   */
  revised_content?: string | null
}

/** `type: "error"` —— 开流之后的错误。SSE 的 HTTP 头早已发出，只能靠事件。 */
export interface ErrorEventV {
  code: string
  message: string
  retryable: boolean
  /** 一句话标题（「账户余额或额度用完」）。没有时只显示 message。 */
  title?: string
  /** 模型服务返回的 HTTP 状态码与它自己的错误码，用户拿去问服务商。 */
  upstream_status?: number | null
  upstream_code?: string
}

/**
 * 按事件类别取 `v` 字段。
 *
 * `SseEvent.v` 是 `Record<string, unknown>`（信封形状与具体类型无关），
 * 这里做一次窄化，避免每个调用点各写一遍 double-cast。
 *
 * ⚠️ **这是编译期断言，不是运行时校验**——`event.v as T` 不检查任何字段。
 * 后端改字段名不会在前端报错，只会得到 undefined。所以它替代的是
 * `as unknown as T` 这种双重断言（那种写法连类型都不关联），**不是**
 * 运行时契约校验。真要防后端漂移得写 schema 校验，那是另一件事。
 */
export function parseEvent<T>(event: { type: string; v: Record<string, unknown> }): T {
  return event.v as T
}