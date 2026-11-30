'use client'

import type { ReactNode } from 'react'

import { Sidebar } from '../Sidebar'
import type { DeleteReports, RecentThread, RenameReport, TogglePin } from '../types'

/**
 * 新外壳的骨架：侧边栏 + 内容面板。
 *
 * 设计稿的层级（docs/design/handoff/docs/design-spec.md §研究页）：
 * 侧边栏贴窗口边缘不浮动，右侧是一块圆角面板，面板上、右、下离窗口 8px
 * （--panel-inset），左边贴着侧边栏（画板外层 padding: 8px 8px 8px 0）。面板内部从上到下是工具栏、页面内容。
 *
 * 这里只负责外壳，工具栏由各页面自己放（每页的标题和按钮不一样）。
 */
export interface AppShellProps {
  /** 侧边栏的「最近研究」会话。 */
  recentThreads?: RecentThread[]
  /** 删除会话（侧边栏操作菜单用）。 */
  onDeleteReports?: DeleteReports
  /** 置顶 / 取消置顶会话（侧边栏操作菜单用）。 */
  onTogglePin?: TogglePin
  /** 改会话标题（侧边栏操作菜单用）。 */
  onRenameReport?: RenameReport
  /** 面板内容（页面自己拼工具栏 + 正文）。 */
  children: ReactNode
}

const EMPTY_RECENT: RecentThread[] = []

export function AppShell({
  recentThreads = EMPTY_RECENT,
  onDeleteReports,
  onTogglePin,
  onRenameReport,
  children,
}: AppShellProps) {
  return (
    // `font-ui` 挂在根上——设计稿的字体是「拉丁字母与数字用 Instrument Sans，
    // 中文回落苹方/思源黑体」（--font-ui 的定义）。挂在根上整块外壳都继承它，
    // 组件里就不用逐个写 font-ui。
    //
    // 不挂的话会继承 body 的 Geist（全局 body 的字体），跟设计稿不符。
    <div className="flex h-screen w-full overflow-hidden bg-window font-ui">
      <Sidebar
        recentThreads={recentThreads}
        onDeleteReports={onDeleteReports}
        onTogglePin={onTogglePin}
        onRenameReport={onRenameReport}
      />
      {/*
        面板**自己滚**（overflow-y-auto），页面内容超高时能滚到底。
        之前这里是 overflow-hidden：内容比面板高就被裁掉，且页面与 body
        都没有滚动容器——表格底部的分页行够不着，也没有任何滚动条可拖。

        工具栏用 sticky 钉在面板顶部（见 Toolbar 组件），内容在它下面滚。
      */}
      {/* 画板：外层 padding 8px 8px 8px 0——面板上、右、下离窗口 8px，
          左边直接贴着侧边栏（侧边栏自己有 10px 内边距）。 */}
      <div className="my-panel-inset mr-panel-inset flex min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden rounded-panel bg-panel shadow-panel">
        {children}
      </div>
    </div>
  )
}
