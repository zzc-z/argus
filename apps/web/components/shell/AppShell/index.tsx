'use client'

import type { ReactNode } from 'react'

import { Sidebar } from '../Sidebar'
import type { RecentResearch } from '../types'

/**
 * 新外壳的骨架：侧边栏 + 内容面板。
 *
 * 设计稿的层级（docs/design/handoff/docs/design-spec.md §研究页）：
 * 侧边栏贴窗口边缘不浮动，右侧是一块圆角面板，**面板四周离窗口 8px**
 * （--panel-inset）。面板内部从上到下是工具栏、页面内容。
 *
 * 这里只负责外壳，工具栏由各页面自己放（每页的标题和按钮不一样）。
 */
export interface AppShellProps {
  /** 侧边栏的「最近研究」列表。 */
  recentResearch?: RecentResearch[]
  /** 面板内容（页面自己拼工具栏 + 正文）。 */
  children: ReactNode
}

const EMPTY_RECENT: RecentResearch[] = []

export function AppShell({ recentResearch = EMPTY_RECENT, children }: AppShellProps) {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-window">
      <Sidebar recentResearch={recentResearch} />
      <div className="m-panel-inset flex min-w-0 flex-1 flex-col overflow-hidden rounded-panel bg-panel shadow-panel">
        {children}
      </div>
    </div>
  )
}
