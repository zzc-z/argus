/**
 * 研究空间（`/spaces`）。
 *
 * 后端还没有空间（`docs/TODO-backend.md` BE-9），先存在浏览器本地：
 * - 键按用户分开（`argus.spaces.<userId>`），同一浏览器换账号不串
 * - 空间里记的是**引用**：资料 id、报告 id，不复制内容；资料 / 报告被删后这里的 id
 *   自然对不上，页面按「取不到就不显示」处理
 * - 换浏览器 / 清缓存会丢；后端就绪后迁过去
 * - 存的内容读不全时（`damaged`）页面照常用读得出的部分；下一次写入前把原内容备份到
 *   `argus.spaces.<userId>.broken`，不让它被覆盖掉
 *
 * 「在空间里提问」：问题带到研究页去跑（`draft.ts`），同时记一条待认领；研究页发送时把待认领
 * 改成实际发出的文本（`recordSentQuestion`），报告落盘后按问题文本认领进空间（`claimReports`）。
 * 检索只在空间资料里找要等后端。
 */

import { useSyncExternalStore } from 'react'

import type { ReportSummaryV } from '@/lib/api/reports'

import type { DraftOrigin } from './draft'
import { chainRoot } from './threads'

export interface Space {
  id: string
  name: string
  description: string
  /** 研究要求：这个课题每次研究都希望遵守的写法。 */
  instructions: string
  sourceIds: number[]
  reportIds: number[]
  /** 从空间里发起、还没落盘成报告的提问。 */
  pending: { question: string; at: number }[]
  createdAt: number
  updatedAt: number
}

export type SpacePatch = Partial<Pick<Space, 'name' | 'description' | 'instructions' | 'sourceIds' | 'reportIds' | 'pending'>>

const KEY_PREFIX = 'argus.spaces.'
const EVENT = 'argus:spaces-changed'
const EMPTY = '[]'
/** 待认领的提问放多久：超过就当那次研究没跑成，丢掉。 */
const PENDING_TTL_MS = 6 * 3_600_000
/** 报告时间比提问早这么多以内也算（客户端与服务端时钟差）。 */
const CLOCK_SKEW_MS = 60_000

function storageKey(userId: number): string {
  return `${KEY_PREFIX}${userId}`
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(EVENT, onChange)
  }
}

function isSpace(v: unknown): v is Space {
  if (typeof v !== 'object' || v === null) return false
  const s = v as Record<string, unknown>
  return typeof s.id === 'string' && typeof s.name === 'string' && Array.isArray(s.sourceIds) && Array.isArray(s.reportIds)
}

interface Parsed {
  spaces: Space[]
  /** 有内容读不出来：整段不是合法数组，或其中有条目缺字段。 */
  damaged: boolean
}

/** 本地数据坏了就跳过坏的部分——界面数据，不值得整页报错；`damaged` 让页面说出来。 */
function parse(raw: string): Parsed {
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return { spaces: [], damaged: true }
    const spaces = value.flatMap((s) =>
      isSpace(s) ? [{ ...s, pending: Array.isArray(s.pending) ? s.pending : [] }] : [],
    )
    return { spaces, damaged: spaces.length !== value.length }
  } catch {
    return { spaces: [], damaged: true }
  }
}

/** 读不全的原内容备份到哪个键。 */
export function brokenKey(userId: number): string {
  return `${storageKey(userId)}.broken`
}

function read(userId: number): string {
  return window.localStorage.getItem(storageKey(userId)) ?? EMPTY
}

function write(userId: number, spaces: Space[]): void {
  const previous = read(userId)
  if (parse(previous).damaged) window.localStorage.setItem(brokenKey(userId), previous)
  window.localStorage.setItem(storageKey(userId), JSON.stringify(spaces))
  window.dispatchEvent(new Event(EVENT))
}

/**
 * 研究页把空间带来的草稿发出去时调用：待认领的文本换成实际发出的那一句。
 * 空间已经删了就什么都不写。
 */
export function recordSentQuestion({ userId, spaceId, at }: DraftOrigin, question: string): void {
  const { spaces } = parse(read(userId))
  if (!spaces.some((s) => s.id === spaceId)) return
  write(
    userId,
    spaces.map((s) =>
      s.id === spaceId ? { ...s, pending: s.pending.map((p) => (p.at === at ? { question, at } : p)) } : s,
    ),
  )
}

