import type { ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import type { ServiceState, ServiceSummary } from '../../services'
import { StatusMark } from '../StatusMark'

/**
 * 一个服务分组：图标 + 标题 + 说明 + 右上角状态胶囊，下面一张白卡放表单行。
 *
 * 视觉规格来自设计稿 `SettingsPage.dc.html` 的三个 `<section>`。
 * 分组 id 是总览里「点一项跳到它的设置」的锚点；`scroll-mt-16` 让
 * 跳转后标题不被吸顶的工具栏（54px）压住。
 */
export interface ServiceSectionProps {
  /** 锚点 id，也用来生成标题的 aria 关联。 */
  id: string
  icon: ReactNode
  title: string
  description: string
  /** 右上角胶囊。 */
  badge: ServiceSummary
  children: ReactNode
}

// 胶囊：绿 = 用你的密钥；灰 = 共享密钥；琥珀 = 未配置（图标小一号，左右留白也跟着收）。
const PILL_CLASS: Record<ServiceState, string> = {
  ok: 'gap-1.5 pl-1.5 bg-evidence-tint text-evidence-text',
  shared: 'gap-1.5 pl-1.5 bg-muted text-control',
  warn: 'gap-[5px] pl-[7px] bg-caution-bg text-caution',
}

// 琥珀三角在胶囊里是 12px，别的状态的圆点是 14px。
const PILL_MARK_SIZE: Record<ServiceState, number> = { ok: 14, shared: 14, warn: 12 }

const CARD_SHADOW =
  'shadow-[0_0_0_0.5px_var(--ring),0_1px_3px_rgb(20_22_26/0.04)] dark:shadow-[0_0_0_0.5px_var(--ring),0_1px_3px_rgb(0_0_0/0.12)]'

export function ServiceSection({
  id,
  icon,
  title,
  description,
  badge,
  children,
}: ServiceSectionProps) {
  const t = useTranslations('settings.serviceStatus')
  const headingId = `h-${id}`
  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-16">
      <header className="flex items-center gap-3 px-1 pb-2.5">
        <span
          aria-hidden="true"
          className="bg-muted text-control flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px]"
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span id={headingId} className="text-title block text-[15px] font-semibold">
            {title}
          </span>
          <span className="text-body-secondary block text-[12.5px]">{description}</span>
        </span>
        <span
          className={`rounded-pill inline-flex items-center py-[3px] pr-2.5 text-[12.5px] font-medium ${PILL_CLASS[badge.state]}`}
        >
          <StatusMark state={badge.state} size={PILL_MARK_SIZE[badge.state]} />
          {t(badge.labelKey)}
        </span>
      </header>
      <div className={`divide-divider rounded-card bg-surface divide-y-[0.5px] ${CARD_SHADOW}`}>
        {children}
      </div>
    </section>
  )
}
