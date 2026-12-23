'use client'

/**
 * 报告详情页 —— `/report/[id]`。
 *
 * 设计稿没有单独画「报告页」：研究完成后的研究页就是读报告的地方
 * （`docs/design/handoff/screens/research/ResearchDone.dc.html`）。这页按那张
 * 画板还原，正文 / 角标 / 来源卡 / 来源清单直接复用研究页的组件。
 *
 * 后端 `GET /api/v1/reports/{id}` 只有 `question` / `content` / `citations` 与
 * 收尾统计，所以画板里这几样不画：
 * - 进度卡：历史报告没有五个步骤的现场，只留一行完成时间与用时；
 * - 「N 处引用里 N 处找到原文支持」与「N 处存疑」的摘要行：暂未做（结论已落库，BE-20；角标上的存疑照常标）。
 *
 * 底部追问框读报告时收成小胶囊，见 `explore/components/CollapsibleComposer`。
 */

import { useRouter } from 'next/navigation'
import { use, useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { ReportFeedback } from '@/components/argus/FeedbackButtons'
import { Toolbar } from '@/components/shell/Toolbar'
import {
  fetchReport,
  fixReportDoubt,
  type ReportCitationV,
  type ReportDetailV,
} from '@/lib/api/reports'
import type { ReferenceV } from '@/lib/api/sse'
import { fetchChunks } from '@/lib/api/sources'
import { formatClockLoose, formatYearMonthDay } from '@/lib/format/date'
import type { Locale } from '@/lib/i18n/config'

import { CollapsibleComposer } from '../../explore/components/CollapsibleComposer'
import { ReportBody, type ReportCitation } from '../../explore/components/ReportBody'
import { buildDoubtMap } from '../../explore/doubts'
import { SourceList } from '../../explore/components/SourceList'
import { slashCommands, type SlashCommand } from '../../explore/constants'
import { formatDuration } from '../../explore/formatElapsed'

import { ReportSkeleton } from './components/ReportSkeleton'

/**
 * 加载结果 + 它属于哪个 id。加载中从 `loadedFor !== reportId` 推导，
 * 不在 effect 里 set 一个 loading 态（会触发级联渲染）；切换 id 时也不会
 * 闪出上一篇的内容。
 */
type LoadResult =
  | { kind: 'error'; message: string; loadedFor: number }
  | { kind: 'ready'; report: ReportDetailV; loadedFor: number }


export default function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  // Next 16 的 params 是 Promise；Client Component 用 `use()` 同步解包。
  const { id } = use(params)
  const reportId = Number(id)
  const idValid = Number.isInteger(reportId) && reportId > 0
  const t = useTranslations('research.reportPage')

  const [result, setResult] = useState<LoadResult | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    // 切 id 时旧请求已被 abort，但 abort 与响应到达可能交错——再用标记兜一层。
    let cancelled = false
    const load = async () => {
      try {
        const report = await fetchReport(reportId, controller.signal)
        if (cancelled) return
        setResult({ kind: 'ready', report, loadedFor: reportId })
      } catch (err) {
        if (cancelled) return
        setResult({
          kind: 'error',
          // 空串 = 没有具体原因，渲染时补兜底文案（effect 不依赖 t，切语言不重拉）。
          message: err instanceof Error ? err.message : '',
          loadedFor: reportId,
        })
      }
    }
    if (idValid) void load()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [reportId, idValid])

  if (!idValid) return <PageState title={t('title')} text={t('invalidId')} alert />
  if (!result || result.loadedFor !== reportId) return <ReportSkeleton />

  if (result.kind === 'error') {
    return <PageState title={t('title')} text={t('loadFailed', { message: result.message || t('loadFailedFallback') })} alert />
  }
  // 修正存疑（BE-22）后换掉正文与结论。只改**同一篇**：请求在飞时用户可能已经换了报告。
  const replaceReport = (next: ReportDetailV) =>
    setResult((prev) =>
      prev?.kind === 'ready' && prev.report.id === next.id ? { ...prev, report: next } : prev,
    )
  return <ReportView report={result.report} onReportChange={replaceReport} />
}

