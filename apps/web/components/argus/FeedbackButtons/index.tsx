'use client'

import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { useState } from 'react'
import { useTranslations } from 'use-intl'

/**
 * 点赞 / 点踩。
 *
 * **后端未就绪（BE-5，见 `docs/TODO-backend.md`）**：选中态只存在页面内存里，刷新即丢，
 * 所以每处都如实标「暂不保存」——不做成「看起来存了」。接口就绪后，把 `onChange`
 * 接到 `PUT/DELETE /api/v1/feedback`、初始值接 `my_vote` 即可，组件不用改。
 *
 * 再点一次已选中的按钮 = 取消。点赞点踩互斥。
 */

export type FeedbackVote = 'up' | 'down'

export interface FeedbackButtonsProps {
  /** 当前选中；null = 都没选。受控。 */
  value: FeedbackVote | null
  onChange: (next: FeedbackVote | null) => void
  /** 评价的对象，进可访问名：「这条来源」「这份报告」。 */
  subject: string
  /** 按钮尺寸：卡片里用 compact，报告末尾用 regular。 */
  size?: 'compact' | 'regular'
}

const BOX = {
  compact: { button: 'h-6 w-6', icon: 14 },
  regular: { button: 'h-7 w-7', icon: 16 },
} as const

/** 选中与未选中的外观。点赞用证据绿，点踩用琥珀（项目里没有红色告警 token）。 */
const TONE = {
  idle: 'text-body-tertiary hover:bg-muted hover:text-title',
  up: 'bg-evidence-tint text-evidence-text',
  down: 'bg-caution-bg text-caution',
} as const

const BUTTONS = [
  { vote: 'up', label: 'upLabel', title: 'upTitle', Icon: ThumbsUp },
  { vote: 'down', label: 'downLabel', title: 'downTitle', Icon: ThumbsDown },
] as const

export function FeedbackButtons({ value, onChange, subject, size = 'compact' }: FeedbackButtonsProps) {
  const t = useTranslations('argus.feedback')
  const box = BOX[size]
  const toggle = (vote: FeedbackVote) => onChange(value === vote ? null : vote)

  return (
    <fieldset className="m-0 inline-flex min-w-0 shrink-0 items-center gap-0.5 border-0 p-0">
      <legend className="sr-only">{t('legend', { subject })}</legend>
      {BUTTONS.map(({ vote, label, title, Icon }) => {
        const pressed = value === vote
        return (
          // oxlint-disable-next-line github/a11y-no-title-attribute -- 来源卡里没有可见的「暂不保存」说明，悬停提示是唯一的视觉告知；aria-label 已给读屏用户同样信息
          <button
            key={vote}
            type="button"
            aria-pressed={pressed}
            aria-label={t(label, { subject })}
            title={t(title)}
            onClick={() => toggle(vote)}
            className={`flex ${box.button} items-center justify-center rounded-[6px] border-0 bg-transparent p-0 transition-colors focus-visible:outline-2 focus-visible:outline-evidence ${
              pressed ? TONE[vote] : TONE.idle
            }`}
          >
            <Icon size={box.icon} strokeWidth={2} aria-hidden="true" className={pressed ? 'fill-current' : ''} />
          </button>
        )
      })}
    </fieldset>
  )
}

/**
 * 报告末尾的整份报告评价：一句问话 + 点赞点踩 + 如实的「暂不保存」。
 * 选中态由它自己持有（它一直挂在页面上，不像来源卡会随悬停卸载）。
 */
export function ReportFeedback() {
  const t = useTranslations('argus.feedback')
  const [vote, setVote] = useState<FeedbackVote | null>(null)

  return (
    <div className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="text-[13px] text-body-secondary">{t('question')}</span>
      <FeedbackButtons value={vote} onChange={setVote} subject={t('reportSubject')} size="regular" />
      <span className="text-[12.5px] text-body-tertiary">{t('notSaved')}</span>
    </div>
  )
}
