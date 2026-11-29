/**
 * 研究会话：把同一个问题的多轮追问归成一组。
 *
 * 后端每轮追问都是一份独立报告，没有字段把它们连起来（`docs/TODO-backend.md`
 * BE-3 补 `parent_report_id` 之前）。报告页「继续追问」拼出来的问题是
 * `原问题\n\n追问：…`（多轮就再接一段），所以这里按问题文本推测：
 * 第一个标记之前是原问题，最后一个标记之后是这一轮的追问。
 *
 * 侧边栏与研究记录页共用这一份，两边的归组口径不会各认各的。
 */

import type { ReportSummaryV } from '@/lib/api/reports'

/** 报告页「继续追问」拼接问题时用的分隔。 */
export const FOLLOW_UP_MARK = '\n\n追问：'

/** 问题拆成「原问题」与「这一轮的追问」（不是追问轮时为 null）。 */
export function splitQuestion(question: string): { root: string; followUp: string | null } {
  const first = question.indexOf(FOLLOW_UP_MARK)
  if (first === -1) return { root: question.trim(), followUp: null }
  const last = question.lastIndexOf(FOLLOW_UP_MARK)
  const followUp = question.slice(last + FOLLOW_UP_MARK.length).trim()
  return { root: question.slice(0, first).trim(), followUp: followUp || null }
}

/** 完整问题的可读写法（给读屏与悬停）：换行分隔换成逗号。 */
export function readableQuestion(question: string): string {
  return question.replaceAll(FOLLOW_UP_MARK, '，追问：')
}

/** 一组里的一轮。 */
export interface ThreadRound {
  report: ReportSummaryV
  /** 显示的标题：首问是原问题，追问轮是追问内容。 */
  title: string
  followUp: boolean
}

/** 一个研究会话：同一原问题下的各轮，新的在前。 */
export interface ResearchThread {
  /** 归组键（原问题文本）。 */
  key: string
  /** 原问题——组标题。 */
  root: string
  rounds: ThreadRound[]
}

/**
 * 归组。输入按创建时间倒序（后端列表就是这个顺序），输出的组按各组
 * **最新一轮**排序，组内也是新的在前。
 */
export function groupThreads(reports: readonly ReportSummaryV[]): ResearchThread[] {
  const rounds = reports.map((report) => {
    const { root, followUp } = splitQuestion(report.question)
    return { root, round: { report, title: followUp ?? root, followUp: followUp !== null } }
  })
  const roots = [...new Set(rounds.map((r) => r.root))]
  return roots.map((root) => ({
    key: root,
    root,
    rounds: rounds.flatMap((r) => (r.root === root ? [r.round] : [])),
  }))
}
