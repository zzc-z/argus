import type { Route } from 'next'
import Link from 'next/link'

import { PILL_PRIMARY } from '@/components/shell/styles'

/**
 * 有资料、还没有研究时画布顶部的胶囊提示。资料节点照常画出来（它们是真实数据）。
 */
export function IdleBanner({ count }: { count: number }) {
  return (
    <div className="absolute top-3.5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-pill bg-glass py-2.5 pr-3 pl-4 text-[13px] whitespace-nowrap text-title shadow-popover backdrop-blur-[30px]">
      资料库里的 {count} 份资料还没被任何研究用到
      <Link href={'/explore' as Route} className={PILL_PRIMARY}>
        用它们做一次研究
      </Link>
    </div>
  )
}
