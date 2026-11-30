/**
 * 按住指针拖动：从按下跟到松开或被系统打断。画布平移与拖节点共用。
 */

import type { PointerEvent as ReactPointerEvent } from 'react'

/** 指针移动超过这么多像素才算拖动（否则是点击）。 */
const DRAG_SLOP = 3

export interface DragHandlers {
  /** `dx` / `dy`：相对按下那一刻的位移。 */
  onMove: (dx: number, dy: number, event: PointerEvent) => void
  /** `tapped`：正常松开且没拖动过（算点击）。被系统打断时是 false。 */
  onEnd: (tapped: boolean) => void
}

/** 只响应主键；其他键返回 false，什么都不做。 */
export function trackPointer(down: ReactPointerEvent<Element>, { onMove, onEnd }: DragHandlers): boolean {
  if (down.button !== 0) return false
  const el = down.currentTarget
  el.setPointerCapture(down.pointerId)
  const { clientX, clientY } = down
  let moved = false
  const move = (event: Event) => {
    const e = event as PointerEvent
    const dx = e.clientX - clientX
    const dy = e.clientY - clientY
    if (Math.abs(dx) + Math.abs(dy) > DRAG_SLOP) moved = true
    onMove(dx, dy, e)
  }
  // 触控手势被系统接管时只来 pointercancel，不来 pointerup——两个都要收尾。
  const end = (event: Event) => {
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', end)
    el.removeEventListener('pointercancel', end)
    onEnd(event.type === 'pointerup' && !moved)
  }
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', end)
  el.addEventListener('pointercancel', end)
  return true
}
