import type { ServiceState } from '../../services'
import { CheckGlyph, WarnGlyph } from '../SettingsIcons'

/**
 * 服务状态标记。
 *
 * 设计稿三种：绿色实心圆加白勾 = 用你自己的密钥、可用；浅绿底加绿勾 =
 * 用共享密钥（能用，但不是你的）；琥珀三角 = 未配置或有告警。
 * 状态不只靠颜色——三角与圆勾的形状本身就不同（argus 前端 W7）。
 *
 * 画板里每个尺寸的勾和线宽是逐个定的（不是等比缩放），按尺寸查表：
 * 20 = 总览格子、18 = 检索索引行、14 = 分组胶囊 / 说明条、12 = 「未配置」胶囊。
 */
export interface StatusMarkProps {
  state: ServiceState
  /** 外框直径（px）。 */
  size?: number
}

interface MarkSpec {
  /** 勾的边长。 */
  check: number
  /** 实心绿圆里白勾的线宽。 */
  okStroke: number
  /** 浅绿圆里绿勾的线宽。 */
  sharedStroke: number
  /** 琥珀三角的线宽。 */
  triStroke: number
}

const MARK_SPEC: Record<number, MarkSpec> = {
  20: { check: 11, okStroke: 3.4, sharedStroke: 3.2, triStroke: 2.2 },
  18: { check: 10, okStroke: 3.6, sharedStroke: 3.6, triStroke: 2.2 },
  14: { check: 8, okStroke: 3.8, sharedStroke: 3.8, triStroke: 2.2 },
  12: { check: 8, okStroke: 3.8, sharedStroke: 3.8, triStroke: 2.4 },
}

const DISC_CLASS: Record<'ok' | 'shared', string> = {
  ok: 'bg-evidence text-white',
  shared: 'bg-evidence-tint text-evidence shadow-[inset_0_0_0_0.5px_rgb(8_135_90/0.28)]',
}

function specOf(size: number): MarkSpec {
  return (
    MARK_SPEC[size] ?? {
      check: Math.round(size * 0.55),
      okStroke: 3.4,
      sharedStroke: 3.2,
      triStroke: 2.2,
    }
  )
}

export function StatusMark({ state, size = 20 }: StatusMarkProps) {
  const spec = specOf(size)
  if (state === 'warn') {
    return <WarnGlyph size={size} strokeWidth={spec.triStroke} className="text-caution shrink-0" />
  }
  const strokeWidth = state === 'ok' ? spec.okStroke : spec.sharedStroke
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-full ${DISC_CLASS[state]}`}
    >
      <CheckGlyph size={spec.check} strokeWidth={strokeWidth} />
    </span>
  )
}
