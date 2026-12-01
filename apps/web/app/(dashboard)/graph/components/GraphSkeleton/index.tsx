'use client'

import { useTranslations } from 'use-intl'

import { SkeletonToolbar } from '@/components/argus'

import { GhostGraph } from '../GhostGraph'
import { GraphStage } from '../GraphStage'

/**
 * 知识图谱的切换占位：只负责路由切换那一瞬，画布轮廓即可。
 *
 * 页面挂上后的「加载中」由真实的 `GraphProgressCard` 负责（它有真进度），这里不画进度卡，
 * 只给读屏一句「正在打开」。画布与页面加载中的 `Standby` 用同一个点阵底和同一张
 * 示意图（同种子、同点数），进度卡出现时底图不变，只多一张卡。
 *
 * 不走 `LoaderFrame` 的延迟淡入：底图是页面加载态的一部分，延迟出现反而会闪一下空白。
 */
export function GraphSkeleton() {
  const t = useTranslations('graph')
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <SkeletonToolbar title={t('page.title')} />
      <output className="sr-only">{t('skeleton.opening')}</output>
      <GraphStage>
        <GhostGraph seed={23} count={34} />
      </GraphStage>
    </div>
  )
}
