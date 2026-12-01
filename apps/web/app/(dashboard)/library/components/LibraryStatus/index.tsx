import { useTranslations } from 'use-intl'

import type { SourceStatusV } from '@/lib/api/sources'
import { CheckIcon, WarnIcon } from '../LibraryIcons'
import { stageIndex, type RowStatus } from '../../lib/libraryTypes'

/**
 * 资料的状态标记（设计稿 LibList 的状态列）。
 *
 * - **可引用** → 绿色实心圆勾 + 绿字
 * - **处理中** → 四段小进度条 + 阶段文案
 * - **没能处理** → 琥珀底药丸 + 告警图标
 *
 * 处理中**不给百分比**：后端只有阶段名，画百分比就是编的。四段表示「走到第几步」：
 * 已完成的段实心绿，当前段浅绿（`--green-process`），之后的段中性灰。
 * 状态不能只靠颜色——每个形态都带文字或图标。
 */
export interface LibraryStatusProps {
  status: RowStatus
  /** 处理中时的后端阶段。 */
  stage?: SourceStatusV
}

/** 四段进度条每一段的类名，按「已完成 / 当前 / 未到」查表。 */
const SEGMENT_CLASS = {
  done: 'bg-evidence',
  current: 'bg-evidence-process',
  todo: 'bg-strong/55',
} as const

const SEGMENTS = [0, 1, 2, 3] as const

function segmentState(index: number, current: number): keyof typeof SEGMENT_CLASS {
  if (index < current) return 'done'
  if (index === current) return 'current'
  return 'todo'
}

export function LibraryStatus({ status, stage }: LibraryStatusProps) {
  const t = useTranslations('library.status')

  if (status === 'ready') {
    return (
      <span className="flex items-center gap-1.5 text-[13px] font-medium text-evidence-text">
        <span
          aria-hidden="true"
          className="flex h-4 w-4 items-center justify-center rounded-full bg-evidence"
        >
          <CheckIcon size={9} strokeWidth={3.6} className="text-white" />
        </span>
        {t('ready')}
      </span>
    )
  }

  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-[5px] justify-self-start rounded-pill bg-caution-bg py-0.5 pr-[9px] pl-[7px] text-[12.5px] font-medium text-caution">
        <WarnIcon size={12} strokeWidth={2.4} />
        {t('failed')}
      </span>
    )
  }

  const current = stage ? Math.max(stageIndex(stage), 0) : 0
  const stageText = stage ? t(`stage.${stage}`) : t('processing')

  return (
    <span className="flex flex-col gap-[5px]">
      <span className="flex gap-[3px]">
        <span className="sr-only">{t('step', { current: current + 1 })}</span>
        {SEGMENTS.map((index) => (
          <span
            key={index}
            aria-hidden="true"
            className={`h-1 w-[18px] rounded-[2px] ${SEGMENT_CLASS[segmentState(index, current)]}`}
          />
        ))}
      </span>
      <span className="text-[12px] text-body-secondary">{stageText}</span>
    </span>
  )
}
