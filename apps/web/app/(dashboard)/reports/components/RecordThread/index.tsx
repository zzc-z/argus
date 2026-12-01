'use client'

import { ChevronDown } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import type { Route } from 'next'
import Link from 'next/link'
import { useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { SessionMenu } from '@/components/argus/SessionMenu'
import type { ReportSummaryV } from '@/lib/api/reports'
import { DURATION, EASE, collapseVariants, enterVariants } from '@/lib/motion'
import { readableQuestion, type ResearchThread, type ThreadRound } from '@/lib/research/threads'

import { formatDuration } from '../../../explore/formatElapsed'
import { rowTimeOf } from '../../lib/dates'

/**
 * 研究记录里的一个会话：组标题是根报告的标题，点它进最新一轮的报告；
 * 多轮追问时「N 轮」胶囊展开看各轮。每行悬停露出「⋯」（改名 / 删除）。
 */

/** 「⋯」平时藏着，悬停整行、键盘聚焦时露出来。 */
const MENU_REVEAL = 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100'

const NAMESPACE = 'research.recordThread'

export interface RecordThreadProps {
  thread: ResearchThread
  onDelete: (ids: number[]) => Promise<boolean>
  /** 改标题。返回 true = 改成功。不传就不显示「重命名」。 */
  onRename?: (reportId: number, title: string) => Promise<boolean>
}

export function RecordThread({ thread, onDelete, onRename }: RecordThreadProps) {
  const t = useTranslations(NAMESPACE)
  const locale = useLocale()
  const [expanded, setExpanded] = useState(false)
  const [latest] = thread.rounds
  if (!latest) return null
  const multi = thread.rounds.length > 1
  // 改组标题改的是**根报告**（后端的 title 是报告的字段）。没有根报告就不给这一项。
  const { rootReport } = thread
  const rootReportId = rootReport?.id ?? null

  return (
    <m.li variants={enterVariants} className="border-t-[0.5px] border-divider first:border-t-0">
      <div className="group/row flex items-center gap-3 rounded-row px-3 py-2.5 transition-colors duration-150 hover:bg-subtle">
        <Link
          href={`/report/${latest.report.id}` as Route}
          aria-label={latest.report.title ?? readableQuestion(latest.report.question)}
          className="min-w-0 flex-1 no-underline"
        >
          <span className="block truncate text-[14px] font-semibold text-title">{thread.root}</span>
          <RoundMeta round={latest} showFollowUp={multi} />
        </Link>
        {multi ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-label={
              expanded
                ? t('collapseRounds', { count: thread.rounds.length })
                : t('expandRounds', { count: thread.rounds.length })
            }
            className="flex h-6 shrink-0 items-center gap-0.5 rounded-pill bg-muted px-2 text-[12px] text-body-secondary transition-colors hover:text-title focus-visible:outline-2 focus-visible:outline-evidence"
          >
            {t('rounds', { count: thread.rounds.length })}
            <ChevronDown
              size={12}
              strokeWidth={2.4}
              aria-hidden="true"
              className={`transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
            />
          </button>
        ) : null}
        <time dateTime={latest.report.created_at} className="w-[72px] shrink-0 text-right text-[12.5px] text-body-tertiary">
          {rowTimeOf(latest.report.created_at, locale)}
        </time>
        <SessionMenu
          name={thread.root}
          deleteTarget={multi ? t('deleteGroup', { count: thread.rounds.length }) : t('deleteSingle')}
          onDelete={() => onDelete(thread.rounds.map((r) => r.report.id))}
          onRename={
            onRename && rootReportId != null ? (newName) => onRename(rootReportId, newName) : undefined
          }
          triggerClassName={MENU_REVEAL}
        />
      </div>

      <AnimatePresence initial={false}>
        {multi && expanded ? (
          <m.ol
            key="rounds"
            variants={collapseVariants}
            initial="collapsed"
            animate="expanded"
            exit="collapsed"
            transition={{ duration: DURATION.fold, ease: EASE }}
            className="m-0 mb-2 ml-6 list-none overflow-hidden border-l-[1.5px] border-divider p-0 pl-2"
          >
            {thread.rounds.map((round) => (
              <RoundRow key={round.report.id} round={round} onDelete={onDelete} onRename={onRename} />
            ))}
          </m.ol>
        ) : null}
      </AnimatePresence>
    </m.li>
  )
}

function RoundRow({
  round,
  onDelete,
  onRename,
}: {
  round: ThreadRound
  onDelete: (ids: number[]) => Promise<boolean>
  onRename?: (reportId: number, title: string) => Promise<boolean>
}) {
  const t = useTranslations(NAMESPACE)
  const locale = useLocale()
  return (
    <li className="group/row flex items-center gap-3 rounded-row px-2.5 py-2 transition-colors duration-150 hover:bg-subtle">
      <Link
        href={`/report/${round.report.id}` as Route}
        aria-label={round.report.title ?? readableQuestion(round.report.question)}
        className="flex min-w-0 flex-1 items-center gap-2 no-underline"
      >
        {round.followUp ? <FollowUpTag /> : null}
        <span className="truncate text-[13px] text-title">{round.title}</span>
      </Link>
      <Stats report={round.report} />
      <time dateTime={round.report.created_at} className="w-[72px] shrink-0 text-right text-[12px] text-body-tertiary">
        {rowTimeOf(round.report.created_at, locale)}
      </time>
      <SessionMenu
        name={round.title}
        deleteTarget={t('deleteRound')}
        onDelete={() => onDelete([round.report.id])}
        onRename={onRename ? (newName) => onRename(round.report.id, newName) : undefined}
        triggerClassName={MENU_REVEAL}
      />
    </li>
  )
}

/** 组标题下面那一行：最新一轮是追问时写出追问内容，再跟统计。 */
function RoundMeta({ round, showFollowUp }: { round: ThreadRound; showFollowUp: boolean }) {
  return (
    <span className="mt-0.5 flex min-w-0 items-center gap-2 text-[12.5px] text-body-secondary">
      {showFollowUp && round.followUp ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <FollowUpTag />
          <span className="truncate">{round.title}</span>
        </span>
      ) : null}
      <Stats report={round.report} />
    </span>
  )
}

/** 统计：引用数、用时、是否截断。不用中点拼接（设计规范），各自一段。 */
function Stats({ report }: { report: ReportSummaryV }) {
  const t = useTranslations(NAMESPACE)
  const locale = useLocale()
  return (
    <span className="flex shrink-0 items-center gap-2 text-[12px] text-body-tertiary">
      <span>{t('citations', { count: report.citation_count })}</span>
      <span>{formatDuration(report.elapsed_ms, locale)}</span>
      {report.truncated ? <span className="text-caution">{t('truncated')}</span> : null}
    </span>
  )
}

function FollowUpTag() {
  const t = useTranslations(NAMESPACE)
  return (
    <span className="shrink-0 rounded-[5px] bg-muted px-1 text-[12px] leading-[18px] text-body-secondary">{t('followUp')}</span>
  )
}
