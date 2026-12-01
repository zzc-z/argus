'use client'

import { ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { useTranslations } from 'use-intl'

/**
 * 空间里的提问框。发送后问题带到研究页的输入框，由用户在那里确认发出。
 *
 * 「只用空间里的资料」要等后端支持限定检索范围（`docs/TODO-backend.md` BE-9），先如实标出。
 */
export interface SpaceComposerProps {
  /** 空间里还存在的资料数；null = 还没取到。 */
  sourceCount: number | null
  onAsk: (question: string) => void
}

const CHIP = 'inline-flex h-6 items-center gap-1.5 rounded-pill bg-muted px-2.5 text-[12px] whitespace-nowrap'

export function SpaceComposer({ sourceCount, onAsk }: SpaceComposerProps) {
  const t = useTranslations('spaces.composer')
  const [value, setValue] = useState('')
  const question = value.trim()
  const send = () => {
    if (question) onAsk(question)
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
      className="mt-[18px] mb-[22px] rounded-composer bg-glass pt-3.5 pr-3.5 pb-2.5 pl-[18px] shadow-glass backdrop-blur-[30px]"
    >
      <textarea
        rows={2}
        aria-label={t('placeholder')}
        placeholder={t('placeholder')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          // 回车发送、Shift+回车换行；输入法选字时的回车不算。
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          send()
        }}
        className="w-full resize-none border-0 bg-transparent text-[15px] leading-6 text-title outline-none placeholder:text-body-tertiary"
      />
      <div className="flex items-center gap-1.5">
        <span className={`${CHIP} text-disabled`}>
          {sourceCount === null ? t('spaceOnly') : t('spaceOnlyCount', { count: sourceCount })}
          <small className="text-[11px] text-body-tertiary">{t('comingSoon')}</small>
        </span>
        <span className={`${CHIP} text-body-secondary`}>{t('web')}</span>
        <button
          type="submit"
          aria-label={t('send')}
          disabled={!question}
          className="ml-auto grid h-8 w-8 place-items-center rounded-full bg-btn-primary text-btn-primary-text shadow-btn-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence disabled:opacity-50"
        >
          <ArrowUp size={15} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
    </form>
  )
}
