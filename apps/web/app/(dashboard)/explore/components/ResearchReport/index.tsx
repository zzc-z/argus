'use client'

import Link from 'next/link'
import { useTranslations } from 'use-intl'

import { ReportFeedback } from '@/components/argus/FeedbackButtons'

import type { Citation } from '../../constants'
import { formatElapsed } from '../../formatElapsed'
import {
  FaithfulnessAbort,
  FaithfulnessPanel,
  FaithfulnessPending,
} from '../FaithfulnessPanel'
import { ReportBody, type DoubtInfo, type ReportCitation } from '../ReportBody'
import { SourceList } from '../SourceList'

/**
 * 报告区：引用核对结论 + 正文 + 回到底部 + 收尾统计。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/research/ResearchDone.dc.html`：
 * 顶部一行是「研究报告」+ 绿色标签「N 处引用里 N 处找到原文支持」+
 * 「N 处存疑」按钮；正文单栏；末尾是来源清单、收尾统计与「查看完整报告 ↗」。
 */

export interface ResearchReportProps {
  /** 引用校验的四态。 */
  faithfulness: FaithfulnessKind
  /** 校验结论的摘要行。null = 不显示（还没校验 / 被跳过）。 */
  faithfulnessSummary: { text: string; doubtfulCount: number } | null
  /** 存疑高亮是否展开。 */
  showDoubtful: boolean
  /** 错误信息。有值时「校验未完成」不显示（那一轮压根失败）。 */
  errorInfo: { code: string; message: string; retryable: boolean } | null
  /** 正文。 */
  streamedText: string
  /** 引用表 → 展示态。 */
  citationMap: Map<number, ReportCitation>
  /** 存疑角标编号 → 理由与条数。 */
  doubtful: ReadonlyMap<number, DoubtInfo>
  /** 存疑原句。 */
  doubtfulSentences: readonly string[]
  /** 运行态。 */
  runState: 'idle' | 'running' | 'completed'
  /** 收尾统计。 */
  summary: DoneSummary | null
  /** 「回到底部」是否暂停跟随。 */
  stickPaused: boolean
  onSelectCitation: (reference: Citation) => void
  onToggleDoubtful: () => void
  onScrollToBottom: () => void
}

/** 引用校验的四态。与 page.tsx 里的判别联合一致。 */
type FaithfulnessKind =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'done'; report: FaithfulnessReport }
  | { kind: 'abort' }

/** 校验结论。字段与后端 `FaithfulnessEventV` 一致。 */
interface FaithfulnessReport {
  checked: number
  supported: number
  unsupported: { footnote: number; variant: number; sentence: string; reason: string }[]
  missing: number[]
  skipped: boolean
  reason: string
}

/** 收尾统计。字段与后端 `DoneEventV` 一致。 */
interface DoneSummary {
  session_id: string
  elapsed_ms: number
  turns: number
  input_tokens: number
  output_tokens: number
  truncated: boolean
  /** 轮数用尽被强制收尾——正文完整，只是没继续检索。 */
  turn_limit_reached?: boolean
  report_id: number | null
}

/**
 * 收尾状态里「截断」那部分的文案。
 *
 * 两种状态分开说：
 * - ``truncated``：**正文**被截断了（用户看到的报告少了一截）
 * - ``turn_limit_reached``：轮数用尽被强制收尾——正文是**完整**的，
 *   只是没有继续检索
 *
 * 两者同时出现时只说前者：正文确实少了一截，那是更要紧的事。
 */
function truncationNote(
  summary: DoneSummary,
  t: (key: 'truncated' | 'turnLimitReached') => string,
): string {
  if (summary.truncated) return t('truncated')
  if (summary.turn_limit_reached) return t('turnLimitReached')
  return ''
}

