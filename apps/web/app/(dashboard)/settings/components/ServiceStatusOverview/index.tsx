import type { ServiceState } from '../../services'
import { StatusMark } from '../StatusMark'

/**
 * 服务状态总览（设置页第二块）。
 *
 * 视觉规格来自设计稿 `SettingsPage.dc.html`：一块玻璃底，里面三格，
 * 每格一个服务名加一句状态；点一格跳到它下面的分组（用页内锚点，
 * 不用 JS）。正常是绿色标记，未配置或有告警整格换琥珀底。
 */
export interface ServiceTile {
  /** 跳转的分组 id（`#model` 这类页内锚点）。 */
  target: string
  name: string
  state: ServiceState
  /** 状态一句话。 */
  label: string
}

export interface ServiceStatusOverviewProps {
  tiles: ServiceTile[]
}

const TILE_CLASS: Record<ServiceState, string> = {
  ok: 'bg-surface shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_1px_2px_rgb(20_22_26/0.04)] hover:bg-muted',
  shared:
    'bg-surface shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_1px_2px_rgb(20_22_26/0.04)] hover:bg-muted',
  warn: 'bg-caution-bg shadow-[inset_0_0_0_0.5px_rgb(154_77_0/0.24)]',
}

const LABEL_CLASS: Record<ServiceState, string> = {
  ok: 'text-evidence-text',
  shared: 'text-body-secondary',
  warn: 'text-caution',
}

export function ServiceStatusOverview({ tiles }: ServiceStatusOverviewProps) {
  return (
    <section aria-label="服务状态" className="rounded-panel bg-glass p-1.5 shadow-glass">
      <div className="flex items-baseline gap-2.5 px-2.5 py-2">
        <span className="text-[13.5px] font-semibold text-title">服务状态</span>
        <span className="text-[12.5px] text-body-secondary">
          Argus 研究时会用到这三项服务，点一项可以跳到它的设置
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {tiles.map((tile) => (
          <a
            key={tile.target}
            href={`#${tile.target}`}
            className={`flex items-center gap-2.5 rounded-[11px] px-3 py-3 text-title transition-colors focus-visible:ring-2 focus-visible:ring-evidence ${TILE_CLASS[tile.state]}`}
          >
            <StatusMark state={tile.state} size={20} />
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold">{tile.name}</span>
              <span className={`block text-[12.5px] ${LABEL_CLASS[tile.state]}`}>{tile.label}</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}