function ReportView({
  report,
  onReportChange,
}: {
  report: ReportDetailV
  onReportChange: (next: ReportDetailV) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const t = useTranslations('research.reportPage')
  const locale = useLocale()
  const [promptValue, setPromptValue] = useState('')
  const [copied, setCopied] = useState(false)
  const { bodies, loading, prefetch } = useChunkBodies()

  const references = report.citations.map(toReference)
  // 落库的校验结论（BE-20）。没存过（旧报告）就是空表——不标存疑，也不说「全部有据」。
  const doubtful = buildDoubtMap(report.faithfulness?.unsupported ?? [], async (footnote, variant) => {
    const result = await fixReportDoubt(report.id, footnote, variant)
    if (result.fixed) {
      onReportChange({ ...report, content: result.content, faithfulness: result.faithfulness })
    }
    return result
  })
  const citationMap = new Map<number, ReportCitation>(
    references.map((reference) => [
      reference.n,
      {
        reference,
        body: bodies[reference.chunk_id],
        loading: loading.has(reference.chunk_id),
        onHover: () => prefetch(reference),
      },
    ]),
  )

  // 追问是一次**新的研究**：带着原问题跳到 `/explore` 预填，不自动提交——
  // 自动提交等于替用户花掉一次模型调用。
  //
  // **问题文本照旧拼**（后端存的是完整 question 文本，界面展示、搜索、
  // 图谱标签都还在用它），但**归属靠 `parent` 参数**：研究页把它作为
  // `parent_report_id` 传给后端，多轮追问按 id 归组，不靠文本推测。
  const handleSubmit = (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return
    // 「追问：」是被解析的数据格式（lib/research/threads.ts 的 FOLLOW_UP_MARK），不随界面语言变。
    const next = `${report.question}\n\n追问：${trimmed}`
    router.push(`/explore?question=${encodeURIComponent(next)}&parent=${report.id}`)
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(report.content)
    } catch {
      // 剪贴板被浏览器拒绝（非安全上下文 / 权限）：按钮文字不变，用户会再试。
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div ref={scrollRef} className="flex h-full flex-col overflow-y-auto">
      <Toolbar title={report.title ?? report.question} />

      <div className="px-12 pt-4">
        <div className="mx-auto w-full max-w-[760px]">
          <h1 className="m-0 text-[26px] leading-9 font-semibold tracking-[-0.016em] text-title">
            {report.title ?? report.question}
          </h1>

          <div className="mt-[18px] flex items-center gap-3 text-[12.5px] text-body-secondary">
            <span>
              {t('completed', {
                date: formatDate(report.created_at, locale),
                duration: formatDuration(report.elapsed_ms, locale),
              })}
              {report.model ? t('writtenBy', { model: report.model }) : ''}
              {report.truncated ? t('truncated') : ''}
            </span>
            <span className="flex-1" />
            <button
              type="button"
              onClick={handleCopy}
              className="h-7 cursor-pointer rounded-pill bg-toolbar-pill px-3 text-[12.5px] text-control shadow-toolbar-pill transition-opacity hover:opacity-85"
            >
              {copied ? t('copied') : t('copyMarkdown')}
            </button>
          </div>

          <article className="relative mt-[26px]" aria-label={t('reportLabel')}>
            <ReportBody
              key={`body-${report.id}`}
              text={report.content}
              citations={citationMap}
              onSelectCitation={prefetch}
              doubtful={doubtful}
            />
            {/* 换一篇报告时重置选中态；BE-5 未就绪，暂不保存。 */}
            {/* 与上面的 ReportBody 是兄弟节点，key 要加前缀区分，否则同为 report.id 会冲突。 */}
            <ReportFeedback key={`feedback-${report.id}`} />
            <SourceList text={report.content} citations={references} doubtful={doubtful} />
          </article>
          {/* 报告末尾的哨兵：追问框据它判断用户是否读到底。 */}
          <div ref={bottomRef} aria-hidden="true" className="h-px" />
        </div>
      </div>

      <CollapsibleComposer
        value={promptValue}
        onChange={setPromptValue}
        onSubmit={handleSubmit}
        slashVisible={promptValue === '/'}
        slashCommands={slashCommands(locale)}
        onSlashSelect={(cmd: SlashCommand) => setPromptValue(`${cmd.template} `)}
        inputRef={inputRef}
        scrollRef={scrollRef}
        bottomRef={bottomRef}
      />
    </div>
  )
}

/** 出错：外壳不变，正文位置一行字。 */
function PageState({ title, text, alert = false }: { title: string; text: string; alert?: boolean }) {
  return (
    <div className="flex h-full flex-col">
      <Toolbar title={title} />
      <p
        role={alert ? 'alert' : undefined}
        className={`mx-auto mt-16 text-[13px] ${alert ? 'text-caution' : 'text-body-secondary'}`}
      >
        {text}
      </p>
    </div>
  )
}

/**
 * 悬停角标时拉原文，给来源卡显示带绿线的全文（角标自带的 excerpt 只有 120 字）。
 * 拉不到就退回 excerpt，不报错——来源卡照样显示出处。
 */
function useChunkBodies() {
  const [bodies, setBodies] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState<ReadonlySet<number>>(new Set())

  const prefetch = (reference: ReferenceV) => {
    const chunkId = reference.chunk_id
    if (bodies[chunkId] !== undefined || loading.has(chunkId)) return
    setLoading((prev) => new Set(prev).add(chunkId))
    const load = async () => {
      try {
        const chunks = await fetchChunks(reference.source_id)
        const chunk = chunks.find((c) => c.id === chunkId)
        if (chunk) setBodies((prev) => ({ ...prev, [chunkId]: chunk.content }))
      } catch {
        // 退回 excerpt，见函数注释。
      } finally {
        setLoading((prev) => {
          const next = new Set(prev)
          next.delete(chunkId)
          return next
        })
      }
    }
    void load()
  }

  return { bodies, loading, prefetch }
}

/** 报告引用 → 研究页组件认的引用表条目。历史报告没有召回方式（只在那次流里有意义）。 */
function toReference(citation: ReportCitationV): ReferenceV {
  return { ...citation, recall: '' }
}

/** ISO → `2026年11月28日 14:32`（本地时区）。非法时间戳原样返回。 */
function formatDate(iso: string, locale: Locale): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${formatYearMonthDay(d, locale)} ${formatClockLoose(d, locale)}`
}
