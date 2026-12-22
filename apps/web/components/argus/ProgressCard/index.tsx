'use client'

import { m } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import { enterVariants, staggerContainer } from '@/lib/motion'

import { SourceIcon, type SourceIconProps } from '../SourceIcon'

/**
 * 研究进度卡。
 *
 * 逐项照设计稿 `docs/design/handoff/components/CardV3.dc.html`（暗色对照
 * `dark/CardV3Dark.dc.html`）：半透明灰玻璃卡（16px 圆角、6px 内边距）；
 * 40px 标题行整行可点；展开区左栏 168px 五步骤、右栏由页面提供。
 *
 * 五步骤用**动作命名**，智能体名只放在悬停提示里（设计规范 §研究页）。
 *
 * 折叠照画板的做法：grid 行高 0fr ↔ 1fr + 透明度，0.24 秒（--dur-fold）。
 * 步骤入场错开 50ms（MotionProvider 的 reducedMotion="user" 会在系统开启
 * 「减少动态效果」时跳过）。
 */

/**
 * 步骤状态。
 *
 * `failed`：后端把节点标成 failed（`app/services/agent_nodes.py:164` 的
 * `lifecycle="failed"`）。它与 `pending` 是两回事——pending 是「还没开始」，
 * failed 是「跑了但崩了」。合成 pending 会让用户以为还在排队。
 */
export type StepStatus = 'done' | 'active' | 'parallel' | 'pending' | 'failed'

export interface ProgressStep {
  /** 步骤名（动作名，不是智能体名）。 */
  label: string
  /** 智能体名——只在悬停提示中出现。 */
  who?: string
  /** 右侧的耗时文案。空串 = 不显示。 */
  time?: string
  status: StepStatus
}

/** 来源胶囊里叠放的一个小图标。 */
export interface ProgressSource extends Pick<SourceIconProps, 'kind' | 'sourceType'> {
  key: string
}

export interface ProgressCardProps {
  /** 进行中、已完成，还是中途失败。 */
  phase: 'running' | 'done' | 'failed'
  /** 进行中时标题行的文字（「正在核对证据」）。不给就用画板的默认文案。 */
  title?: string
  /** 五步骤。 */
  steps: ProgressStep[]
  /** 来源胶囊的文字（「已查阅 12 个来源」/「23 个来源」）。空 = 不显示胶囊。 */
  sourceText?: string
  /** 来源胶囊里叠放的小图标，最多画 4 个。 */
  sources?: ProgressSource[]
  /** 计时胶囊的文字。空 = 不显示。 */
  timeText?: string
  /** 收起时显示的迷你进度条（每段的状态）。 */
  miniProgress?: StepStatus[]
  /** 收起时显示的进度文案。 */
  miniText?: string
  /** 右栏内容（由页面提供）。 */
  detail?: ReactNode
  /** 初始是否展开。 */
  defaultExpanded?: boolean
}

const PROGRESS_NS = 'argus.progress'

const NO_SOURCES: ProgressSource[] = []