export function ResearchReport({
  faithfulness,
  faithfulnessSummary,
  showDoubtful,
  errorInfo,
  streamedText,
  citationMap,
  doubtful,
  doubtfulSentences,
  runState,
  summary,
  stickPaused,
  onSelectCitation,
  onToggleDoubtful,
  onScrollToBottom,
}: ResearchReportProps) {
  const t = useTranslations('research.report')
  const reportId = summary?.report_id ?? null

  return (
    <article className="relative mt-6" aria-label={t('label')}>
      {/* 引用核对结论：绿色标签 + 「N 处存疑」按钮 */}
      {faithfulnessSummary ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[13px] font-semibold text-title">{t('label')}</span>
          <span className="inline-flex h-[26px] items-center gap-1.5 rounded-pill bg-evidence-tint pr-2.5 pl-1.5 text-[12.5px] font-medium text-evidence-text">
            <span
              aria-hidden="true"
              className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-evidence"
            >
              <span aria-hidden="true" className="text-[9px] leading-none text-white">
                ✓
              </span>
            </span>
            {faithfulnessSummary.text}
          </span>
          {faithfulnessSummary.doubtfulCount > 0 ? (
            <button
              type="button"
              aria-pressed={showDoubtful}
              onClick={onToggleDoubtful}
              className="inline-flex h-[26px] items-center gap-1 rounded-pill px-2.5 text-[12.5px] text-caution transition-colors hover:bg-caution-bg"
            >
              <span aria-hidden="true">⚠</span>
              {t('doubtful', { count: faithfulnessSummary.doubtfulCount })}
              {/* 画板的按钮带这句提示（ResearchDone.dc.html 的 doubtHint）：
                  告诉用户点了会发生什么。 */}
              <span className="font-normal text-body-secondary">
                {showDoubtful ? t('doubtShown') : t('doubtHint')}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      {faithfulness.kind === 'pending' ? <FaithfulnessPending /> : null}
      {/* 本轮压根失败时不显示「校验未完成」——那一轮没有报告、没有引用，
          「重试可得到结论」指向一个不存在的问题，而红色横幅已经说清了原因。 */}
      {faithfulness.kind === 'abort' && !errorInfo ? <FaithfulnessAbort /> : null}
      {faithfulness.kind === 'done' ? <FaithfulnessPanel report={faithfulness.report} /> : null}

      <ReportBody
        text={streamedText}
        citations={citationMap}
        onSelectCitation={onSelectCitation}
        doubtful={doubtful}
        doubtfulSentences={doubtfulSentences}
        streaming={runState === 'running'}
      />

      {/* 整份报告的点赞点踩：研究完成后才出现；BE-5 未就绪，暂不保存（组件里已写明）。 */}
      {runState === 'completed' && streamedText.length > 0 ? <ReportFeedback /> : null}

      {/* 用户上滚后暂停跟随，给一个回到底部的入口——主流项目
          （ChatGPT / Claude）的标准交互。没有它的话，被推走的
          正文就没有回去的路。 */}
      {stickPaused ? (
        <button
          type="button"
          onClick={onScrollToBottom}
          aria-label={t('scrollToBottom')}
          className="mt-3 flex h-8 w-8 items-center justify-center rounded-full bg-glass text-body shadow-glass"
        >
          <span aria-hidden="true" className="text-[15px] leading-none">
            ↓
          </span>
        </button>
      ) : null}

      {/* 来源清单：画板只在「研究完成」态画；进行中引用表还在增长，不渲染。 */}
      {runState === 'completed' ? (
        <SourceList
          text={streamedText}
          citations={Array.from(citationMap.values(), (c) => c.reference)}
          doubtful={doubtful}
          onSelectCitation={onSelectCitation}
        />
      ) : null}

      {/* 收尾统计 */}
      {summary ? (
        <p className="mt-6 mb-0 text-[12.5px] text-body-secondary">
          {t('summary', {
            session: summary.session_id.slice(0, 8),
            turns: summary.turns,
            elapsed: formatElapsed(summary.elapsed_ms),
            input: summary.input_tokens,
            output: summary.output_tokens,
          })}
          {truncationNote(summary, t)}
          {reportId != null ? (
            <>
              {' · '}
              <Link
                href={`/report/${reportId}`}
                className="text-title no-underline hover:underline"
              >
                {t('viewFull')}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
    </article>
  )
}
