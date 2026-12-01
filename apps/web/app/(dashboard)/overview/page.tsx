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
import { useLocale, useTranslations } from 'use-intl'

import { Toolbar } from '@/components/shell'
import { PILL_GHOST, PILL_PRIMARY } from '@/components/shell/styles'
import { isUnauthorized, reasonOf } from '@/lib/api/client'
import { ALL_REPORTS_CAP, fetchAllReports, type AllReportsV, type ReportSummaryV } from '@/lib/api/reports'
import { fetchSources, type SourceV } from '@/lib/api/sources'
import { formatMonthDaySpaced } from '@/lib/format/date'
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

type TilesT = ReturnType<typeof useTranslations<'overview.tiles'>>

interface Data extends AllReportsV {
  sources: SourceV[]
  sourceTotal: number
}

export default function OverviewPage() {
  const t = useTranslations('overview.page')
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
      <Toolbar title={t('title')} />
      <div className="px-10 pt-1 pb-12">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-3.5">
          {data && empty ? <OverviewEmpty sourceTotal={data.sourceTotal} /> : null}
          {empty ? null : <RangeSwitch value={range} onChange={setRange} />}
          {data?.truncated ? (
            <p className="m-0 text-[12px] text-body-tertiary">{t('truncated', { cap: ALL_REPORTS_CAP })}</p>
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
        if (!isUnauthorized(err)) setReason(reasonOf(err))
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
  const t = useTranslations('overview')
  return (
    <LazyMotion features={loadLayoutFeatures}>
      <fieldset className="m-0 flex min-w-0 gap-0.5 self-end rounded-pill border-0 bg-muted p-[3px]">
        <legend className="sr-only">{t('page.rangeLegend')}</legend>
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
            <span className="relative">{t(`ranges.${r.value}`)}</span>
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
  const t = useTranslations('overview.dashboard')
  const tCharts = useTranslations('overview.charts')
  const locale = useLocale()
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
      <Charts buckets={bucketsOf(current, range, now, locale, (day) => tCharts('weekOf', { day }))} />
      {current.length <= SPARSE_MAX ? (
        <p className="m-0 text-center text-[12px] text-body-tertiary">{t('sparse')}</p>
      ) : null}
      <div className="grid grid-cols-2 gap-3.5">
        <Card title={t('topSources')} legend={<span>{t('topSourcesLegend')}</span>}>
          {/* 资料的 `citation_count` 是累计值，拿不到按时间段的——如实标「全部时间」。 */}
          <TopSources sources={data.sources} />
        </Card>
        <Card title={t('slowRuns')}>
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
  const t = useTranslations('overview.tiles')
  const tOverview = useTranslations('overview')
  const locale = useLocale()
  const units = useUnits()
  const totals = totalsOf(current)
  const cited = data.sources.filter((s) => s.citation_count > 0).length
  const span = tOverview(`previousRanges.${range}`)
  return (
    <div className="grid grid-cols-4 gap-3.5">
      <Tile
        title={t('count')}
        value={[{ value: String(totals.count), unit: t('countUnit') }]}
        note={countNote(t, totals.count, data.reports.length, previousCount, span)}
      />
      <Tile
        title={t('avgDuration')}
        value={totals.count ? durationText(totals.avgMs, units) : [{ value: '—', unit: '' }]}
        note={durationNote(t, totals.count, joinParts(durationText(totals.maxMs, units)))}
      />
      <Tile
        title={t('tokens')}
        value={[tokenText(totals.inputTokens + totals.outputTokens, locale)]}
        note={t('tokensNote', {
          input: joinParts([tokenText(totals.inputTokens, locale)]),
          output: joinParts([tokenText(totals.outputTokens, locale)]),
        })}
      />
      <Tile
        title={t('citations')}
        value={[{ value: String(totals.citations), unit: t('citationsUnit') }]}
        note={t('citationsNote', { count: cited })}
      />
    </div>
  )
}

function Charts({ buckets }: { buckets: Bucket[] }) {
  const t = useTranslations('overview.charts')
  const locale = useLocale()
  return (
    <div className="grid grid-cols-2 gap-3.5">
      <Card title={t('runsTitle')}>
        <BarChart
          label={t('runsLabel')}
          data={buckets.map((b) => ({ label: b.label, values: [b.runs] }))}
          series={[{ name: t('runsSeries'), fillClass: 'fill-evidence', swatchClass: 'bg-evidence' }]}
          format={(v) => t('runsValue', { count: v })}
          axisFormat={String}
        />
      </Card>
      <Card
        title={t('tokensTitle')}
        legend={
          <>
            <Swatch className="bg-file-docx">{t('input')}</Swatch>
            <Swatch className="bg-evidence">{t('output')}</Swatch>
          </>
        }
      >
        <BarChart
          label={t('tokensLabel')}
          data={buckets.map((b) => ({ label: b.label, values: [b.inputTokens, b.outputTokens] }))}
          series={[
            { name: t('input'), fillClass: 'fill-file-docx', swatchClass: 'bg-file-docx' },
            { name: t('output'), fillClass: 'fill-evidence', swatchClass: 'bg-evidence' },
          ]}
          format={(v) => joinParts([tokenText(v, locale)])}
          axisFormat={(v) => joinParts([tokenText(v, locale)]).replace(' ', '')}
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
  const t = useTranslations('overview.rangeEmpty')
  const tOverview = useTranslations('overview')
  const locale = useLocale()
  const label = tOverview(`ranges.${range}`)
  const wider: Range = range === '7d' ? '30d' : 'all'
  const widerLabel = range === '7d' ? t('widen30d') : t('widenAll')
  return (
    <m.div variants={staggerContainer} initial="hidden" animate="visible" className="flex flex-col gap-3.5">
      {tiles}
      <div className="grid grid-cols-2 gap-3.5">
        <EmptyChart title={tOverview('charts.runsTitle')} message={t('noRuns', { range: label })} detail={latest ? t('lastRun', { date: formatMonthDaySpaced(latest.created_at, locale) }) : ''} />
        <EmptyChart title={tOverview('charts.tokensTitle')} message={t('noUsage', { range: label })} detail="" />
      </div>
      <div className="mt-1.5 flex justify-center gap-2">
        <button type="button" onClick={() => onRange(wider)} className={PILL_GHOST}>
          {widerLabel}
        </button>
        <Link href={'/explore' as Route} className={PILL_PRIMARY}>
          {t('start')}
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
  const t = useTranslations('overview.topSources')
  const top = sources
    .filter((s) => s.citation_count > 0)
    .toSorted((a, b) => b.citation_count - a.citation_count)
    .slice(0, TOP_N)
  if (top.length === 0) return <Quiet>{t('empty')}</Quiet>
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
  const t = useTranslations('overview.slowRuns')
  const locale = useLocale()
  const units = useUnits()
  const slow = reports.toSorted((a, b) => b.elapsed_ms - a.elapsed_ms).slice(0, SLOW_N)
  if (slow.length === 0) return <Quiet>{t('empty')}</Quiet>
  return (
    <table className="w-full border-collapse text-[13px]">
      <thead>
        <tr className="text-[12px] text-body-tertiary">
          <th className="border-b-[0.5px] border-divider px-2 py-1.5 text-left font-medium">{t('question')}</th>
          <th className="border-b-[0.5px] border-divider px-2 py-1.5 text-right font-medium">{t('duration')}</th>
          <th className="border-b-[0.5px] border-divider px-2 py-1.5 text-right font-medium">{t('token')}</th>
          <th className="border-b-[0.5px] border-divider px-2 py-1.5 text-right font-medium">{t('citations')}</th>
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
            <td className="px-2 text-right tabular-nums">{joinParts(durationText(r.elapsed_ms, units))}</td>
            <td className="px-2 text-right tabular-nums">{joinParts([tokenText(r.input_tokens + r.output_tokens, locale)])}</td>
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

/** 时长的单位词（分 / 秒），交给 `durationText`。 */
function useUnits(): { min: string; sec: string } {
  const t = useTranslations('overview.units')
  return { min: t('min'), sec: t('sec') }
}

function joinParts(parts: { value: string; unit: string }[]): string {
  return parts.map((p) => (p.unit ? `${p.value} ${p.unit}` : p.value)).join(' ')
}

/** 研究次数卡的小字。很少的时候对比没有意义，改成说明现状。 */
/** `span` 是上一个同长区间的说法：「上个 7 天」「上个 30 天」。 */
function countNote(t: TilesT, count: number, allCount: number, prev: number | null, span: string): string {
  if (count === 0) return t('previousCount', { span, count: prev ?? 0 })
  if (count === 1) return allCount === 1 ? t('firstRun') : t('onlyOneInRange')
  if (count <= SPARSE_MAX) return t('onlyFewInRange', { count })
  return compareText(t, count, prev, span)
}

function durationNote(t: TilesT, count: number, longest: string): string {
  if (count === 0) return t('noRunsInRange')
  if (count === 1) return t('onlyOne')
  return t('longest', { duration: longest })
}

/** 「比上个 30 天多 9 次」；「全部」没有可比的上一段。 */
function compareText(t: TilesT, count: number, prev: number | null, span: string): string {
  if (prev === null) return t('sinceStart')
  const diff = count - prev
  if (diff === 0) return t('same', { span })
  return t(diff > 0 ? 'more' : 'less', { span, count: Math.abs(diff) })
}
