'use client'

import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'

import { IconSpan } from '@/components/common/IconSpan'
import { DURATION, EASE, collapseVariants, enterVariants, staggerContainer } from '@/lib/motion'

import { SourceIcon } from '../SourceIcon'

/**
 * 研究进度卡。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/components/CardV3.dc.html`。
 * 结构：标题行（整行可点，展开/收起）+ 展开区（左栏五步骤，右栏对照面板）。
 *
 * 五步骤用**动作命名**（拆解问题、检索资料、核对证据、撰写报告、校验引用），
 * 智能体名只出现在悬停提示里（设计规范 §研究页）。
 *
 * 动效：展开收起 0.24 秒，步骤入场错开约 50ms（设计规范 §动效）。
 *
 * 用 `m` 而不是 `motion`：配合 MotionProvider 的 LazyMotion，只加载
 * 用得上的动画能力，不带整套运行时。
 */

/** 步骤状态。 */
export type StepStatus = 'done' | 'active' | 'parallel' | 'pending'

export interface ProgressStep {
  /** 步骤名（动作名，不是智能体名）。 */
  label: string
  /** 智能体名——设计稿里只在悬停提示中出现。 */
  who?: string
  /** 右侧的耗时文案。空串 = 不显示。 */
  time?: string
  status: StepStatus
}

export interface ProgressCardProps {
  /** 进行中还是已完成。 */
  phase: 'running' | 'done'
  /** 五步骤。 */
  steps: ProgressStep[]
  /** 标题行的来源摘要（「已查阅 12 个来源」/「23 个来源」）。 */
  sourceText?: string
  /** 标题行的计时文案。 */
  timeText?: string
  /** 收起时显示的迷你进度条（每段的状态）。 */
  miniProgress?: StepStatus[]
  /** 收起时显示的进度文案（「核对证据，已开始撰写」）。 */
  miniText?: string
  /** 右侧对照面板的内容（由页面提供）。 */
  detail?: React.ReactNode
  /** 初始是否展开。 */
  defaultExpanded?: boolean
}

