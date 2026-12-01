/**
 * 研究会话：把同一个问题的多轮追问归成一组。
 *
 * 后端给每轮追问都落一份独立报告，用 `parent_report_id` 指向它追问的那份
 * （`docs/TODO-backend.md` BE-3）。归组先按这条链走：
 *
 * - `parent_report_id` 为 null 的是**根**报告；
 * - 有 `parent_report_id` 的沿链往上找到根，归到根那一组；
 * - **链断**（父报告不在当前列表里）或成环 → 回退到**按文本推测**。
 *
 * 文本推测是历史数据的老办法：追问轮的问题被拼成「原问题\n\n追问：…」，
 * 按这个标记能把追问还原到原问题。BE-3 之前落盘的报告都没有
 * `parent_report_id`（都是 null），不保留这条兜底它们会各自成组，界面会乱。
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

/**
 * 报告的显示标题：用户改过的标题优先，没有就用原问题。
 *
 * 后端把「去空白后为空」的标题一律存成 null，所以只有「无标题」与「有标题」
 * 两种取值，界面不必单独判空串。
 */
function reportTitle(report: ReportSummaryV): string {
  return report.title ?? report.question
}

/** 一组里的一轮。 */
export interface ThreadRound {
  report: ReportSummaryV
  /** 显示的标题：用户改过的标题优先；否则首问是原问题，追问轮是追问内容。 */
  title: string
  followUp: boolean
}

/** 一个研究会话：同一原问题下的各轮，新的在前。 */
export interface ResearchThread {
  /** 归组键（React key / 展开态的键）：根报告 id，文本兜底时是原问题文本。 */
  key: string
  /** 组标题：根报告的 `title ?? question`。 */
  root: string
  /** 根报告。文本兜底且列表里找不到根时为 null。 */
  rootReport: ReportSummaryV | null
  rounds: ThreadRound[]
}

/**
 * 归组。输入按创建时间倒序（后端列表就是这个顺序）。
 *
 * 输出的组按各组**最新一轮**的时间倒序，组内也是新的在前——两处都按时间排，
 * 不依赖输入顺序（输入乱了就排不出对的顺序）。
 */
export function groupThreads(reports: readonly ReportSummaryV[]): ResearchThread[] {
  const byId = new Map(reports.map((r) => [r.id, r]))
  const groups = new Map<string, ResearchThread>()

  for (const report of reports) {
    const anchor = anchorOf(report, byId)
    const textRoot = splitQuestion(report.question).root
    const key = anchor ? `id:${anchor.id}` : `text:${textRoot}`
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        root: anchor ? reportTitle(anchor) : textRoot,
        rootReport: anchor,
        rounds: [],
      }
      groups.set(key, group)
    }
    group.rounds.push(toRound(report))
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      rounds: group.rounds.toSorted((a, b) => timeOf(b.report.created_at) - timeOf(a.report.created_at)),
    }))
    // 组间与组内**同向**（都是倒序）：按各组最新一轮的时间排，最新的组在前。
    // 写成升序（`a - b`）会把最旧的组排到最前面——输入本来就是 created_at 倒序，
    // 那样等于把整个列表反了。
    .toSorted((a, b) => timeOf(b.rounds[0]?.report.created_at) - timeOf(a.rounds[0]?.report.created_at))
}

/**
 * 报告归到哪一组：返回那组的**根报告**，找不到返回 null（走文本兜底）。
 *
 * 先沿 `parent_report_id` 链往上走；链断或成环 → 按文本推测。
 * 链顶的报告本身是「历史追问」（问题文本里带着追问标记、却没有
 * `parent_report_id`）时，它不是根——按文本找它真正的原问题。
 */
function anchorOf(
  report: ReportSummaryV,
  byId: ReadonlyMap<number, ReportSummaryV>,
): ReportSummaryV | null {
  const root = chainRoot(report, byId)
  if (!root) return textAnchor(report, byId)
  if (root.parent_report_id === null && isFollowUpText(root.question)) return textAnchor(root, byId)
  return root
}

/**
 * 沿 `parent_report_id` 往上找到链顶的报告。
 *
 * 链断（父报告不在当前列表里）或成环 → null。成环不该发生（后端只指向更早的
 * 报告），但别在这里死循环。
 */
export function chainRoot(
  report: ReportSummaryV,
  byId: ReadonlyMap<number, ReportSummaryV>,
): ReportSummaryV | null {
  let current = report
  const seen = new Set<number>([report.id])
  while (current.parent_report_id !== null) {
    const parent = byId.get(current.parent_report_id)
    if (!parent || seen.has(parent.id)) return null
    seen.add(parent.id)
    current = parent
  }
  return current
}

/** 问题文本里有没有追问标记——判「这条是历史追问」。 */
export function isFollowUpText(question: string): boolean {
  return question.includes(FOLLOW_UP_MARK)
}

/** 按原问题文本找根报告：问题文本相同、且不是追问轮的那一份。 */
function textAnchor(
  report: ReportSummaryV,
  byId: ReadonlyMap<number, ReportSummaryV>,
): ReportSummaryV | null {
  const textRoot = splitQuestion(report.question).root
  const candidates = [...byId.values()].filter(
    (c) => c.parent_report_id === null && !isFollowUpText(c.question),
  )
  return candidates.find((c) => splitQuestion(c.question).root === textRoot) ?? null
}

/**
 * 报告的原问题文本——**只把追问标记之前的部分**算原问题。
 *
 * 旧的本地方置顶存的就是这个（`lib/research/pins.ts`），迁移时要靠它匹配
 * 报告。用 `splitQuestion` 拆，而不是整段文本：整段文本里带着追问内容，
 * 跟旧存的值对不上。
 */
export function rootQuestionOf(report: ReportSummaryV): string {
  return splitQuestion(report.question).root
}

/** 一轮的展示态。 */
function toRound(report: ReportSummaryV): ThreadRound {
  const { followUp } = splitQuestion(report.question)
  return {
    report,
    // 用户改过的标题优先；追问轮没改名时显示追问内容（不是整段拼接后的问题）。
    title: report.title ?? followUp ?? report.question,
    followUp: followUp !== null,
  }
}

/** ISO 时间戳 → 毫秒。认不出来的当 0（排序时排最后，不让 NaN 污染比较结果）。 */
function timeOf(iso: string | null | undefined): number {
  if (!iso) return 0
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}
