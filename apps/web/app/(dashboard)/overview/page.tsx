'use client'

/**
 * 概览 —— `/overview`。
 *
 * 设计稿：`docs/design/proposals/new-modules.html` 的「概览」画板（2026-11-29 评审通过）；
 * 加载中、失败、没有研究、研究很少等状态见 `docs/design/proposals/empty-states.html`。
 * 四个数字、每天的研究次数与 Token 用量、被引最多的资料、用时最长的研究。
 *
 * 数据全部在前端算：报告列表逐页拉全量（`fetchAllReports`）+ 资料列表（`citation_count`）。
 * 后端汇总接口见 `docs/TODO-backend.md` BE-11；存疑处数只在报告详情里，列表拿不到，
 * 所以「引用」卡片暂不显示存疑数。
 */

import type { Route } from 'next'
import Link from 'next/link'
import { LazyMotion, m, useAnimate } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Toolbar } from '@/components/shell'
import { PILL_GHOST, PILL_PRIMARY } from '@/components/shell/styles'
import { ApiError, reasonOf } from '@/lib/api/client'
import { ALL_REPORTS_CAP, fetchAllReports, type AllReportsV, type ReportSummaryV } from '@/lib/api/reports'
import { fetchSources, type SourceV } from '@/lib/api/sources'
import { enterVariants, staggerContainer, transition } from '@/lib/motion'

import { readableQuestion } from '@/lib/research/threads'

import { BarChart } from './components/BarChart'
import { OverviewEmpty } from './components/OverviewEmpty'
import { OverviewSkeleton } from './components/OverviewSkeleton'
import {
  RANGES,
  between,
  bucketsOf,
  durationText,
  endOf,
  rangeStart,
  tokenText,
  totalsOf,
  type Bucket,
  type Range,
} from './lib/stats'

const CARD = 'rounded-card bg-surface shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]'
const TOP_N = 6
const SLOW_N = 5
/** 区间里的研究不超过这么多次时，不做对比，提示再多做几次。 */
const SPARSE_MAX = 2

interface Data extends AllReportsV {
  sources: SourceV[]
  sourceTotal: number
}

export default function OverviewPage() {
  const { data, total, reason, retry } = useOverviewData()
  const [range, setRange] = useState<Range>('30d')
  // 打开页面的时刻只取一次，渲染之间不漂移；区间与分桶用 `endOf` 在它之上校正。
  const [now] = useState(() => Date.now())
  const empty = data?.reports.length === 0
  const [scope, animate] = useAnimate<HTMLDivElement>()
  const lastRange = useRef(range)

  // 切换时间段：内容就地换成新数据（不重挂载，布局不跳），只让整块从 0.4 淡回 1。
  // 首次渲染的入场由 Dashboard 自己的 stagger 负责，这里跳过。
  useEffect(() => {
    if (lastRange.current === range) return
    lastRange.current = range
    // fire-and-forget：动画被下一次切换打断或随卸载清理都无需处理结果。
    if (scope.current) void animate(scope.current, { opacity: [0.4, 1] }, transition)
  }, [range, animate, scope])

  return (
    <div className="flex min-h-full flex-col">
      <Toolbar title="概览" />
      <div className="px-10 pt-1 pb-12">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-3.5">
          {data && empty ? <OverviewEmpty sourceTotal={data.sourceTotal} /> : null}
          {empty ? null : <RangeSwitch value={range} onChange={setRange} />}
          {data?.truncated ? (
            <p className="m-0 text-[12px] text-body-tertiary">
              研究超过 {ALL_REPORTS_CAP} 份，这里的统计只算了最近的 {ALL_REPORTS_CAP} 份。
            </p>
          ) : null}
          {data && !empty ? (
            <div ref={scope}>
              <Dashboard data={data} range={range} now={endOf(data.reports, now)} onRange={setRange} />
            </div>
          ) : null}
          {data ? null : (
            <OverviewSkeleton total={total} failure={reason === null ? null : { reason, onRetry: retry }} />
          )}
        </div>
      </div>
    </div>
  )
}