export function ProgressCard({
  phase,
  title,
  steps,
  sourceText,
  sources = NO_SOURCES,
  timeText,
  miniProgress,
  miniText,
  detail,
  defaultExpanded = true,
}: ProgressCardProps) {
  const t = useTranslations(PROGRESS_NS)
  const [expanded, setExpanded] = useState(defaultExpanded)
  const running = phase === 'running'
  const showMini = running && !expanded && miniProgress != null

  return (
    <section
      aria-label={t('ariaLabel')}
      className="rounded-panel bg-card p-1.5 text-title shadow-card backdrop-blur-[24px] backdrop-saturate-[1.6]"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex h-10 w-full items-center gap-2.5 rounded-[11px] bg-transparent pr-2 pl-2.5 text-left text-title"
      >
        {BADGE[phase]}
        <span className="text-[14px] font-semibold whitespace-nowrap">
          {running ? (title ?? t('checking')) : t(phase)}
        </span>

        {sourceText ? <SourcePill text={sourceText} sources={sources} /> : null}
        {timeText ? <TimePill text={timeText} /> : null}

        {showMini ? <MiniProgress segments={miniProgress} text={miniText} /> : null}

        <span className="flex-1" />
        <span className="flex items-center gap-1 text-[12.5px] whitespace-nowrap text-body-secondary">
          {t(toggleKey(running, expanded))}
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={`transition-transform duration-(--dur-fold) ease-(--ease-out) ${expanded ? '' : 'rotate-180'}`}
          >
            <path d="m6 15 6-6 6 6" />
          </svg>
        </span>
      </button>

      {/* 折叠区：画板用 grid 行高 0fr ↔ 1fr + 透明度过渡，内容不卸载。
          收起时 inert：看不见的步骤与右栏不能被 Tab 到。 */}
      <div
        inert={!expanded}
        className={`grid transition-[grid-template-rows,opacity] duration-(--dur-fold) ease-(--ease-out) ${
          expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="grid grid-cols-[168px_minmax(0,1fr)] gap-1.5 pt-0.5">
            <m.ol
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
              className="m-0 flex list-none flex-col gap-px px-0 py-0.5"
            >
              {steps.map((step) => (
                <m.li key={step.label} variants={enterVariants}>
                  <StepRow step={step} />
                </m.li>
              ))}
            </m.ol>
            <m.div variants={enterVariants} initial="hidden" animate="visible">
              {detail}
            </m.div>
          </div>
        </div>
      </div>
    </section>
  )
}

type ToggleKey = 'collapseProcess' | 'expandProcess' | 'collapse' | 'review'

function toggleKey(running: boolean, expanded: boolean): ToggleKey {
  if (running) return expanded ? 'collapseProcess' : 'expandProcess'
  return expanded ? 'collapse' : 'review'
}

/** 勾（画板原样 path）。 */
function Check({ size, strokeWidth, className }: { size: number; strokeWidth: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m5 12 5 5L20 7" />
    </svg>
  )
}

/** 叉：失败的步骤与失败的整轮研究共用。 */
function Cross({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  )
}

function RunningBadge() {
  return <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-evidence shadow-[0_0_0_3px_var(--green-halo)]" />
}

function DoneBadge() {
  return (
    // 标题行紧跟着「研究完成」四个字，图形本身对读屏是冗余的。
    <span
      aria-hidden="true"
      className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-evidence text-white shadow-badge"
    >
      <Check size={10} strokeWidth={3.4} />
    </span>
  )
}

function FailedBadge() {
  return (
    <span
      aria-hidden="true"
      className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-caution-bg text-caution"
    >
      <Cross size={10} />
    </span>
  )
}

const BADGE = { running: <RunningBadge />, done: <DoneBadge />, failed: <FailedBadge /> }

/** 胶囊外壳（来源 / 计时共用）：26px 高、82% 白底、发丝外圈 + 顶部高光。 */
const PILL = 'inline-flex h-[26px] items-center rounded-pill bg-chip text-[12.5px] whitespace-nowrap text-control shadow-chip'

function SourcePill({ text, sources }: { text: string; sources: ProgressSource[] }) {
  const shown = sources.slice(0, 4)
  return (
    <span className={`${PILL} gap-[7px] pr-2.5 ${shown.length > 0 ? 'pl-[5px]' : 'pl-2.5'}`}>
      {shown.length > 0 ? (
        <span aria-hidden="true" className="flex">
          {shown.map((s, i) => (
            // 后一个压前一个：画板里第二个起左移 3–4px，纸张图标窄一点移 3px。
            <span key={s.key} className={OVERLAP[Math.min(i, 1)]}>
              <SourceIcon kind={s.kind} sourceType={s.sourceType} size={17} ringed />
            </span>
          ))}
        </span>
      ) : null}
      {text}
    </span>
  )
}

/** 叠放偏移：第一个不偏移，其后每个左移 4px（画板值）。 */
const OVERLAP = ['relative', 'relative -ml-1'] as const

function TimePill({ text }: { text: string }) {
  return (
    <span className={`${PILL} gap-[5px] pr-2.5 pl-2`}>
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
        className="text-evidence"
      >
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2 2M9 2h6" />
      </svg>
      {text}
    </span>
  )
}

/** 迷你进度条每段的颜色。画板里「同时进行」那段是半满（浅绿一半 + 灰一半）。 */
const SEGMENT: Record<StepStatus, string> = {
  done: 'bg-evidence',
  active: 'bg-evidence-process',
  parallel: 'bg-[linear-gradient(90deg,var(--green-process)_50%,var(--progress-pending)_50%)]',
  pending: 'bg-progress-pending',
  failed: 'bg-caution',
}

function MiniProgress({ segments, text }: { segments: StepStatus[]; text?: string }) {
  const t = useTranslations(PROGRESS_NS)
  const doneCount = segments.filter((s) => s === 'done').length
  const keys = segments.map((s, i) => `${i}-${s}`)
  return (
    <>
      <span className="sr-only">{t('stepOf', { current: Math.min(doneCount + 1, segments.length), total: segments.length })}</span>
      <span aria-hidden="true" className="ml-1 flex items-center gap-[3px]">
        {segments.map((status, i) => (
          <span key={keys[i]} className={`h-1 w-4 rounded-[2px] ${SEGMENT[status]}`} />
        ))}
      </span>
      {text ? <span className="text-[12.5px] whitespace-nowrap text-body-secondary">{text}</span> : null}
    </>
  )
}

/** 步骤行：30px 高、10px 圆角；当前步骤 88% 白底 + 发丝外圈 + 600 字重。 */
const ROW_BY_STATUS: Record<StepStatus, string> = {
  active: 'bg-step-active font-semibold shadow-chip',
  done: 'font-medium',
  parallel: 'font-medium',
  pending: 'text-quiet',
  failed: 'font-medium text-caution',
}

/** 耗时文字：当前步骤绿色加粗，「同时进行」深绿，其余次级灰。 */
const TIME_BY_STATUS: Record<StepStatus, string> = {
  active: 'text-[12px] font-semibold text-evidence',
  parallel: 'text-[12px] font-medium text-evidence-text',
  done: 'text-[12px] text-body-secondary',
  pending: 'text-[12px] text-body-secondary',
  failed: 'text-[12px] text-caution',
}

function StepRow({ step }: { step: ProgressStep }) {
  const t = useTranslations(PROGRESS_NS)
  return (
    <div
      className={`group relative flex h-[30px] items-center gap-[9px] rounded-row px-2.5 text-[13px] ${ROW_BY_STATUS[step.status]}`}
    >
      <StepIndicator status={step.status} />
      <span className="flex-1 whitespace-nowrap">{step.label}</span>
      {/* 画板用 title 做悬停提示（「负责：Supervisor」）；门禁不许用 title 属性，
          改成纯 CSS 提示：悬停才显示（opacity 不影响读屏，始终能读到）。
          放在行右侧而不是下方：折叠区 overflow-hidden，放下方会裁掉最后一行的提示。 */}
      {step.who ? (
        <span className="pointer-events-none absolute top-1/2 left-full z-20 ml-2 -translate-y-1/2 rounded-[6px] bg-btn-primary px-2 py-1 text-[12px] font-normal whitespace-nowrap text-btn-primary-text opacity-0 transition-opacity duration-(--dur-hover) group-hover:opacity-100">
          {t('owner', { who: step.who })}
        </span>
      ) : null}
      {step.time ? <span className={`whitespace-nowrap ${TIME_BY_STATUS[step.status]}`}>{step.time}</span> : null}
    </div>
  )
}

const INDICATOR_SHAPE: Record<StepStatus, string> = {
  done: 'flex items-center justify-center bg-evidence-tint text-evidence shadow-[inset_0_0_0_0.5px_rgb(8_135_90/0.28)]',
  active: 'border-2 border-evidence bg-surface shadow-[0_0_0_3px_var(--green-halo)]',
  parallel: 'border-[1.5px] border-dashed border-evidence bg-evidence-tint',
  pending: 'border-[1.5px] border-strong',
  failed: 'flex items-center justify-center bg-caution-bg text-caution',
}

function StepIndicator({ status }: { status: StepStatus }) {
  const t = useTranslations('argus.progress.status')
  return (
    <>
      <span aria-hidden="true" className={`h-4 w-4 shrink-0 rounded-full ${INDICATOR_SHAPE[status]}`}>
        {status === 'done' ? <Check size={9} strokeWidth={3.4} /> : null}
        {status === 'failed' ? (
          <Cross size={9} />
        ) : null}
      </span>
      <span className="sr-only">{t(status)}</span>
    </>
  )
}
