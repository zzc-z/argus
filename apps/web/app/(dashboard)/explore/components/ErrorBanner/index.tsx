'use client'

import { useTranslations } from 'use-intl'

import type { ErrorEventV } from '@/lib/api/sse'

/**
 * 研究出错时的横幅：出了什么事 / 该做什么 / 厂商返回的状态码与错误码。
 *
 * 最后一行是给用户去服务商文档或客服那里查的，所以错误码原样显示、不翻译。
 */
export function ErrorBanner({ error }: { error: ErrorEventV }) {
  const t = useTranslations('research.view')

  return (
    <div role="alert" className="mt-4 rounded-card bg-caution-bg px-3.5 py-3 text-caution">
      {error.title ? <p className="mt-0 mb-1 text-[14px] font-semibold">{error.title}</p> : null}
      <p className="m-0 text-[13px]">{error.message}</p>
      <p className="mt-1.5 mb-0 flex flex-wrap gap-x-3 text-[12px]">
        {error.upstream_status ? (
          <span>{t('upstreamStatus', { status: String(error.upstream_status) })}</span>
        ) : null}
        {error.upstream_code ? (
          <span>{t('upstreamCode', { code: error.upstream_code })}</span>
        ) : null}
        <span className="font-code">{error.code}</span>
        {!error.retryable ? <span>{t('notRetryable')}</span> : null}
      </p>
    </div>
  )
}
