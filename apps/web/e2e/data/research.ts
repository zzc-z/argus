import type {
  DeltaEventV,
  DoneEventV,
  ErrorEventV,
  FaithfulnessEventV,
  NodeEventV,
  ReferenceEventV,
  ReferenceV,
  RunEventV,
  ToolCallEventV,
} from '@/lib/api/sse'

import { frame, type SseFrame } from '../fixtures/sse'

/**
 * 固定的研究帧序列。
 *
 * **类型从 `lib/api/sse.ts` 导入**——后端改了契约、前端类型跟着改了，
 * 但这份 fixture 没改时，`tsc` 会直接报错，fixture 不会悄悄跟契约脱节。
 *
 * 帧的形状照后端 `apps/api/app/services/stream.py` 的 dataclass
 * （`encode_frame` 直接 `asdict()`，字段全 snake_case）。
 */

/** 这次研究的问题。用例里用它断言请求体。 */
export const QUESTION = '中小团队做 RAG，用 pgvector 还是专用向量数据库？'

/** run id。写进 URL 的 `?run=`。 */
export const RUN_ID = 'run-e2e-0001'

/** 引用表里的两条引用。 */
export const REFERENCES: ReferenceV[] = [
  {
    n: 1,
    chunk_id: 101,
    source_id: 11,
    chunk_index: 0,
    page: 4,
    title: '向量数据库选型纪要.pdf',
    excerpt: 'pgvector 在千万级向量下仍能保持稳定的召回延迟，运维成本几乎为零。',
    recall: '向量+BM25',
    url: '',
    version_label: '',
    origin: 'upload',
  },
  {
    n: 2,
    chunk_id: 202,
    source_id: 12,
    chunk_index: 2,
    page: null,
    title: 'Qdrant 官方文档',
    excerpt: 'Qdrant 支持 HNSW 与磁盘向量索引，适合亿级规模并提供量化压缩。',
    recall: '网页搜索',
    url: 'https://qdrant.tech/documentation/',
    version_label: '',
    origin: 'web',
  },
]

/**
 * 正文在**页面上**的样子（不含角标）。
 *
 * ⚠️ 角标 `[n]` 在页面上是一个按钮（`<button>引用 {n}</button>`），它的
 * 文本是 `1` 而不是 `[1]`。所以断言正文时要用这里的**无角标**版本。
 */
export const BODY_TEXT = [
  'pgvector 是中小团队最省事的选择，在千万级向量下延迟稳定',
  '但数据量上亿以后，Qdrant 的磁盘索引与量化压缩优势明显',
  '结论：先用 pgvector，量级上来再迁移。',
] as const

/** 发给前端的 delta 文本（含角标）。 */
export const DELTA_TEXTS = [`${BODY_TEXT[0]} [1]。`, `${BODY_TEXT[1]} [2]。`, BODY_TEXT[2]] as const

/** 忠实度校验里那条「没找到原文支撑」的句子。必须是正文里的逐字片段。 */
export const UNSUPPORTED_SENTENCE = '量级上来再迁移。'

/**
 * `delta.reset` 场景里重发的正文。
 *
 * 刻意**不含角标**：这个场景的帧序列里没有 reference 帧，角标会退化成裸
 * 字符 `[1]`，与正常渲染的按钮文本不同——混在一起数次数会算错。
 */
export const RESET_TEXT = '重发后的这一段正文。'

/** 一轮 node 事件。 */
function nodeFrame(nodeId: string, lifecycle: string, detail: string): SseFrame<NodeEventV> {
  const node: NodeEventV = { node_id: nodeId, lifecycle, detail, elapsed_ms: 1200 }
  return frame('node', node)
}

/** 一轮完整的成功研究：run → node → reference → delta → done → faithfulness。 */
export function successEvents(): SseFrame<object>[] {
  const run: RunEventV = { run_id: RUN_ID, question: QUESTION }
  const reference: ReferenceEventV = { references: REFERENCES }
  const toolStart: ToolCallEventV = {
    call_id: 'call-1',
    phase: 'start',
    name: 'local_search',
    tool_input: { query: '向量数据库' },
    ok: true,
    elapsed_ms: 0,
    preview: '',
  }
  const toolEnd: ToolCallEventV = {
    ...toolStart,
    phase: 'end',
    tool_input: {},
    elapsed_ms: 850,
    preview: '命中 2 条切片',
  }
  const done: DoneEventV = {
    session_id: 'sess-e2e-0001',
    elapsed_ms: 8600,
    turns: 3,
    input_tokens: 1200,
    output_tokens: 340,
    truncated: false,
    report_id: 77,
  }
  const faithfulness: FaithfulnessEventV = {
    checked: 2,
    supported: 1,
    unsupported: [
      {
        footnote: 2,
        variant: 0,
        sentence: UNSUPPORTED_SENTENCE,
        reason: '原文中没有关于迁移时机的直接表述。',
      },
    ],
    missing: [],
    skipped: false,
    reason: '',
  }

  return [
    frame('run', run),
    nodeFrame('supervisor', 'active', '正在拆解问题'),
    nodeFrame('supervisor', 'completed', ''),
    frame('tool_call', toolStart),
    frame('tool_call', toolEnd),
    frame('reference', reference),
    ...DELTA_TEXTS.map((text): SseFrame<DeltaEventV> => {
      const delta: DeltaEventV = { node_id: 'writer', text }
      return frame('delta', delta)
    }),
    frame('done', done),
    frame('faithfulness', faithfulness),
  ]
}

/**
 * 轮数用尽被强制收尾的一轮。
 *
 * **正文是完整的**——模型写完了，只是没继续检索。所以 ``truncated``
 * 是 False，只有 ``turn_limit_reached`` 是 True。
 */
export function turnLimitEvents(): SseFrame<object>[] {
  return successEvents().map((f) =>
    f.type === 'done'
      ? frame('done', { ...(f.v as DoneEventV), truncated: false, turn_limit_reached: true })
      : f,
  )
}

/** 以 error 帧结尾的一轮（流内错误）。 */
export function errorEvents(): SseFrame<object>[] {
  const run: RunEventV = { run_id: RUN_ID, question: QUESTION }
  const error: ErrorEventV = {
    code: 'llm_quota_exhausted',
    title: '账户余额或额度用完',
    message: '模型服务的账户欠费、额度用完，或套餐已到期。请到服务商后台充值或续订后再试',
    retryable: false,
    upstream_status: 429,
    upstream_code: '1113',
  }
  return [
    frame('run', run),
    nodeFrame('supervisor', 'active', '正在拆解问题'),
    frame('error', error),
  ]
}

/** 带 `delta.reset` 的一轮：模拟流被掐断后整轮重发。 */
export function resetEvents(): SseFrame<object>[] {
  const run: RunEventV = { run_id: RUN_ID, question: QUESTION }
  const first: DeltaEventV = { node_id: 'writer', text: RESET_TEXT }
  const reset: DeltaEventV = { node_id: 'writer', text: '', reset: true, reset_keep_chars: 0 }
  const second: DeltaEventV = { node_id: 'writer', text: RESET_TEXT }
  return [frame('run', run), frame('delta', first), frame('delta', reset), frame('delta', second)]
}
