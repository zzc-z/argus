/**
 * 资料库页的展示层映射：分组、筛选、排序、状态与文件类型。
 *
 * ## 为什么列表按「组」而不是按「行」展示
 *
 * 后端 `GET /api/v1/sources` 返回的是**每一个版本一行**
 * （`Source.list_owned` 明确包含归档旧版）。设计稿的列表是「一份资料一行，
 * 展开看版本」——同一份资料传了两版，列表里出现两行就成了两样东西。
 *
 * 所以这里在前端按 `group_id` 把行收成「组」：
 * - `group_id` 非空 → 同组即同一份资料的多个版本；
 * - `group_id` 为空（未归组的资料）→ 自己一组。
 *
 * 每组的**代表版本**（`primary`）是组内 `is_active` 的那条；没有生效版
 * （生效版被删了之类的边缘情况）时取版本号最大的那条兜底。
 *
 * ## 组的展示状态按「组内最坏的一条」算
 *
 * 代表版本可能已经 `indexed`，而用户刚传的新版本还在 `pending`——这时说
 * 这份资料「可引用」会让用户以为新版本已经生效。因此组状态取：
 * 有在处理的 → 处理中；有失败的 → 需要处理；否则可引用。
 */

import type { SourceStatusV, SourceTypeV, SourceV } from '@/lib/api/sources'

/** 展示态。后端 6 态压成 3 态。 */
export type RowStatus = 'ready' | 'processing' | 'failed'

/** 状态筛选（分段控件）。`all` = 不过滤。 */
export type StatusFilter = 'all' | RowStatus

/** 排序方式。 */
export type SortKey = 'recent' | 'oldest' | 'name'

/** 分段控件的四项。 */
export const STATUS_FILTERS: readonly { key: StatusFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'ready', label: '可引用' },
  { key: 'processing', label: '处理中' },
  { key: 'failed', label: '需要处理' },
]

/**
 * 类型筛选的 key。
 *
 * **不只有后端的 `SourceTypeV`**——设计稿给了 6 种文件类型（PDF / DOCX /
 * MD / TXT / 网页存档 / 网址导入），而后端只有 4 种（`pdf` / `docx` /
 * `html` / `text`）。差的两项前端自己能算：
 *
 * - `md`：后端把 `.md` 与 `.txt` 都记成 `source_type='text'`，但**标题里
 *   的扩展名能区分**（上传时后端把文件名存进 `title`）。
 * - `url`：网址导入的资料带 `url`，上传的 `.html` 文件不带（`SourceCreate`
 *   只在收 url 时才填它）。
 */
export type TypeFilterKey = 'all' | SourceTypeV | 'md' | 'url'

/** 类型选择器的选项。 */
export const TYPE_FILTERS: readonly { key: TypeFilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'pdf', label: 'PDF' },
  { key: 'docx', label: 'DOCX' },
  { key: 'md', label: 'MD' },
  { key: 'text', label: '纯文本' },
  { key: 'html', label: '网页存档' },
  { key: 'url', label: '网址导入' },
]

/** 排序选择器的选项。 */
export const SORT_OPTIONS: readonly { key: SortKey; label: string }[] = [
  { key: 'recent', label: '最近更新' },
  { key: 'oldest', label: '最早更新' },
  { key: 'name', label: '名称' },
]

/** 摄取中的中间态。 */
const PROCESSING: ReadonlySet<SourceStatusV> = new Set<SourceStatusV>([
  'pending',
  'parsing',
  'chunking',
  'embedding',
])

/**
 * 阶段中文文案（列表行里的进度说明）。设计稿 LibList 的说法是「建立检索索引中」。
 * 添加资料弹窗的队列用另一套（「正在…」，见 `queueTypes.ts`）。
 */
export const STAGE_LABEL: Record<SourceStatusV, string> = {
  pending: '排队中',
  parsing: '解析正文中',
  chunking: '拆成段落中',
  embedding: '建立检索索引中',
  indexed: '可引用了',
  failed: '没能处理',
}

/**
 * 四段进度条走到第几段（0 起）。不是终态时返回 -1。
 *
 * 段序 = 排队 / 解析正文 / 拆成段落 / 建立检索索引——对应设计稿行内那
 * 四段小进度条。没有百分比：后端只有阶段名。
 */
