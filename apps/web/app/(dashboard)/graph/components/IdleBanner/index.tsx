import type { Route } from 'next'
import Link from 'next/link'
import { useTranslations } from 'use-intl'

import { PILL_PRIMARY } from '@/components/shell/styles'

/**
 * 有资料、还没有研究时画布顶部的胶囊提示。资料节点照常画出来（它们是真实数据）。
 */
export function IdleBanner({ count }: { count: number }) {
  const t = useTranslations('graph.idleBanner')
  return (
    <div className="absolute top-3.5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-pill bg-glass py-2.5 pr-3 pl-4 text-[13px] whitespace-nowrap text-title shadow-popover backdrop-blur-[30px]">
      {t('text', { count })}
      <Link href={'/explore' as Route} className={PILL_PRIMARY}>
        {t('action')}
      </Link>
    </div>
  )
}
