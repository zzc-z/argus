'use client'

import { useTranslations } from 'use-intl'

import { LoaderFrame, SkeletonBar, SkeletonBlock, SkeletonToolbar } from '@/components/argus'

/**
 * 研究页的加载骨架。进 `/explore` 最常见的是空状态（新研究），骨架按它画；
 * 恢复进行中的研究时页面会直接换成进度卡，不经过这份骨架的版式。
 *
 * **几何照真实页面逐项对齐**（`ResearchView` 与 `ResearchEmpty`）：最宽 760px、`px-12` 居中 →
 * 30px/40px 大标题 → 15px/23px 副标题 → 28px 下的大输入框（玻璃底，p-[18px]：72px 输入区 +
 * 工具行）→ 34px 下「从模板开始」+ 三列模板卡。
 *
 * 真实尺寸（实测 2026-11-30）：输入框 150.5px（padding 18/14/12/22）；
 * 模板卡 189px = 预览块 118 + 10 下边距 + 标题行 21 + 2 下边距 + 描述两行 38。
 */
const TEMPLATES = [
  { id: 'a', title: 'w-16', desc: 'w-[88%]' },
  { id: 'b', title: 'w-20', desc: 'w-[82%]' },
  { id: 'c', title: 'w-[72px]', desc: 'w-[90%]' },
] as const

export function ExploreSkeleton() {
  const t = useTranslations('research.empty')
  return (
    <div className="flex h-full flex-col">
      <SkeletonToolbar title={t('skeletonTitle')} />
      <LoaderFrame label={t('skeletonLoading')} className="mx-auto flex w-full max-w-[760px] flex-col items-center px-12 pb-10">
        {/* 标题与副标题是固定文案，直接写出来，到达时一个字都不动 */}
        <p className="m-0 text-[30px] leading-10 font-semibold tracking-[-0.018em] text-title">{t('heading')}</p>
        <p className="mt-2 mb-0 text-[15px] leading-[23px] text-body-secondary">
          {t('subtitle')}
        </p>
        <div className="mt-7 w-full rounded-composer bg-glass p-[18px] pr-3.5 pb-3 pl-[22px] shadow-glass">
          <div className="h-[72px]">
            <SkeletonBar className="h-3.5 w-2/5" />
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <SkeletonBlock className="h-[30px] w-24 rounded-pill" />
            <SkeletonBlock className="h-[30px] w-20 rounded-pill" />
            <span className="flex-1" />
            <SkeletonBlock className="h-9 w-9 rounded-full" />
          </div>
        </div>
        <div className="mt-[34px] w-full">
          <div className="px-1 pb-2.5 text-[12.5px] text-body-tertiary">{t('fromTemplate')}</div>
          <div className="grid grid-cols-3 gap-4">
            {TEMPLATES.map((tpl) => (
              <div key={tpl.id}>
                <SkeletonBlock className="h-[118px] rounded-[16px]" />
                <div className="mt-2.5 flex h-[21px] items-center gap-1.5 px-0.5">
                  <SkeletonBar className={`h-3.5 ${tpl.title}`} />
                </div>
                <div className="mt-0.5 block px-0.5">
                  <SkeletonBar className={`h-[19px] ${tpl.desc}`} />
                  <SkeletonBar className="mt-0 h-[19px] w-[58%]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </LoaderFrame>
    </div>
  )
}
