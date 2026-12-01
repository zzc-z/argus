'use client'

import { Check } from 'lucide-react'
import { m } from 'motion/react'
import type { Route } from 'next'
import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import { fetchCredentials } from '@/lib/api/settings'
import { enterVariants, staggerContainer } from '@/lib/motion'

const NS = 'overview.empty'

/**
 * 概览空状态（第二版）：还没有研究时。上面是「开始使用」清单，下面用虚线框预告会统计什么。
 *
 * 设计稿：`docs/design/proposals/empty-states.html` 的「概览：还没有研究」。
 * 清单三项的完成判定都是现成接口；示意图形里不出现任何像真数据的数字。
 */
export interface OverviewEmptyProps {
  /** 资料库里的资料数。 */
  sourceTotal: number
}

interface Step {
  title: string
  done: boolean
  note: string | null
  action: ReactNode
}

/** 清单里的按钮比页面上的胶囊按钮矮一档（画板 30px），单独写一份，不靠覆盖类名。 */
const ACTION =
  'inline-flex h-[30px] shrink-0 items-center rounded-pill bg-btn-primary px-3 text-[13px] font-medium text-btn-primary-text no-underline shadow-btn-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence'
/** 标题取 `overview.tiles.<key>`，说明取 `overview.empty.preview.<key>`。 */
const PREVIEW_TILES = ['count', 'avgDuration', 'tokens', 'citations'] as const
const DASHED = 'rounded-card border-[1.5px] border-dashed border-strong px-4 pt-3.5 pb-4'

type EmptyT = ReturnType<typeof useTranslations<'overview.empty'>>

export function OverviewEmpty({ sourceTotal }: OverviewEmptyProps) {
  const t = useTranslations(NS)
  const tTiles = useTranslations('overview.tiles')
  const modelReady = useModelReady()
  const steps = stepsOf(t, modelReady, sourceTotal)

  return (
    <m.div variants={staggerContainer} initial="hidden" animate="visible">
      <m.section
        variants={enterVariants}
        aria-labelledby="overview-empty-title"
        className="grid grid-cols-[minmax(0,1fr)_420px] items-center gap-7 rounded-2xl bg-[linear-gradient(135deg,var(--bg-surface),var(--bg-subtle))] px-7 py-[26px] shadow-[0_0_0_0.5px_var(--ring)]"
      >
        <div>
          <h1 id="overview-empty-title" className="m-0 text-[22px] leading-[30px] font-semibold tracking-[-0.01em] text-title">
            {t('title')}
          </h1>
          <p className="mt-2 mb-0 max-w-[400px] text-[14px] leading-[22px] text-body-secondary">
            {t('subtitle')}
          </p>
        </div>
        <Checklist steps={steps} />
      </m.section>

      <m.div variants={enterVariants}>
        <h2 className="mt-6 mb-2.5 text-[13px] font-medium text-body-tertiary">{t('previewHeading')}</h2>
        <div className="grid grid-cols-4 gap-3.5">
          {PREVIEW_TILES.map((tile) => (
            <div key={tile} className={DASHED}>
              <h3 className="m-0 text-[12.5px] font-medium text-body-secondary">{tTiles(tile)}</h3>
              <p aria-hidden="true" className="mt-1.5 mb-0 text-[28px] leading-[34px] font-semibold text-disabled">
                —
              </p>
              <p className="mt-1 mb-0 text-[12px] text-body-tertiary">{t(`preview.${tile}`)}</p>
            </div>
          ))}
        </div>
        <PreviewCharts />
      </m.div>
    </m.div>
  )
}