/** 拉全部研究与资料。`total` 在第一页回来时就有，给加载提示用。 */
function useOverviewData() {
  const [data, setData] = useState<Data | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [reason, setReason] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    const load = async () => {
      try {
        const [all, sources] = await Promise.all([
          fetchAllReports(controller.signal, setTotal),
          fetchSources(controller.signal),
        ])
        if (!cancelled) setData({ ...all, sources: sources.items, sourceTotal: sources.total })
      } catch (err) {
        if (cancelled) return
        // 401 由布局层的 AuthGuard 处理（换成登录入口），这里不重复报。
        if (!(err instanceof ApiError && err.status === 401)) setReason(reasonOf(err))
      }
    }
    void load()
    return () => {
      cancelled = true
      controller.abort()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- attempt 是有意的重拉触发器：点「重试」
  }, [attempt])

  const retry = () => {
    setReason(null)
    setTotal(null)
    setAttempt((k) => k + 1)
  }

  return { data, total, reason, retry }
}

/** `layoutId` 要 `domMax`；全站只带了 `domAnimation`，这里在分段控件范围内按需异步补上。 */
const loadLayoutFeatures = () => import('./lib/motionFeatures').then((mod) => mod.default)

function RangeSwitch({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <LazyMotion features={loadLayoutFeatures}>
      <fieldset className="m-0 flex min-w-0 gap-0.5 self-end rounded-pill border-0 bg-muted p-[3px]">
        <legend className="sr-only">时间范围</legend>
        {RANGES.map((r) => (
          <button
            key={r.value}
            type="button"
            aria-pressed={value === r.value}
            onClick={() => onChange(r.value)}
            className="relative rounded-pill px-3.5 py-1 text-[13px] text-body-secondary transition-colors hover:text-title focus-visible:outline-2 focus-visible:outline-evidence aria-pressed:font-medium aria-pressed:text-title"
          >
            {value === r.value ? (
              <m.span
                layoutId="overview-range-pill"
                aria-hidden
                transition={transition}
                className="absolute inset-0 rounded-pill bg-surface shadow-[0_0_0_0.5px_var(--ring),0_1px_2px_rgb(0_0_0/6%)]"
              />
            ) : null}
            <span className="relative">{r.label}</span>
          </button>
        ))}
      </fieldset>
    </LazyMotion>
  )
}

function Dashboard({
  data,
  range,
  now,
  onRange,
}: {
  data: Data
  range: Range
  now: number
  onRange: (r: Range) => void
}) {
  const { from, prevFrom } = rangeStart(range, now)
  const current = between(data.reports, from, now + 1)
  const previous = from !== null && prevFrom !== null ? between(data.reports, prevFrom, from) : null
  const tiles = (
    <Tiles data={data} range={range} current={current} previousCount={previous?.length ?? null} />
  )

  if (current.length === 0) {
    return <RangeEmpty tiles={tiles} range={range} latest={data.reports[0]} onRange={onRange} />
  }

  return (
    <m.div variants={staggerContainer} initial="hidden" animate="visible" className="flex flex-col gap-3.5">
      {tiles}
      <Charts buckets={bucketsOf(current, range, now)} />
      {current.length <= SPARSE_MAX ? (
        <p className="m-0 text-center text-[12px] text-body-tertiary">再做几次研究，趋势和排行才看得出来</p>
      ) : null}
      <div className="grid grid-cols-2 gap-3.5">
        <Card title="最常被引用的资料" legend={<span>全部时间，被几份研究引用</span>}>
          {/* 资料的 `citation_count` 是累计值，拿不到按时间段的——如实标「全部时间」。 */}
          <TopSources sources={data.sources} />
        </Card>
        <Card title="用时最长的研究">
          <SlowRuns reports={current} />
        </Card>
      </div>
    </m.div>
  )
}

function Tiles({
  data,
  range,
  current,
  previousCount,
}: {
  data: Data
  range: Range
  current: readonly ReportSummaryV[]
  previousCount: number | null
}) {
  const totals = totalsOf(current)
  const cited = data.sources.filter((s) => s.citation_count > 0).length
  return (
    <div className="grid grid-cols-4 gap-3.5">
      <Tile
        title="研究次数"
        value={[{ value: String(totals.count), unit: '次' }]}
        note={countNote(totals.count, data.reports.length, previousCount, range)}
      />
      <Tile
        title="平均用时"
        value={totals.count ? durationText(totals.avgMs) : [{ value: '—', unit: '' }]}
        note={durationNote(totals.count, totals.maxMs)}
      />
      <Tile
        title="Token 用量"
        value={[tokenText(totals.inputTokens + totals.outputTokens)]}
        note={`输入 ${joinParts([tokenText(totals.inputTokens)])}，输出 ${joinParts([tokenText(totals.outputTokens)])}`}
      />
      <Tile
        title="引用"
        value={[{ value: String(totals.citations), unit: '处' }]}
        note={`全部时间里有 ${cited} 份资料被引用过`}
      />
    </div>
  )
}

