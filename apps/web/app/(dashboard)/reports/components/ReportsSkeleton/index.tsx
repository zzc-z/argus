'use client'

import { useTranslations } from 'use-intl'

import { LoaderFrame, SkeletonBar, SkeletonToolbar } from '@/components/argus'

/**
 * 研究记录页的加载骨架。
 *
 * **几何照真实页面逐项对齐**（`reports/page.tsx` 与 `RecordThread`）：带搜索框的工具栏 →
 * `px-10 pt-2.5`、最宽 880px → 「共 N 次研究」一行 → 按日期分段（段标题 24px + 白底列表卡 p-1）；
 * 每行 `px-3 py-2.5`：左边标题（14px）+ 下面一行统计（12.5px），右边 72px 宽的时间。
 *
 * 真实尺寸（实测 2026-11-30）：总数行 26.8px、段标题 24px、每行 61px。
 * 骨架按同样的数画，数据到达时列表不跳。
 */
const SECTIONS = [
  { key: 'today', rows: ['w-[58%]', 'w-[44%]', 'w-[66%]'] },
  { key: 'earlier', rows: ['w-1/2', 'w-[62%]', 'w-[40%]', 'w-[54%]'] },
] as const

/** 整页：工具栏 + 页面框 + 主体。给 `loading.tsx` 与 AuthGuard 用。 */
export function ReportsSkeleton() {
  const t = useTranslations('research.reports')
  return (
    <div className="flex min-h-full flex-col">
      <SkeletonToolbar title={t('title')} search={t('searchPlaceholder')} />
      <div className="px-10 pt-2.5 pb-12">
        <div className="mx-auto w-full max-w-[880px]">
          <ReportsSkeletonBody />
        </div>
      </div>
    </div>
  )
}

/** 只有主体（总数行 + 分段列表）。页面自己的工具栏与页面框已在时，加载分支用这一份。 */
export function ReportsSkeletonBody() {
  const t = useTranslations('research.reports')
  return (
    <LoaderFrame label={t('loading')}>
          <div className="flex h-[19px] items-center px-1 pb-2 box-content">
            <SkeletonBar className="h-2.5 w-20" />
          </div>
          <div className="flex flex-col gap-5">
            {SECTIONS.map((section) => (
              <div key={section.key}>
                <div className="flex h-[18px] items-center px-1 pb-1.5 box-content">
                  <SkeletonBar className="h-2.5 w-10" />
                </div>
                <div className="rounded-card bg-surface p-1 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]">
                  {section.rows.map((w) => (
                    <div
                      key={w}
                      style={{ height: '61px' }}
                      className="flex items-center gap-3 border-t-[0.5px] border-divider px-3 py-2.5 first:border-t-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex h-5 items-center">
                          <SkeletonBar className={`h-3.5 ${w}`} />
                        </div>
                        <div className="mt-0.5 flex h-[18px] items-center">
                          <SkeletonBar className="h-2.5 w-28" />
                        </div>
                      </div>
                      <div className="flex w-[72px] shrink-0 justify-end">
                        <SkeletonBar className="h-2.5 w-12" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
    </LoaderFrame>
  )
}
