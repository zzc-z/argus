import type { ReactNode } from 'react'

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

const PILL_CLASS: Record<ServiceState, string> = {
  ok: 'bg-evidence-tint text-evidence-text',
  shared: 'bg-muted text-body',
  warn: 'bg-caution-bg text-caution',
}

export function ServiceSection({
  id,
  icon,
  title,
  description,
  badge,
  children,
}: ServiceSectionProps) {
  const headingId = `h-${id}`
  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-16">
      <header className="flex items-center gap-3 px-1 pb-2.5">
        <span
          aria-hidden="true"
          className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] bg-muted text-body"
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span id={headingId} className="block text-[15px] font-semibold text-title">
            {title}
          </span>
          <span className="block text-[12.5px] text-body-secondary">{description}</span>
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-pill py-[3px] pl-1.5 pr-2.5 text-[12.5px] font-medium ${PILL_CLASS[badge.state]}`}
        >
          <StatusMark state={badge.state} size={14} />
          {badge.label}
        </span>
      </header>
      <div className="divide-y-[0.5px] divide-divider rounded-card bg-surface shadow-[0_0_0_0.5px_var(--ring),0_1px_3px_rgb(20_22_26/0.04)]">
        {children}
      </div>
    </section>
  )
}
