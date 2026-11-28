'use client'

import { Check, TriangleAlert } from 'lucide-react'

import type { SourceStatusV } from '@/lib/api/sources'
import { STAGE_LABEL, stageIndex, type RowStatus } from '../../lib/libraryTypes'

/**
 * 资料的状态标记。
 *
 * 三种形态（design-spec.md §资料库）：
 * - **可引用** → 绿点 + 绿字
 * - **处理中** → 四段小进度条 + 阶段文案（排队 / 解析正文 / 拆成段落 /
 *   建立检索索引）
 * - **需要处理** → 琥珀底药丸 + 告警图标
 *
 * 处理中**不给百分比**：后端只有阶段名，画百分比就是编的（见
 * `lib/queueTypes.ts` 的同一段说明）。四段进度条表示「走到第几步」。
 *
 * 状态不能只靠颜色——每个形态都带文字或图标（a11y 底线）。
 */
export interface LibraryStatusProps {
  /** 展示态。 */
  status: RowStatus
  /** 处理中时的后端阶段。 */
  stage?: SourceStatusV
}

export function LibraryStatus({ status, stage }: LibraryStatusProps) {
  if (status === 'ready') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-evidence-text">
        <span
          aria-hidden="true"
          className="flex h-4 w-4 items-center justify-center rounded-full bg-evidence"
        >
          <Check size={11} strokeWidth={3.6} className="text-white" />
        </span>
        可引用
      </span>
    )
  }

  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-pill bg-caution-bg px-2.5 py-0.5 text-[12.5px] font-medium text-caution">
        <TriangleAlert size={12} strokeWidth={2.4} />
        需要处理
      </span>
    )
  }

  const current = stage ? stageIndex(stage) : 0
  const stageText = stage ? STAGE_LABEL[stage] : '处理中'

  return (
    <span className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="flex items-center gap-[3px]">
        {[0, 1, 2, 3].map((index) => (
          <span
            key={index}
            className={`h-1 w-[18px] rounded-full ${index < current ? 'bg-evidence' : 'bg-evidence-process'}`}
          />
        ))}
      </span>
      <span className="text-[12px] text-body-secondary">{stageText}</span>
    </span>
  )
}
