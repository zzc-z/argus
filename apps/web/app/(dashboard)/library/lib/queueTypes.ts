/**
 * 「添加资料」弹窗的队列行：后端 `SourceV` 的展示态映射。
 *
 * ## 为什么没有百分比
 *
 * 后端 `SourceStatus` 只有 6 个**阶段**（pending/parsing/chunking/embedding/
 * indexed/failed），**没有百分比**——`ingest.py` 的 `_set_status` 每次只写阶段名。
 * 所以队列画的是设计稿的「四步阶段条」：排队 → 解析正文 → 拆成段落 → 建立检索索引，
 * 走到哪一步亮到哪一步，不编数字。
 *
 * 失败时后端只给 `error_message`，不告诉我们**在哪一步**停下，所以失败行不画阶段条
 * （设计稿的「在这一步停下」标记没有数据来源）。
 */

import type { SourceStatusV, SourceV } from '@/lib/api/sources'

/** 一个处理阶段在阶段条上的状态。 */
export type StepState = 'done' | 'active' | 'todo'

/** 阶段条的四步，按顺序。 */
export const QUEUE_STEPS = ['排队', '解析正文', '拆成段落', '建立检索索引'] as const

/** 进行中的阶段 → 行尾说明（设计稿：正在解析正文 / 正在建立检索索引）。 */
const ACTIVE_LABEL: Record<SourceStatusV, string> = {
  pending: '正在排队',
  parsing: '正在解析正文',
  chunking: '正在拆成段落',
  embedding: '正在建立检索索引',
  indexed: '可引用了',
  failed: '没能处理',
}

/** 后端阶段 → 阶段条上「当前」是第几步（0 起）；终态没有。 */
const ACTIVE_STEP: Partial<Record<SourceStatusV, number>> = {
  pending: 0,
  parsing: 1,
  chunking: 2,
  embedding: 3,
}

export interface QueueRowItem {
  id: number
  /** 资料名（后端 `title`）。 */
  name: string
  /** 原始资料：文件图标据此决定画纸张还是地球。 */
  source: SourceV
  /** 是否网址导入（决定名称旁的「从网址导入」小字与「重新选择文件」按钮）。 */
  isUrl: boolean
  /** 行尾说明（进行中的阶段名 / 「可引用了」 / 「没能处理」）。 */
  stageLabel: string
  /** 四步各自的状态；终态（完成 / 失败）为空数组。 */
  steps: StepState[]
  done: boolean
  failed: boolean
  /** 失败原因。后端 `error_message`，成功时为 null。 */
  error: string | null
}

function stepStates(status: SourceStatusV): StepState[] {
  const active = ACTIVE_STEP[status]
  if (active === undefined) return []
  return QUEUE_STEPS.map((_, index): StepState => {
    if (index < active) return 'done'
    if (index === active) return 'active'
    return 'todo'
  })
}

export function toQueueRow(source: SourceV): QueueRowItem {
  const failed = source.status === 'failed'
  return {
    id: source.id,
    name: source.title,
    source,
    isUrl: source.url !== null,
    stageLabel: ACTIVE_LABEL[source.status],
    steps: stepStates(source.status),
    done: source.status === 'indexed',
    failed,
    error: failed ? (source.error_message ?? '摄取失败') : null,
  }
}
