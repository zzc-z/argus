'use client'

import { useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'use-intl'

import { LinkIcon } from '../LibraryIcons'
import { BTN_SECONDARY, FOCUS_RING } from '../../lib/styles'

export interface UrlRssTabsProps {
  /** 提交回调收到**已推导好的 title**，页面上不再让用户填第二次。 */
  onSubmit: (input: { url: string; title: string }) => void
  /** 抓取失败时把原因显示在表单下方。 */
  error?: string | null
  submitting?: boolean
}

/**
 * 从 URL 末段推导一个可读标题。
 *
 * 后端 `SourceCreate.title` 是必填（min_length=1），而这一栏原本只有一个
 * URL 输入框——不给标题就要么让后端报错，要么在前端编一个。所以：从
 * 路径末段取文件名，去掉扩展名与常见噪声字符；取不到就用主机名。
 */
function deriveTitle(url: string): string {
  try {
    const u = new URL(url)
    const segments = u.pathname.split('/').filter(Boolean)
    const last = segments.find((segment) => segment.length > 0)
    const base = (last ?? u.hostname).replace(/\.(html?|pdf|txt|md|markdown)$/i, '')
    // 连字符/下划线还原成空格：arxiv 的 slug 全是小写连字符，直接当标题太难读
    const pretty = base.replaceAll(/[-_]+/g, ' ').trim()
    return (pretty || u.hostname).slice(0, 120)
  } catch {
    return url.slice(0, 120)
  }
}

export function UrlRssTabs({ onSubmit, error, submitting }: UrlRssTabsProps) {
  const t = useTranslations('library.urlImport')
  const [urlValue, setUrlValue] = useState('')
  const [titleValue, setTitleValue] = useState('')
  // 用户手改过标题就别再自动覆盖——「以最后一次输入为准」优先于便利性。
  // 用 ref 记而不是 state：它不进渲染结果，state 每次改都要多跑一遍渲染。
  const titleTouchedRef = useRef(false)

  const onUrlChange = (raw: string) => {
    setUrlValue(raw)
    if (!titleTouchedRef.current) setTitleValue(deriveTitle(raw))
  }

  const canSubmit = urlValue.trim().length > 0 && titleValue.trim().length > 0 && !submitting

  const submit = () => {
    if (!canSubmit) return
    onSubmit({ url: urlValue.trim(), title: titleValue.trim() })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // **IME 组字中不提交**：中文用户按 Enter 选字时会先发 compositionend，
    // 不挡一下就会在选字过程中把表单提交了。
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') submit()
  }

  return (
    <section aria-label={t('label')} className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        <span className="shrink-0 text-[12.5px] font-semibold text-body-secondary">{t('orImport')}</span>
        <label className="flex h-[34px] min-w-0 flex-1 items-center gap-2 rounded-row bg-surface px-2.5 shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_16%,transparent),inset_0_1px_2px_rgb(0_0_0/0.04)] focus-within:outline-2 focus-within:outline-evidence">
          <LinkIcon size={14} className="shrink-0 text-body-tertiary" />
          <input
            type="url"
            value={urlValue}
            onChange={(e) => onUrlChange(e.target.value)}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] text-title outline-none placeholder:text-body-tertiary"
            placeholder={t('placeholder')}
            aria-label={t('urlLabel')}
            data-testid="url-input"
          />
        </label>
        <button
          type="button"
          onClick={submit}
          disabled={!canSubmit}
          className={`h-[34px] shrink-0 rounded-row px-3.5 text-[13px] font-medium disabled:opacity-40 ${BTN_SECONDARY} ${FOCUS_RING}`}
          data-testid="url-submit"
        >
          {submitting ? t('submitting') : t('submit')}
        </button>
      </div>
      {urlValue.trim() ? (
        <label className="flex items-center gap-2.5">
          <span className="shrink-0 text-[12.5px] font-semibold text-body-secondary">
            {t('titleHint')}
          </span>
          <span className="flex h-[34px] min-w-0 flex-1 items-center gap-2 rounded-row bg-surface px-2.5 shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_16%,transparent),inset_0_1px_2px_rgb(0_0_0/0.04)] focus-within:outline-2 focus-within:outline-evidence">
            <input
              type="text"
              value={titleValue}
              onChange={(e) => {
                titleTouchedRef.current = true
                setTitleValue(e.target.value)
              }}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] text-title outline-none placeholder:text-body-tertiary"
              aria-label={t('titleLabel')}
              data-testid="url-title"
            />
          </span>
        </label>
      ) : null}
      {error ? (
        <p className="m-0 text-[12.5px] text-caution" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
