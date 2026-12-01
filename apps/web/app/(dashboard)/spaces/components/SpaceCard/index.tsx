'use client'

import { Boxes } from 'lucide-react'
import { m } from 'motion/react'
import type { Route } from 'next'
import Link from 'next/link'
import { useLocale, useTranslations } from 'use-intl'

import { SessionMenu } from '@/components/argus/SessionMenu'
import { enterVariants } from '@/lib/motion'
import type { Space } from '@/lib/research/spaces'

import { rowTimeOf } from '../../../reports/lib/dates'

/**
 * 空间列表里的一张卡片：整张点进详情，右上角「⋯」删除。
 *
 * 设计稿：`docs/design/proposals/new-modules.html` 的 `.space-card`（页脚的文件图标叠放不在本期范围）。
 * 「⋯」与链接是兄弟节点——按钮不能嵌在链接里。
 */
export interface SpaceCardProps {
  space: Space
  /** 空间里还存在的研究数与资料数；null = 还没取到，先不显示。 */
  counts: { reports: number; sources: number } | null
  onRemove: (id: string) => void
}

const CHIP = 'inline-flex h-6 items-center rounded-pill bg-muted px-2.5 text-[12px] whitespace-nowrap text-body-secondary'

export function SpaceCard({ space, counts, onRemove }: SpaceCardProps) {
  const t = useTranslations('spaces.card')
  const locale = useLocale()
  return (
    <m.li variants={enterVariants} className="flex">
      <div className="relative flex w-full transition-transform duration-[250ms] ease-[cubic-bezier(.34,1.56,.64,1)] hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
        <Link
          href={`/spaces/${space.id}` as Route}
          className="flex min-h-[196px] w-full flex-col gap-2.5 rounded-card bg-surface p-4 no-underline shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)] outline-none transition-shadow hover:shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-hover)] focus-visible:ring-2 focus-visible:ring-evidence"
        >
          <span className="flex items-center gap-2.5 pr-7">
            <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-subtle text-body-secondary shadow-[inset_0_0_0_0.5px_var(--ring)]">
              <Boxes size={17} strokeWidth={1.7} aria-hidden="true" />
            </span>
            <span className="truncate text-[15px] font-semibold text-title">{space.name}</span>
          </span>
          <span className="line-clamp-2 text-[13px] leading-5 break-words text-body-secondary">{space.description}</span>
          {counts ? (
            <span className="flex gap-1.5">
              <span className={CHIP}>{t('reports', { count: counts.reports })}</span>
              <span className={CHIP}>{t('sources', { count: counts.sources })}</span>
            </span>
          ) : null}
          <span className="mt-auto self-end text-[12px] text-body-tertiary">
            {t('updatedAt', { time: rowTimeOf(new Date(space.updatedAt).toISOString(), locale) })}
          </span>
        </Link>
        <div className="absolute top-5 right-3">
          <SessionMenu
            name={space.name}
            deleteTarget={t('deleteTarget')}
            deleteHint={t('deleteHint')}
            onDelete={() => {
              onRemove(space.id)
              return Promise.resolve(true)
            }}
          />
        </div>
      </div>
    </m.li>
  )
}
