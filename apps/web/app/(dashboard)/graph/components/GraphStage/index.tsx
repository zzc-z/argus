import type { ReactNode } from 'react'

/** 图谱的画布底：铺满工具栏以下的点阵圆角区。关系图和各种边界状态都画在它上面。 */
export function GraphStage({ children }: { children: ReactNode }) {
  return (
    <div className="relative mx-2 mb-2 min-h-0 flex-1 overflow-hidden rounded-[12px] bg-panel bg-[radial-gradient(circle_at_1px_1px,var(--divider)_1px,transparent_0)] bg-size-[22px_22px]">
      {children}
    </div>
  )
}