function Charts({ buckets }: { buckets: Bucket[] }) {
  return (
    <div className="grid grid-cols-2 gap-3.5">
      <Card title="每天的研究次数">
        <BarChart
          label="每天的研究次数柱状图"
          data={buckets.map((b) => ({ label: b.label, values: [b.runs] }))}
          series={[{ name: '研究', fillClass: 'fill-evidence', swatchClass: 'bg-evidence' }]}
          format={(v) => `${v} 次`}
          axisFormat={String}
        />
      </Card>
      <Card
        title="每天的 Token 用量"
        legend={
          <>
            <Swatch className="bg-file-docx">输入</Swatch>
            <Swatch className="bg-evidence">输出</Swatch>
          </>
        }
      >
        <BarChart
          label="每天输入与输出 Token 的堆叠柱状图"
          data={buckets.map((b) => ({ label: b.label, values: [b.inputTokens, b.outputTokens] }))}
          series={[
            { name: '输入', fillClass: 'fill-file-docx', swatchClass: 'bg-file-docx' },
            { name: '输出', fillClass: 'fill-evidence', swatchClass: 'bg-evidence' },
          ]}
          format={(v) => joinParts([tokenText(v)])}
          axisFormat={(v) => joinParts([tokenText(v)]).replace(' ', '')}
        />
      </Card>
    </div>
  )
}

/** 研究过，但选的这段时间里没有：结构照常、数字是真实的 0，图表里说明上一次是什么时候。 */
function RangeEmpty({
  tiles,
  range,
  latest,
  onRange,
}: {
  tiles: ReactNode
  range: Range
  latest: ReportSummaryV | undefined
  onRange: (r: Range) => void
}) {
  const label = RANGES.find((r) => r.value === range)?.label ?? ''
  const wider: Range = range === '7d' ? '30d' : 'all'
  const widerLabel = range === '7d' ? '看近 30 天' : '看全部'
  return (
    <m.div variants={staggerContainer} initial="hidden" animate="visible" className="flex flex-col gap-3.5">
      {tiles}
      <div className="grid grid-cols-2 gap-3.5">
        <EmptyChart title="每天的研究次数" message={`${label}没有研究`} detail={latest ? `上一次是 ${dayOf(latest.created_at)}` : ''} />
        <EmptyChart title="每天的 Token 用量" message={`${label}没有用量`} detail="" />
      </div>
      <div className="mt-1.5 flex justify-center gap-2">
        <button type="button" onClick={() => onRange(wider)} className={PILL_GHOST}>
          {widerLabel}
        </button>
        <Link href={'/explore' as Route} className={PILL_PRIMARY}>
          开始一次研究
        </Link>
      </div>
    </m.div>
  )
}

function EmptyChart({ title, message, detail }: { title: string; message: string; detail: string }) {
  return (
    <Card title={title}>
      <div className="flex h-[200px] flex-col items-center justify-center border-b border-divider text-center">
        <p className="m-0 text-[13px] text-body-secondary">{message}</p>
        {detail ? <p className="mt-0.5 mb-0 text-[12px] text-body-tertiary">{detail}</p> : null}
      </div>
    </Card>
  )
}

function Tile({ title, value, note }: { title: string; value: { value: string; unit: string }[]; note: string }) {
  return (
    <m.div variants={enterVariants} className={`${CARD} px-4 pt-3.5 pb-4`}>
      <h3 className="m-0 text-[12.5px] font-medium text-body-secondary">{title}</h3>
      <p
        className={`mt-1.5 mb-0 text-[28px] leading-[34px] font-semibold tracking-[-0.02em] tabular-nums ${value[0]?.value === '—' ? 'text-disabled' : 'text-title'}`}
      >
        {value.map((part) => (
          <span key={part.unit + part.value}>
            {part.value}
            {part.unit ? <small className="ml-0.5 text-[14px] font-medium tracking-normal text-body-secondary">{part.unit}</small> : null}
          </span>
        ))}
      </p>
      <p className="mt-1 mb-0 text-[12px] text-body-tertiary">{note}</p>
    </m.div>
  )
}

function Card({ title, legend, children }: { title: string; legend?: ReactNode; children: ReactNode }) {
  return (
    <m.section variants={enterVariants} aria-label={title} className={`${CARD} px-4 pt-3.5 pb-3`}>
      <header className="mb-2 flex items-center gap-2.5">
        <h3 className="m-0 text-[14px] font-semibold text-title">{title}</h3>
        {legend ? <span className="ml-auto flex gap-3 text-[12px] text-body-secondary">{legend}</span> : null}
      </header>
      {children}
    </m.section>
  )
}

