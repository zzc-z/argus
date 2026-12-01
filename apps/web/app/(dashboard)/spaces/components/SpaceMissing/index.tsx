import type { Route } from 'next'
import Link from 'next/link'
import { useTranslations } from 'use-intl'

import { PILL_GHOST, PILL_PRIMARY } from '@/components/shell/styles'

/**
 * 找不到空间：id 对不上（删掉了，或是在别的设备 / 浏览器里建的）。
 *
 * 设计稿：`docs/design/proposals/empty-states.html` 的「空间不存在」。
 */
export function SpaceMissing() {
  const t = useTranslations('spaces.missing')
  return (
    <section aria-labelledby="space-missing-title" className="group mt-24 flex flex-col items-center px-6 text-center">
      <div aria-hidden="true" className="relative h-[100px] w-[120px]">
        <span className="absolute inset-x-3.5 inset-y-2 rounded-card border-[1.5px] border-dashed border-strong bg-surface/50 transition-transform duration-[450ms] ease-[cubic-bezier(.34,1.56,.64,1)] motion-safe:group-hover:-rotate-[4deg] motion-reduce:transition-none" />
        <span className="absolute top-1/2 left-1/2 grid h-[34px] w-[34px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-muted text-[17px] font-semibold text-body-secondary">
          ?
        </span>
      </div>
      <h1 id="space-missing-title" className="mt-[22px] mb-0 text-[19px] leading-7 font-semibold text-title">
        {t('title')}
      </h1>
      <p className="mt-1.5 mb-0 max-w-[440px] text-[13.5px] leading-[22px] text-body-secondary">{t('text')}</p>
      <div className="mt-5 flex gap-2">
        <Link href={'/spaces' as Route} className={PILL_PRIMARY}>
          {t('back')}
        </Link>
        <Link href={'/spaces?new=1' as Route} className={PILL_GHOST}>
          {t('create')}
        </Link>
      </div>
    </section>
  )
}
