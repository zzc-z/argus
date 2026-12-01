import { useTranslations } from 'use-intl'

import type { ServiceLabelKey, ServiceState } from '../../services'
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
  target: 'model' | 'retrieval' | 'search'
  state: ServiceState
  /** 状态一句话。 */
  labelKey: ServiceLabelKey
}

export interface ServiceStatusOverviewProps {
  tiles: ServiceTile[]
}

const TILE_OK =
  'bg-surface shadow-[0_0_0_0.5px_var(--ring),0_1px_2px_rgb(20_22_26/0.04)] dark:shadow-[0_0_0_0.5px_var(--ring),0_1px_2px_rgb(0_0_0/0.12)]'

const TILE_CLASS: Record<ServiceState, string> = {
  ok: TILE_OK,
  shared: TILE_OK,
  warn: 'bg-caution-bg shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--amber-text)_24%,transparent)] dark:shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--amber-text)_34%,transparent)]',
}

const LABEL_CLASS: Record<ServiceState, string> = {
  ok: 'text-evidence-text',
  shared: 'text-body-secondary',
  warn: 'text-caution',
}

export function ServiceStatusOverview({ tiles }: ServiceStatusOverviewProps) {
  const t = useTranslations('settings.serviceStatus')
  return (
    <section
      aria-label={t('title')}
      className="rounded-panel bg-card shadow-card p-1.5 backdrop-blur-[24px] backdrop-saturate-[1.6]"
    >
      <div className="flex items-baseline gap-2.5 px-2.5 py-2">
        <span className="text-title text-[13.5px] font-semibold">{t('title')}</span>
        <span className="text-body-secondary text-[12.5px]">
          {t('intro')}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {tiles.map((tile) => (
          <a
            key={tile.target}
            href={`#${tile.target}`}
            className={`text-title focus-visible:ring-evidence flex items-center gap-2.5 rounded-[11px] px-3 py-3 focus-visible:ring-2 ${TILE_CLASS[tile.state]}`}
          >
            <StatusMark state={tile.state} size={20} />
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold">{t(tile.target)}</span>
              <span className={`block text-[12.5px] ${LABEL_CLASS[tile.state]}`}>{t(tile.labelKey)}</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}