export function stageIndex(status: SourceStatusV): number {
  switch (status) {
    case 'pending':
      return 0
    case 'parsing':
      return 1
    case 'chunking':
      return 2
    case 'embedding':
      return 3
    default:
      return -1
  }
}

/** 资料分组。 */
export interface SourceGroup {
  /** 分组键：`g<group_id>` 或 `s<id>`（未归组）。 */
  key: string
  /** 代表版本：组内生效的那条。 */
  primary: SourceV
  /** 组内全部版本，按版本号升序。 */
  versions: SourceV[]
}

/**
 * 正在处理的那一版（没有则 undefined）。
 *
 * ## 为什么不能直接用 `primary.status`
 *
 * `primary` 是组内**生效**的那条。用户刚上传新版本时，它还在建索引，
 * 而 `primary` 仍是上一版（已 indexed）——那就会把「处理中」那一行
 * 的进度条画成第 1 段「排队中」，而实际它在第 3 段。
 *
 * `groupStatus` 已经是「组内最坏的一条」的口径（见它的注释），阶段条
 * 必须跟它同口径：**同一条版本**既决定状态，也决定阶段。
 */
export function processingVersion(group: SourceGroup): SourceV | undefined {
  return group.versions.find((v) => PROCESSING.has(v.status))
}

/** 组的展示状态。 */
export function groupStatus(group: SourceGroup): RowStatus {
  if (group.versions.some((v) => PROCESSING.has(v.status))) return 'processing'
  if (group.versions.some((v) => v.status === 'failed')) return 'failed'
  return 'ready'
}

/** 组的最近更新时间（组内最新的一版）。 */
export function groupUpdatedAt(group: SourceGroup): string {
  let latest = group.versions[0]?.created_at ?? ''
  for (const version of group.versions) {
    if (version.created_at > latest) latest = version.created_at
  }
  return latest
}

/**
 * 把后端的「一版一行」收成「一份资料一组」。
 *
 * `group_id` 是分组键的唯一依据——它由后端算好（`grouping` 服务），
 * 前端不猜「这两份是不是同一个东西」。
 */
export function groupSources(sources: readonly SourceV[]): SourceGroup[] {
  const buckets = new Map<string, SourceV[]>()
  for (const source of sources) {
    const key = source.group_id !== null ? `g${source.group_id}` : `s${source.id}`
    const bucket = buckets.get(key)
    if (bucket) bucket.push(source)
    else buckets.set(key, [source])
  }

  const groups: SourceGroup[] = []
  for (const [key, versions] of buckets) {
    const sorted = versions.toSorted((a, b) => a.version_no - b.version_no)
    groups.push({ key, primary: pickPrimary(sorted), versions: sorted })
  }
  return groups
}

/**
 * 代表版本：生效版优先；没有生效版时取版本号最大的那条。
 *
 * 组至少有一项（调用方按组建的），但 `noUncheckedIndexedAccess` 下取下标是
 * `T | undefined`——用 for 循环累积，不用下标。
 */
function pickPrimary(versions: readonly SourceV[]): SourceV {
  const active = versions.find((v) => v.is_active)
  if (active) return active
  let newest: SourceV | null = null
  for (const version of versions) {
    if (newest === null || version.version_no > newest.version_no) newest = version
  }
  // 组非空——`newest` 一定被赋过值。这里的 `??` 只是让类型收窄，不是兜底。
  if (newest === null) throw new Error('资料组为空')
  return newest
}

/** 筛选条件。 */
export interface LibraryFilterState {
  status: StatusFilter
  type: TypeFilterKey
  search: string
}

/**
 * 一份资料是否命中某个类型筛选。
 *
 * `md` 与 `url` 是前端算的（后端的 `source_type` 分不出这两项）：
 * `.md` 看**标题的扩展名**，网址导入看**有没有 url**。
 */
function matchesType(group: SourceGroup, type: TypeFilterKey): boolean {
  if (type === 'all') return true
  const { primary } = group
  if (type === 'md') {
    return /\.md(own)?$/i.test(primary.title.trim())
  }
  if (type === 'url') {
    return primary.url != null && primary.url !== ''
  }
  return primary.source_type === type
}