export function ProgressCard({
  phase,
  steps,
  sourceText,
  timeText,
  miniProgress,
  miniText,
  detail,
  defaultExpanded = true,
}: ProgressCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const running = phase === 'running'

  return (
    <section aria-label="研究进度" className="rounded-panel bg-glass p-1.5 shadow-glass">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex h-10 w-full items-center gap-2.5 rounded-[11px] bg-transparent px-2.5 text-left text-title"
      >
        {running ? <RunningBadge /> : <DoneBadge />}
        <span className="whitespace-nowrap text-[14px] font-semibold">
          {running ? '正在核对证据' : '研究完成'}
        </span>

        {sourceText ? <SourcePill text={sourceText} /> : null}
        {timeText ? <TimePill text={timeText} /> : null}

        {showMiniProgress(running, expanded, miniProgress) ? (
          <>
            <span aria-hidden="true" className="ml-1 flex items-center gap-[3px]">
              {miniProgress?.map((status, i) => (
                <MiniSegment key={i} status={status} />
              ))}
            </span>
            {miniText ? (
              <span className="whitespace-nowrap text-[12.5px] text-body-secondary">{miniText}</span>
            ) : null}
          </>
        ) : null}

        <span className="flex-1" />
        <span className="flex items-center gap-1 whitespace-nowrap text-[12.5px] text-body-secondary">
          {toggleText(running, expanded)}
          <IconSpan
            name="unfold_more"
            size={14}
            className={`transition-transform duration-200 ${expanded ? '' : 'rotate-180'}`}
          />
        </span>
      </button>

      <AnimatePresence initial={false}>
        {expanded ? (
          <m.div
            key="fold"
            variants={collapseVariants}
            initial="collapsed"
            animate="expanded"
            exit="collapsed"
            transition={{ duration: DURATION.fold, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="grid grid-cols-[168px_minmax(0,1fr)] gap-1.5 pt-0.5">
              <m.ol
                variants={staggerContainer}
                initial="hidden"
                animate="visible"
                className="flex list-none flex-col gap-px p-0.5"
              >
                {steps.map((step) => (
                  <m.li key={step.label} variants={enterVariants}>
                    <StepRow step={step} />
                  </m.li>
                ))}
              </m.ol>

              <m.div variants={enterVariants}>{detail}</m.div>
            </div>
          </m.div>
        ) : null}
      </AnimatePresence>
    </section>
  )
}

/** 迷你进度条只在「进行中 + 收起」时出现。 */
function showMiniProgress(
  running: boolean,
  expanded: boolean,
  miniProgress?: StepStatus[],
): boolean {
  return running && !expanded && miniProgress != null
}

function toggleText(running: boolean, expanded: boolean): string {
  if (running) return expanded ? '收起过程' : '展开过程'
  return expanded ? '收起' : '回看过程'
}

function RunningBadge() {
  return (
    <span
      aria-hidden="true"
      className="h-2 w-2 shrink-0 rounded-full bg-evidence shadow-[0_0_0_3px_var(--green-halo)]"
    />
  )
}

function DoneBadge() {
  return (
    <span
      aria-hidden="true"
      className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-evidence"
    >
      <IconSpan name="check" size={13} className="text-white" />
    </span>
  )
}

function SourcePill({ text }: { text: string }) {
  return (
    <span className="inline-flex h-[26px] items-center gap-[7px] rounded-pill bg-glass px-2.5 pl-1.5 text-[12.5px] text-body shadow-[0_0_0_0.5px_rgb(0_0_0/0.1),inset_0_1px_0_#fff]">
      <span aria-hidden="true" className="flex">
        <SourceIcon kind="github" size={17} />
      </span>
      {text}
    </span>
  )
}

function TimePill({ text }: { text: string }) {
  return (
    <span className="inline-flex h-[26px] items-center gap-[5px] rounded-pill bg-glass px-2.5 pl-2 text-[12.5px] text-body shadow-[0_0_0_0.5px_rgb(0_0_0/0.1),inset_0_1px_0_#fff]">
      <IconSpan name="timer" size={13} className="text-evidence" />
      {text}
    </span>
  )
}

function MiniSegment({ status }: { status: StepStatus }) {
  if (status === 'done') return <span className="h-1 w-4 rounded-full bg-evidence" />
  if (status === 'active' || status === 'parallel') {
    return <span className="h-1 w-4 rounded-full bg-evidence-process" />
  }
  return <span className="h-1 w-4 rounded-full bg-strong" />
}

function StepRow({ step }: { step: ProgressStep }) {
  return (
    <div
      className={`flex h-[30px] items-center gap-2 rounded-[10px] px-2.5 text-[13px] ${stepRowClass(step.status)}`}
    >
      <StepIndicator status={step.status} />
      <span className="flex-1 whitespace-nowrap">{step.label}</span>
      {step.who ? <span className="sr-only">由{step.who}负责</span> : null}
      {step.time ? <StepTime status={step.status} time={step.time} /> : null}
    </div>
  )
}

function stepRowClass(status: StepStatus): string {
  if (status === 'active') {
    return 'bg-glass font-semibold shadow-[0_0_0_0.5px_rgb(0_0_0/0.1),inset_0_1px_0_#fff]'
  }
  if (status === 'pending') return 'text-body-secondary'
  return 'font-medium'
}

function StepTime({ status, time }: { status: StepStatus; time: string }) {
  if (status === 'parallel') {
    return <span className="whitespace-nowrap text-[12px] font-medium text-evidence-text">{time}</span>
  }
  if (status === 'active') {
    return <span className="whitespace-nowrap font-semibold text-evidence">{time}</span>
  }
  return <span className="whitespace-nowrap text-[12px] text-body-secondary">{time}</span>
}

function StepIndicator({ status }: { status: StepStatus }) {
  if (status === 'done') {
    return (
      <span
        aria-hidden="true"
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-evidence-tint shadow-[inset_0_0_0_0.5px_rgb(8_135_90/0.28)]"
      >
        <IconSpan name="check" size={13} className="text-evidence" />
      </span>
    )
  }

  if (status === 'active') {
    return (
      <span
        aria-hidden="true"
        className="h-4 w-4 shrink-0 rounded-full border-2 border-evidence bg-white shadow-[0_0_0_3px_var(--green-halo)]"
      />
    )
  }

  if (status === 'parallel') {
    return (
      <span
        aria-hidden="true"
        className="h-4 w-4 shrink-0 rounded-full border-[1.5px] border-dashed border-evidence bg-evidence-tint"
      />
    )
  }

  return (
    <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full border-[1.5px] border-strong" />
  )
}