function Swatch({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <i className={`h-2.5 w-2.5 rounded-[3px] ${className}`} />
      {children}
    </span>
  )
}

function TopSources({ sources }: { sources: SourceV[] }) {
  const top = sources
    .filter((s) => s.citation_count > 0)
    .toSorted((a, b) => b.citation_count - a.citation_count)
    .slice(0, TOP_N)
  if (top.length === 0) return <Quiet>还没有资料被研究引用过</Quiet>
  const max = top[0]?.citation_count ?? 1
  return (
    <ol className="m-0 list-none p-0">
      {top.map((s, i) => (
        <li key={s.id} className="grid grid-cols-[18px_minmax(0,1fr)_140px_36px] items-center gap-2.5 px-1 py-[7px] text-[13px]">
          <span className="text-body-tertiary tabular-nums">{i + 1}</span>
          <span className="truncate text-title">{s.title}</span>
          <span className="h-2 overflow-hidden rounded-[4px] bg-muted">
            <i className="block h-full rounded-[4px] bg-evidence" style={{ width: `${(s.citation_count / max) * 100}%` }} />
          </span>
          <span className="text-right text-body-secondary tabular-nums">{s.citation_count}</span>
        </li>
      ))}
    </ol>
  )
}

function SlowRuns({ reports }: { reports: ReportSummaryV[] }) {
  const slow = reports.toSorted((a, b) => b.elapsed_ms - a.elapsed_ms).slice(0, SLOW_N)
  if (slow.length === 0) return <Quiet>这段时间没有研究</Quiet>
  return (
    <table className="w-full border-collapse text-[13px]">
      <thead>
        <tr className="text-[12px] text-body-tertiary">
          <th className="border-b-[0.5px] border-divider px-2 py-1.5 text-left font-medium">问题</th>
          <th className="border-b-[0.5px] border-divider px-2 py-1.5 text-right font-medium">用时</th>
          <th className="border-b-[0.5px] border-divider px-2 py-1.5 text-right font-medium">Token</th>
          <th className="border-b-[0.5px] border-divider px-2 py-1.5 text-right font-medium">引用</th>
        </tr>
      </thead>
      <tbody>
        {slow.map((r) => (
          <tr key={r.id} className="border-b-[0.5px] border-divider last:border-b-0">
            <td className="max-w-[300px] truncate px-2 py-[9px]">
              <Link href={`/report/${r.id}` as Route} className="font-medium text-title no-underline hover:underline">
                {r.title ?? readableQuestion(r.question)}
              </Link>
            </td>
            <td className="px-2 text-right tabular-nums">{joinParts(durationText(r.elapsed_ms))}</td>
            <td className="px-2 text-right tabular-nums">{joinParts([tokenText(r.input_tokens + r.output_tokens)])}</td>
            <td className="px-2 text-right tabular-nums">{r.citation_count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="my-8 text-center text-[13px] text-body-tertiary">{children}</p>
}

function joinParts(parts: { value: string; unit: string }[]): string {
  return parts.map((p) => (p.unit ? `${p.value} ${p.unit}` : p.value)).join(' ')
}

/** 研究次数卡的小字。很少的时候对比没有意义，改成说明现状。 */
function countNote(count: number, allCount: number, prev: number | null, range: Range): string {
  if (count === 0) return `${previousSpan(range)}有 ${prev ?? 0} 次`
  if (count === 1) return allCount === 1 ? '第一次研究' : '这段时间只有这一次'
  if (count <= SPARSE_MAX) return `这段时间只有 ${count} 次`
  return compareText(count, prev, range)
}

function durationNote(count: number, maxMs: number): string {
  if (count === 0) return '这段时间没有研究'
  if (count === 1) return '只有这一次'
  return `最长 ${joinParts(durationText(maxMs))}`
}

/** 「上个 7 天」「上个 30 天」。 */
function previousSpan(range: Range): string {
  return RANGES.find((r) => r.value === range)?.label.replace('近', '上个') ?? ''
}

function dayOf(iso: string): string {
  const d = new Date(iso)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

/** 「比上个 30 天多 9 次」；「全部」没有可比的上一段。 */
function compareText(count: number, prev: number | null, range: Range): string {
  if (prev === null) return '自开始使用以来'
  const span = previousSpan(range)
  const diff = count - prev
  if (diff === 0) return `与${span}持平`
  return `比${span}${diff > 0 ? '多' : '少'} ${Math.abs(diff)} 次`
}
