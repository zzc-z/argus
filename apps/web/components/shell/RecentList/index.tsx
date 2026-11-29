'use client'

import { ChevronDown, Search } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import type { Route } from 'next'
import Link from 'next/link'
import { useState, useSyncExternalStore } from 'react'

import { SessionMenu } from '@/components/argus/SessionMenu'
import { DURATION, EASE, collapseVariants } from '@/lib/motion'

import type { DeleteReports, RecentRound, RecentThread } from '../types'

/**
 * 侧边栏的「最近研究」。
 *
 * 版式参考 Kimi 的「对话」区，做 argus 自己的样子：
 * - 分组标题「最近研究 ⌄」可整体收起，状态记在 localStorage（纯界面偏好）
 * - 右侧「查找」进研究记录页（统一管理全部会话）
 * - 同一问题的多轮追问折成一组：组标题是原问题，「N 轮」胶囊展开看各轮
 * - 悬停一行露出「⋯」：删除（重命名后端未就绪，菜单里标「即将支持」）
 */

const COLLAPSED_KEY = 'argus.sidebar.recentCollapsed'
/** 同一页内改了收起状态时通知订阅方（`storage` 事件只在别的标签页触发）。 */
const COLLAPSED_EVENT = 'argus:sidebar-recent-collapsed'

function readCollapsed(): boolean {
  return window.localStorage.getItem(COLLAPSED_KEY) === '1'
}

function subscribeCollapsed(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(COLLAPSED_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(COLLAPSED_EVENT, onChange)
  }
}

/** 行的底样式与悬停 / 选中态（与导航项同一套，画板 `off` / `on`）。 */
const ROW =
  'group/row flex items-center gap-1 rounded-[9px] pr-1 text-[13.5px] transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--text-title)_5%,transparent)] data-[active=true]:bg-sidebar-active data-[active=true]:shadow-sidebar-active'
const LINK =
  'flex min-w-0 flex-1 items-center gap-2 py-[7px] pl-[11px] text-sidebar-recent no-underline group-data-[active=true]/row:font-medium group-data-[active=true]/row:text-title'
/** 「⋯」平时藏着，悬停整行、键盘聚焦时露出来。 */
const MENU_REVEAL = 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100'

export interface RecentListProps {
  threads: RecentThread[]
  pathname: string
  onDeleteReports?: DeleteReports
}

export function RecentList({ threads, pathname, onDeleteReports }: RecentListProps) {
  // localStorage 是外部状态：服务端渲染按「展开」，浏览器侧读真值。
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())

  const toggleCollapsed = () => {
    window.localStorage.setItem(COLLAPSED_KEY, collapsed ? '0' : '1')
    window.dispatchEvent(new Event(COLLAPSED_EVENT))
  }

  const toggleThread = (key: string) => {
    setExpanded((prev) => (prev.has(key) ? new Set([...prev].filter((k) => k !== key)) : new Set([...prev, key])))
  }

  if (threads.length === 0) return null

  return (
    <>
      <div className="flex items-center gap-1 pt-[18px] pr-1 pb-1.5 pl-[11px]">
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          className="group/head flex items-center gap-1 rounded-[6px] text-[12px] font-semibold text-body-secondary transition-colors hover:text-title focus-visible:outline-2 focus-visible:outline-evidence"
        >
          最近研究
          <ChevronDown
            size={13}
            strokeWidth={2.2}
            aria-hidden="true"
            className={`transition-transform duration-200 motion-reduce:transition-none ${collapsed ? '-rotate-90' : ''}`}
          />
        </button>
        <span className="flex-1" />
        <Link
          href="/reports"
          aria-label="查找研究记录"
          className="group/find flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[12px] text-body-tertiary no-underline transition-colors hover:bg-[color-mix(in_srgb,var(--text-title)_5%,transparent)] hover:text-title"
        >
          <Search
            size={12}
            strokeWidth={2.2}
            aria-hidden="true"
            className="transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover/find:scale-110 group-hover/find:-rotate-12 motion-reduce:transition-none"
          />
          查找
        </Link>
      </div>

      <AnimatePresence initial={false}>
        {collapsed ? null : (
          <m.div
            key="recent"
            variants={collapseVariants}
            initial="collapsed"
            animate="expanded"
            exit="collapsed"
            transition={{ duration: DURATION.fold, ease: EASE }}
            className="flex min-h-0 flex-col overflow-y-auto [scrollbar-width:thin]"
          >
            {threads.map((thread) => (
              <ThreadItem
                key={thread.key}
                thread={thread}
                pathname={pathname}
                expanded={expanded.has(thread.key)}
                onToggle={() => toggleThread(thread.key)}
                onDeleteReports={onDeleteReports}
              />
            ))}
          </m.div>
        )}
      </AnimatePresence>
    </>
  )
}

