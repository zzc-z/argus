import type { ReactNode } from 'react'

/**
 * 搜索无结果：一行说明关键词、一行建议，可选一个文字按钮。不放插画——这是搜出来的空，不是功能空。
 *
 * 设计稿：`docs/design/proposals/empty-states.html` 的「搜索无结果」。
 */
export interface NoHitProps {
  title: string
  hint: string
  children?: ReactNode
}

export function NoHit({ title, hint, children }: NoHitProps) {
  return (
    <output className="block text-center">
      <span className="block text-[15px] font-semibold break-words text-title">{title}</span>
      <span className="mt-1 block text-[13px] text-body-secondary">{hint}</span>
      {children}
    </output>
  )
}