/** 凭据里的 Anthropic 密钥配了没有。null = 还在查；查不到按「没配」算，不影响整页。 */
function useModelReady(): boolean | null {
  const [ready, setReady] = useState<boolean | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      try {
        // 响应里带密钥明文，这里只留一个布尔值。
        const credentials = await fetchCredentials(controller.signal)
        if (!controller.signal.aborted) setReady(credentials.anthropic_api_key.configured)
      } catch {
        // 设计定的口径：凭据接口失败时这一项按「未完成」显示。
        if (!controller.signal.aborted) setReady(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [])
  return ready
}

/** 清单三项。这一屏只在没有研究时出现，所以第三项一定未完成。 */
function stepsOf(t: EmptyT, modelReady: boolean | null, sourceTotal: number): Step[] {
  const hasSources = sourceTotal > 0
  return [
    {
      title: t('model'),
      done: modelReady === true,
      note: modelReady === true ? t('modelDone') : null,
      action: modelReady === false ? <ActionLink href="/settings">{t('goSettings')}</ActionLink> : null,
    },
    {
      title: t('upload'),
      done: hasSources,
      note: hasSources ? t('uploadDone', { count: sourceTotal }) : null,
      action: hasSources ? (
        <Link href={'/library' as Route} className="text-[12px] text-body-secondary">
          {t('uploadMore')}
        </Link>
      ) : (
        <ActionLink href="/library">{t('goUpload')}</ActionLink>
      ),
    },
    {
      title: t('firstRun'),
      done: false,
      note: t('firstRunNote'),
      action: <ActionLink href="/explore">{t('startResearch')}</ActionLink>,
    },
  ]
}

function ActionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href as Route} className={ACTION}>
      {children}
    </Link>
  )
}

function Checklist({ steps }: { steps: readonly Step[] }) {
  const t = useTranslations(NS)
  return (
    <div className="rounded-card bg-surface p-3 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-hover)]">
      <div className="flex items-baseline px-1.5 pt-0.5 pb-2 text-[13px]">
        <h2 className="m-0 text-[13px] font-semibold text-title">{t('checklistTitle')}</h2>
        <span className="ml-auto text-[12px] text-body-tertiary tabular-nums">
          {t('progress', { done: steps.filter((s) => s.done).length, total: steps.length })}
        </span>
      </div>
      <ol className="m-0 list-none p-0">
        {steps.map((step, i) => (
          <li key={step.title} className="flex items-center gap-2.5 border-t-[0.5px] border-divider px-1.5 py-[9px]">
            <StepMark done={step.done} number={i + 1} />
            <div className="min-w-0">
              <p className={`m-0 text-[13px] ${step.done ? 'font-medium text-body-secondary' : 'font-semibold text-title'}`}>
                {step.title}
                {step.done ? <span className="sr-only">{t('doneSr')}</span> : null}
              </p>
              {step.note ? <p className="mt-px mb-0 text-[12px] text-body-tertiary">{step.note}</p> : null}
            </div>
            <div className="ml-auto shrink-0">{step.action}</div>
          </li>
        ))}
      </ol>
    </div>
  )
}

function StepMark({ done, number }: { done: boolean; number: number }) {
  if (done) {
    return (
      <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-evidence text-white">
        <Check size={11} strokeWidth={3} />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[12px] font-semibold text-body-secondary shadow-[inset_0_0_0_1.5px_var(--border-strong)]"
    >
      {number}
    </span>
  )
}

const EXAMPLE_BARS = [30, 55, 20, 70, 45, 85, 35, 60, 25, 75, 50, 90, 40, 65]
const EXAMPLE_RANKS = [88, 64, 46, 30]

function PreviewCharts() {
  const t = useTranslations('overview')
  return (
    <div className="mt-3.5 grid grid-cols-2 gap-3.5">
      <ExampleCard title={t('charts.runsTitle')}>
        <div aria-hidden="true" className="flex flex-1 items-end justify-around gap-1.5">
          {EXAMPLE_BARS.map((height) => (
            <span key={height} className="max-w-4 flex-1 rounded bg-muted" style={{ height: `${height}%` }} />
          ))}
        </div>
      </ExampleCard>
      <ExampleCard title={t('dashboard.topSources')}>
        <div aria-hidden="true" className="mt-2 flex flex-col gap-3.5">
          {EXAMPLE_RANKS.map((width) => (
            <div key={width} className="grid grid-cols-[110px_1fr] items-center gap-3">
              <span className="h-2 rounded bg-muted" />
              <span className="h-2 rounded bg-muted" style={{ width: `${width}%` }} />
            </div>
          ))}
        </div>
      </ExampleCard>
    </div>
  )
}

function ExampleCard({ title, children }: { title: string; children: ReactNode }) {
  const t = useTranslations(NS)
  return (
    <section aria-label={t('exampleLabel', { title })} className={`${DASHED} relative flex h-[200px] flex-col`}>
      <h3 className="mt-0 mb-2.5 text-[13px] font-medium text-body-secondary">{title}</h3>
      {children}
      <span className="absolute top-3 right-3.5 rounded-md bg-muted px-[7px] text-[12px] leading-5 text-body-tertiary">
        {t('example')}
      </span>
    </section>
  )
}