/**
 * 按筛选条件过滤分组。
 *
 * 搜索匹配**组内任一版本**的名字：用户记得的是「那个叫 xxx 的文件」，
 * 而那份文件的当前生效版可能改了名。
 */
export function filterGroups(
  groups: readonly SourceGroup[],
  filters: LibraryFilterState,
): SourceGroup[] {
  const query = filters.search.trim().toLowerCase()
  return groups.filter((group) => {
    if (filters.status !== 'all' && groupStatus(group) !== filters.status) return false
    if (!matchesType(group, filters.type)) return false
    if (query && !group.versions.some((v) => v.title.toLowerCase().includes(query))) return false
    return true
  })
}

/** 排序。 */
export function sortGroups(groups: readonly SourceGroup[], sort: SortKey): SourceGroup[] {
  if (sort === 'name') {
    return groups.toSorted((a, b) => a.primary.title.localeCompare(b.primary.title, 'zh-Hans-CN'))
  }
  const sign = sort === 'recent' ? -1 : 1
  return groups.toSorted((a, b) => sign * groupUpdatedAt(a).localeCompare(groupUpdatedAt(b)))
}

/** 文件类型的展示标签与色带（设计 token 的 `--file-*`）。 */
export interface FileMeta {
  /** 色带上的文字：PDF / DOCX / MD / TXT / HTML。 */
  label: string
  /** 色带的 fill 类名（`fill-file-*`，用在 SVG 的 rect 上）。 */
  fillClass: string
  /** 读屏标签，逐字取自设计稿 LibList 的 aria-label。 */
  ariaLabel: string
}

const FILE_PDF: FileMeta = { label: 'PDF', fillClass: 'fill-file-pdf', ariaLabel: 'PDF 文件' }
const FILE_DOCX: FileMeta = { label: 'DOCX', fillClass: 'fill-file-docx', ariaLabel: 'Word 文件' }
const FILE_MD: FileMeta = { label: 'MD', fillClass: 'fill-file-md', ariaLabel: 'Markdown 文件' }
const FILE_TXT: FileMeta = { label: 'TXT', fillClass: 'fill-file-txt', ariaLabel: '纯文本文件' }
const FILE_HTML: FileMeta = { label: 'HTML', fillClass: 'fill-file-html', ariaLabel: '网页存档' }

const BY_EXTENSION: Record<string, FileMeta> = {
  pdf: FILE_PDF,
  docx: FILE_DOCX,
  md: FILE_MD,
  markdown: FILE_MD,
  txt: FILE_TXT,
  html: FILE_HTML,
  htm: FILE_HTML,
}

const BY_TYPE: Record<SourceTypeV, FileMeta> = {
  pdf: FILE_PDF,
  docx: FILE_DOCX,
  text: FILE_TXT,
  html: FILE_HTML,
}

/**
 * 资料的文件类型徽标。
 *
 * 优先看**标题里的扩展名**：上传时后端把文件名存进 `title`，所以
 * `.md` 与 `.txt` 都是 `source_type='text'`，但设计稿给它们不同的颜色。
 * 标题里没有扩展名（网址导入推导出来的标题）时退回按类型取。
 */
export function fileMeta(source: SourceV): FileMeta {
  const match = /\.([A-Za-z0-9]+)$/.exec(source.title.trim())
  const extension = match?.[1]?.toLowerCase() ?? ''
  return BY_EXTENSION[extension] ?? BY_TYPE[source.source_type]
}

/** 字节数 → 人类可读。千进制（1 KB = 1000 B）。 */
export function formatBytes(bytes: number | null): string | null {
  if (bytes === null) return null
  if (bytes < 1000) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1000
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit += 1
  }
  return `${value.toFixed(1)} ${units[unit]}`
}

/**
 * 相对时间（"2 小时前"）。
 *
 * 沿用既有实现（原来的 `lib/sourceTypes.ts`），口径不变——换写法只会让
 * 同一批资料在两个页面显示成两种时间。
 */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return '—'
  const seconds = Math.max(0, (now.getTime() - then.getTime()) / 1000)
  if (seconds < 60) return '刚刚'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months} 个月前`
  return `${Math.floor(months / 12)} 年前`
}
