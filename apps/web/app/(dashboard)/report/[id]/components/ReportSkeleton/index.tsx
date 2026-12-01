'use client'

import { useTranslations } from 'use-intl'

import { LoaderFrame, SkeletonBar, SkeletonBlock, SkeletonToolbar } from '@/components/argus'

/**
 * 报告页的加载骨架。`loading.tsx`（切会话）与页面里「报告还没到」的分支共用这一份。
 *
 * 版式照 `report/[id]/page.tsx` 的 `ReportView`：工具栏 → 正文区 `px-12 pt-4`、
 * 最宽 760px → 26px/36px 标题 → 18px 下的完成时间行（右端「复制 Markdown」胶囊）
 * → 26px 下的正文段落。
 */
const PARAGRAPHS = [
  ['w-full', 'w-[94%]', 'w-[97%]', 'w-[88%]', 'w-3/5'],
  ['w-[96%]', 'w-full', 'w-[90%]', 'w-2/5'],
  ['w-full', 'w-[92%]', 'w-[85%]'],
] as const

export function ReportSkeleton() {
  const t = useTranslations('research.reportPage')
  return (
    <div className="flex h-full flex-col">
      <SkeletonToolbar title={t('title')} />
      <LoaderFrame label={t('loading')} className="px-12 pt-4">
        <div className="mx-auto w-full max-w-[760px]">
          {/* 标题行高 36px：条居中放在一行字的位置里 */}
          <div className="flex h-9 items-center">
            <SkeletonBar className="h-[22px] w-3/5" />
          </div>
          <div className="mt-[18px] flex h-7 items-center gap-3">
            <SkeletonBar className="w-52" />
            <span className="flex-1" />
            <SkeletonBlock className="h-7 w-[104px] rounded-pill" />
          </div>
          <div className="mt-[26px] flex flex-col gap-7">
            {PARAGRAPHS.map((widths) => (
              <div key={widths.join(' ')} className="flex flex-col gap-3">
                {widths.map((w) => (
                  <SkeletonBar key={w} className={w} />
                ))}
              </div>
            ))}
          </div>
        </div>
      </LoaderFrame>
    </div>
  )
}
