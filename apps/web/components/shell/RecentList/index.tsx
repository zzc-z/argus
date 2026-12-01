'use client'

import { ChevronDown, Pin, Search } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import type { Route } from 'next'
import Link from 'next/link'
import { useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { SessionMenu } from '@/components/argus/SessionMenu'
import { formatClock, formatMonthDay, formatYearMonthDaySlash } from '@/lib/format/date'
import { useStoredString } from '@/lib/hooks/useStoredString'
import type { Locale } from '@/lib/i18n/config'
import { DURATION, EASE, collapseVariants } from '@/lib/motion'

import { FOCUS_RING, HOVER_BG } from '../styles'
import type { DeleteReports, RecentRound, RecentThread, RenameReport, TogglePin } from '../types'

/**
 * 侧边栏的「最近研究」。
 *
 * 版式参考 Kimi 的「对话」区，做 argus 自己的样子：
 * - 分组标题「最近研究 ⌄」可整体收起，状态记在 localStorage（纯界面偏好）
 * - 右侧「查找」进研究记录页（统一管理全部会话）
 * - 同一问题的多轮追问折成一组：组标题是原问题，「N 轮」胶囊展开看各轮
 * - 悬停一行露出「⋯」：置顶、改名、删除
 * - 置顶的会话排在最上面（排序在 `NewShell`），标题后带图钉
 */

const COLLAPSED_KEY = 'argus.sidebar.recentCollapsed'
/** 同一页内改了收起状态时通知订阅方（`storage` 事件只在别的标签页触发）。 */
const COLLAPSED_EVENT = 'argus:sidebar-recent-collapsed'

/**
 * 行的底样式与悬停 / 选中态（与导航项同一套，画板 `off` / `on`）。
 * 键盘聚焦落在行内的链接上，描边画在整行（`has-[]`），圆角与悬停底一致。
 */
const ROW = `group/row flex items-center gap-1 rounded-[9px] pr-1 text-[13.5px] leading-5 transition-colors duration-150 ${HOVER_BG} has-[>a:focus-visible]:ring-2 has-[>a:focus-visible]:ring-inset has-[>a:focus-visible]:ring-evidence/60 data-[active=true]:bg-sidebar-active data-[active=true]:shadow-sidebar-active`
const LINK =
  'flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-[11px] text-sidebar-recent no-underline outline-none transition-colors group-hover/row:text-title group-data-[active=true]/row:font-medium group-data-[active=true]/row:text-title'
/** 「⋯」平时藏着，悬停整行、键盘聚焦时露出来。 */
const MENU_REVEAL = 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100'

/**
 * 行左上角的小日期：今天 HH:mm，今年 M月D日，往年 YYYY/M/D（本地时区）。
 * 认不出的时间戳返回 null（不显示，不画 NaN）。
 *
 * `now` 由调用方传入（整个列表共用一个时刻）：各自取 `new Date()` 的话，
 * 同一次渲染里的「今天」判定可能落在午夜两侧——23:59:59.9 渲染的行算今天，
 * 00:00:00.1 渲染的行算昨天，列表里两种显示混在一起。
 */
function formatRecentDate(iso: string, now: Date, locale: Locale): string | null {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return null
  if (t.getFullYear() !== now.getFullYear()) return formatYearMonthDaySlash(t, locale)
  if (t.getMonth() !== now.getMonth() || t.getDate() !== now.getDate()) return formatMonthDay(t, locale)
  return formatClock(t, locale)
}

const RECENT_NS = 'shell.recent'

export interface RecentListProps {
  threads: RecentThread[]
  pathname: string
  onDeleteReports?: DeleteReports
  onTogglePin?: TogglePin
  onRenameReport?: RenameReport
  /**
   * 始终展开：忽略「收起」偏好，标题换成不可折叠的静态文字（保留「查找」）。
   * 收起态窄栏的 flyout 用——悬停图标就是要看列表。
   */
  alwaysOpen?: boolean
}

export function RecentList({
  threads,
  pathname,
  onDeleteReports,
  onTogglePin,
  onRenameReport,
  alwaysOpen = false,
}: RecentListProps) {
  const t = useTranslations(RECENT_NS)
  // localStorage 是外部状态：服务端渲染按「展开」，浏览器侧读真值。
  const [storedRaw, writeStored] = useStoredString(COLLAPSED_KEY, COLLAPSED_EVENT)
  const collapsed = alwaysOpen ? false : storedRaw === '1'
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  // 「今天 / 今年」的基准时刻：整个列表共用一个，见 `formatRecentDate` 的说明。
  // 挂载时取一次——它不是随渲染变化的值，用 state 存住就不会每次渲染都新建 Date。
  const [now] = useState(() => new Date())

  const toggleCollapsed = () => {
    writeStored(collapsed ? '0' : '1')
  }

  const toggleThread = (key: string) => {
    setExpanded((prev) => (prev.has(key) ? new Set([...prev].filter((k) => k !== key)) : new Set([...prev, key])))
  }

  if (threads.length === 0) return null

  return (
    <>
      <div className={`flex items-center gap-1 ${alwaysOpen ? 'pt-1' : 'pt-5'} pr-1 pb-1.5 pl-[11px]`}>
        {alwaysOpen ? (
          <span className="flex h-6 items-center text-[12px] font-medium text-body-tertiary">{t('title')}</span>
        ) : (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            className={`group/head -mx-1 flex h-6 items-center gap-1 rounded-[6px] px-1 text-[12px] font-medium text-body-tertiary transition-colors hover:text-body-secondary ${FOCUS_RING}`}
          >
            {t('title')}
            <ChevronDown
              size={13}
              strokeWidth={2.2}
              aria-hidden="true"
              className={`transition-transform duration-200 motion-reduce:transition-none ${collapsed ? '-rotate-90' : ''}`}
            />
          </button>
        )}
        <span className="flex-1" />
        <Link
          href="/reports"
          aria-label={t('findLabel')}
          className={`group/find flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[12px] text-body-tertiary no-underline transition-colors hover:text-title ${HOVER_BG} ${FOCUS_RING}`}
        >
          <Search
            size={12}
            strokeWidth={2.2}
            aria-hidden="true"
            className="transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover/find:scale-110 group-hover/find:-rotate-12 motion-reduce:transition-none"
          />
          {t('find')}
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
            className="flex min-h-0 flex-col gap-0.5 overflow-y-auto [scrollbar-width:thin]"
          >
            {threads.map((thread) => (
              <ThreadItem
                key={thread.key}
                thread={thread}
                pathname={pathname}
                now={now}
                expanded={expanded.has(thread.key)}
                onToggle={() => toggleThread(thread.key)}
                onDeleteReports={onDeleteReports}
                onTogglePin={onTogglePin}
                onRenameReport={onRenameReport}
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
  now,
  expanded,
  onToggle,
  onDeleteReports,
  onTogglePin,
  onRenameReport,
}: {
  thread: RecentThread
  pathname: string
  /** 「今天 / 今年」的基准时刻，整个列表共用一个。 */
  now: Date
  expanded: boolean
  onToggle: () => void
  onDeleteReports?: DeleteReports
  onTogglePin?: TogglePin
  onRenameReport?: RenameReport
}) {
  const t = useTranslations(RECENT_NS)
  const locale = useLocale()
  const multi = thread.rounds.length > 1
  // 收起时整组算一行：组里任一轮正在看都高亮组标题；展开后由各轮自己高亮。
  const active = multi && expanded ? false : thread.rounds.some((r) => r.href === pathname) || thread.href === pathname
  const ids = thread.rounds.map((r) => r.id)
  const date = thread.latestAt ? formatRecentDate(thread.latestAt, now, locale) : null

  return (
    <div className="shrink-0">
      <div data-active={active} className={ROW}>
        <Link
          href={thread.href as Route}
          aria-current={active ? 'page' : undefined}
          aria-label={
            thread.pinned
              ? t('pinnedLabel', { title: thread.rounds[0]?.fullTitle ?? thread.title })
              : thread.rounds[0]?.fullTitle
          }
          className={LINK}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            {date ? (
              <time dateTime={thread.latestAt} className="text-[11px] leading-3 text-body-tertiary tabular-nums">
                {date}
              </time>
            ) : null}
            <span className="flex min-w-0 items-center gap-2">
              {thread.running ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-evidence" /> : null}
              <span className="truncate">{thread.title}</span>
              {thread.pinned ? (
                <Pin size={12} strokeWidth={2} aria-hidden="true" className="shrink-0 rotate-45 text-body-tertiary" />
              ) : null}
            </span>
          </span>
        </Link>
        {multi ? (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-label={
              expanded
                ? t('collapseRounds', { count: thread.rounds.length })
                : t('expandRounds', { count: thread.rounds.length })
            }
            className={`flex h-5 shrink-0 items-center gap-0.5 rounded-pill bg-sidebar-kbd px-1.5 text-[12px] leading-none text-body-secondary transition-colors hover:text-title ${FOCUS_RING}`}
          >
            {t('rounds', { count: thread.rounds.length })}
            <ChevronDown
              size={11}
              strokeWidth={2.4}
              aria-hidden="true"
              className={`transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
            />
          </button>
        ) : null}
        {onDeleteReports && !thread.running ? (
          <ThreadSessionMenu
            thread={thread}
            ids={ids}
            onDeleteReports={onDeleteReports}
            onTogglePin={onTogglePin}
            onRenameReport={onRenameReport}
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
            className="m-0 ml-[17px] flex list-none flex-col gap-0.5 overflow-hidden border-l-[1.5px] border-divider p-0 pl-1.5"
          >
            {thread.rounds.map((round) => (
              <RoundItem
                key={round.id}
                round={round}
                pathname={pathname}
                onDeleteReports={onDeleteReports}
                onRenameReport={onRenameReport}
              />
            ))}
          </m.ul>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

/**
 * 组标题那一行的操作菜单。
 *
 * 置顶与改名都记在**根报告**上（后端 `pinned_at` / `title` 是报告的字段），
 * 没有根报告（老数据、文本兜底归组）就不给这两项。
 */
function ThreadSessionMenu({
  thread,
  ids,
  onDeleteReports,
  onTogglePin,
  onRenameReport,
}: {
  thread: RecentThread
  ids: number[]
  onDeleteReports: DeleteReports
  onTogglePin?: TogglePin
  onRenameReport?: RenameReport
}) {
  const t = useTranslations(RECENT_NS)
  const { rootReportId } = thread
  const multi = thread.rounds.length > 1
  return (
    <SessionMenu
      name={thread.title}
      deleteTarget={multi ? t('deleteGroup', { count: thread.rounds.length }) : t('deleteThread')}
      onDelete={() => onDeleteReports(ids)}
      pinned={thread.pinned}
      onTogglePin={
        onTogglePin && rootReportId != null
          ? () => {
              void onTogglePin(rootReportId)
            }
          : undefined
      }
      onRename={
        onRenameReport && rootReportId != null
          ? (newName) => onRenameReport(rootReportId, newName)
          : undefined
      }
      triggerClassName={MENU_REVEAL}
    />
  )
}

function RoundItem({
  round,
  pathname,
  onDeleteReports,
  onRenameReport,
}: {
  round: RecentRound
  pathname: string
  onDeleteReports?: DeleteReports
  onRenameReport?: RenameReport
}) {
  const t = useTranslations(RECENT_NS)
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
            {t('followUp')}
          </span>
        ) : null}
        <span className="truncate">{round.title}</span>
      </Link>
      {onDeleteReports ? (
        <SessionMenu
          name={round.title}
          deleteTarget={t('deleteRound')}
          onDelete={() => onDeleteReports([round.id])}
          onRename={onRenameReport ? (newName) => onRenameReport(round.id, newName) : undefined}
          triggerClassName={MENU_REVEAL}
        />
      ) : null}
    </li>
  )
}
