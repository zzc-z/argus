import { Check, TriangleExclamationPoint } from 'lucide-react'

import type { ServiceState } from '../../services'

/**
 * 服务状态标记。
 *
 * 设计稿三种：绿色实心圆加白勾 = 用你自己的密钥、可用；浅绿底加绿勾 =
 * 用共享密钥（能用，但不是你的）；琥珀三角 = 未配置或有告警。
 * 状态不只靠颜色——三角与圆勾的形状本身就不同（argus 前端 W7）。
 */
export interface StatusMarkProps {
  state: ServiceState
  /** 外框直径（px）。勾的大小按它等比。 */
  size?: number
}

const DISC_CLASS: Record<'ok' | 'shared', string> = {
  ok: 'bg-evidence text-white',
  shared: 'bg-evidence-tint text-evidence shadow-[inset_0_0_0_0.5px_rgb(8_135_90/0.28)]',
}

export function StatusMark({ state, size = 20 }: StatusMarkProps) {
  if (state === 'warn') {
    return (
      <TriangleExclamationPoint
        size={size}
        strokeWidth={2.2}
        aria-hidden="true"
        className="shrink-0 text-caution"
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-full ${DISC_CLASS[state]}`}
    >
      <Check size={Math.round(size * 0.55)} strokeWidth={3.4} />
    </span>
  )
}