export interface SpacesStore {
  spaces: Space[]
  /** 本地保存的内容有读不出来的部分。 */
  damaged: boolean
  /** 返回新空间的 id；用户信息还没取到时返回 null。 */
  createSpace: (input: { name: string; description: string }) => string | null
  updateSpace: (id: string, patch: SpacePatch) => void
  removeSpace: (id: string) => void
}

export function useSpaces(userId: number | undefined): SpacesStore {
  // 快照用原始字符串：useSyncExternalStore 按引用比较，每次 parse 出新数组会死循环。
  const raw = useSyncExternalStore(
    subscribe,
    () => (userId === undefined ? EMPTY : read(userId)),
    () => EMPTY,
  )
  const { spaces, damaged } = parse(raw)

  const save = (next: Space[]) => {
    if (userId !== undefined) write(userId, next)
  }

  const createSpace: SpacesStore['createSpace'] = ({ name, description }) => {
    if (userId === undefined) return null
    const now = Date.now()
    const space: Space = {
      id: crypto.randomUUID(),
      name,
      description,
      instructions: '',
      sourceIds: [],
      reportIds: [],
      pending: [],
      createdAt: now,
      updatedAt: now,
    }
    save([space, ...spaces])
    return space.id
  }

  const updateSpace: SpacesStore['updateSpace'] = (id, patch) => {
    save(spaces.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s)))
  }

  const removeSpace: SpacesStore['removeSpace'] = (id) => {
    save(spaces.filter((s) => s.id !== id))
  }

  return { spaces, damaged, createSpace, updateSpace, removeSpace }
}

/**
 * 认领：从空间里发起的提问落盘成报告后，把报告归进空间。
 *
 * 认领按**追问链**（BE-3）：从空间发起的提问落盘成报告后，它的**追问轮**
 * （`parent_report_id` 指向它）也该归进同一个空间。所以一条待认领的提问
 * 认领的是它**整条链**上的报告，不只是那一份。
 *
 * 没有 `parent_report_id` 的（BE-3 之前落盘的）按**问题文本**匹配——老办法。
 *
 * 报告不早于提问时间；过期的待认领一并清掉。
 * 没有变化时返回 null（调用方据此决定要不要写回）。
 */
export function claimReports(
  space: Space,
  reports: readonly ReportSummaryV[],
  now: number,
  /** **别的空间**已认领的报告 id。已归属别处的报告不抢。 */
  claimedElsewhere: ReadonlySet<number> = new Set(),
): SpacePatch | null {
  const owned = new Set(space.reportIds)
  const byId = new Map(reports.map((r) => [r.id, r]))
  const claimed = space.pending.flatMap((p) => {
    const direct = reports.filter(
      (r) =>
        !owned.has(r.id) &&
        // **已被别的空间认领的不抢**：两个空间问了同一个问题时，
        // 报告落盘后按问题文本匹配会两边都命中——先认领的那个把报告
        // 拿走，后认领的那个若也拿走，同一份报告就出现在两个空间里。
        !claimedElsewhere.has(r.id) &&
        r.question === p.question &&
        new Date(r.created_at).getTime() >= p.at - CLOCK_SKEW_MS,
    )
    // 认领的直接匹配 + 它下面的追问轮（链上更深的也算）。
    const ids = new Set(direct.map((r) => r.id))
    for (const r of reports) {
      if (owned.has(r.id) || claimedElsewhere.has(r.id)) continue
      const root = chainRoot(r, byId)
      if (root && ids.has(root.id)) ids.add(r.id)
    }
    return [...ids].map((id) => ({ question: p.question, id }))
  })
  const claimedQuestions = new Set(claimed.map((c) => c.question))
  const pending = space.pending.filter((p) => !claimedQuestions.has(p.question) && now - p.at < PENDING_TTL_MS)
  if (claimed.length === 0 && pending.length === space.pending.length) return null
  return { reportIds: [...new Set([...claimed.map((c) => c.id), ...space.reportIds])], pending }
}
