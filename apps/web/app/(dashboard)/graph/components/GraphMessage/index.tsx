import type { ReactNode } from 'react'

/**
 * 画布中间的一段说明：一行粗体 + 一行原因 + 一个动作（筛选后没有节点、空间是空的）。
 * 外层不吃指针事件，下面的画布和筛选面板照常可用。
 */
export interface GraphMessageProps {
  title: string
  text: string
  children: ReactNode
}

export function GraphMessage({ title, text, children }: GraphMessageProps) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <output className="block text-center">
        <span className="block text-[15px] font-semibold text-title">{title}</span>
        <span className="mt-1 block text-[13px] text-body-secondary">{text}</span>
        <span className="pointer-events-auto mt-3.5 inline-block">{children}</span>
      </output>
    </div>
  )
}