function ThreadItem({
  thread,
  pathname,
  expanded,
  onToggle,
  onDeleteReports,
}: {
  thread: RecentThread
  pathname: string
  expanded: boolean
  onToggle: () => void
  onDeleteReports?: DeleteReports
}) {
  const multi = thread.rounds.length > 1
  // 收起时整组算一行：组里任一轮正在看都高亮组标题；展开后由各轮自己高亮。
  const active = multi && expanded ? false : thread.rounds.some((r) => r.href === pathname) || thread.href === pathname
  const ids = thread.rounds.map((r) => r.id)

  return (
    <div className="shrink-0">
      <div data-active={active} className={ROW}>
        <Link
          href={thread.href as Route}
          aria-current={active ? 'page' : undefined}
          aria-label={thread.rounds[0]?.fullTitle}
          className={LINK}
        >
          {thread.running ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-evidence" /> : null}
          <span className="truncate">{thread.title}</span>
        </Link>
        {multi ? (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-label={`${expanded ? '收起' : '展开'}这组的 ${thread.rounds.length} 轮`}
            className="flex h-5 shrink-0 items-center gap-0.5 rounded-pill bg-sidebar-kbd px-1.5 text-[12px] leading-none text-body-secondary transition-colors hover:text-title"
          >
            {thread.rounds.length} 轮
            <ChevronDown
              size={11}
              strokeWidth={2.4}
              aria-hidden="true"
              className={`transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
            />
          </button>
        ) : null}
        {onDeleteReports && !thread.running ? (
          <SessionMenu
            name={thread.title}
            deleteTarget={multi ? `这组 ${thread.rounds.length} 轮研究` : '这次研究'}
            onDelete={() => onDeleteReports(ids)}
            triggerClassName={MENU_REVEAL}
          />
        ) : null}
      </div>

      <AnimatePresence initial={false}>
        {multi && expanded ? (
          <m.ul
            key="rounds"
            variants={collapseVariants}
            initial="collapsed"
            animate="expanded"
            exit="collapsed"
            transition={{ duration: DURATION.fold, ease: EASE }}
            className="m-0 ml-[17px] list-none overflow-hidden border-l-[1.5px] border-divider p-0 pl-1.5"
          >
            {thread.rounds.map((round) => (
              <RoundItem key={round.id} round={round} pathname={pathname} onDeleteReports={onDeleteReports} />
            ))}
          </m.ul>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

function RoundItem({
  round,
  pathname,
  onDeleteReports,
}: {
  round: RecentRound
  pathname: string
  onDeleteReports?: DeleteReports
}) {
  const active = round.href === pathname
  return (
    <li data-active={active} className={`${ROW} text-[13px]`}>
      <Link
        href={round.href as Route}
        aria-current={active ? 'page' : undefined}
        aria-label={round.fullTitle}
        className={`${LINK} pl-2`}
      >
        {round.followUp ? (
          <span className="shrink-0 rounded-[5px] bg-sidebar-kbd px-1 text-[12px] leading-[18px] text-body-secondary">
            追问
          </span>
        ) : null}
        <span className="truncate">{round.title}</span>
      </Link>
      {onDeleteReports ? (
        <SessionMenu
          name={round.title}
          deleteTarget="这一轮研究"
          onDelete={() => onDeleteReports([round.id])}
          triggerClassName={MENU_REVEAL}
        />
      ) : null}
    </li>
  )
}
