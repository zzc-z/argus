'use client'

import { useRef, type RefObject } from 'react'
import { useTranslations } from 'use-intl'

import { ProgressCard, type ProgressStep } from '@/components/argus/ProgressCard'
import { Toolbar } from '@/components/shell'

import type { AgentNode, Citation, SlashCommand, ToolCall } from '../../constants'
import { toProgressSources } from '../../sources'
import { CollapsibleComposer } from '../CollapsibleComposer'
import type { DoubtInfo, ReportCitation } from '../ReportBody'
import { ResearchActions } from '../ResearchActions'
import { ResearchDetail } from '../ResearchDetail'
import { ResearchEmpty, type ResearchTemplate } from '../ResearchEmpty'
import { ResearchReport } from '../ResearchReport'

/**
 * 研究页的渲染层。
 *
 * 从 `page.tsx` 拆出来——`page.tsx` 里全是 SSE 事件处理与状态机，
 * 渲染层混在里面会让那个文件既长又难读（lint 的复杂度与组件长度两条
 * 规则都会报）。
 *
 * ## 三种状态
 *
 * - 空态：还没提问过 → 居中的大输入框 + 模板卡（`ResearchEmpty`）
 * - 进行中 / 已完成：工具栏 + 问题 + 进度卡 + 报告 + 底部输入框
 *
 * 「进行中」与「已完成」共用一套布局，差别只在进度卡的 phase 与收尾统计。
 */

/** 引用校验的四态。与 page.tsx 里的判别联合一致。 */
export type FaithfulnessKind =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'done'; report: FaithfulnessReport }
  | { kind: 'abort' }

/** 校验结论。字段与后端 `FaithfulnessEventV` 一致。 */
export interface FaithfulnessReport {
  checked: number
  supported: number
  unsupported: { footnote: number; variant: number; sentence: string; reason: string }[]
  missing: number[]
  skipped: boolean
  reason: string
}

/** 收尾统计。字段与后端 `DoneEventV` 一致。 */
export interface DoneSummary {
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

export interface ResearchViewProps {
  /** 当前问题。空串 = 还没提问。 */
  question: string
  /** 运行态。 */
  runState: 'idle' | 'running' | 'completed'
  /** 五步骤。 */
  steps: ProgressStep[]
  /** 收起时显示的迷你进度条（每段的状态）。 */
  miniProgress: ProgressStep['status'][]
  /** 收起时显示的进度文案。 */
  miniText: string
  /** 进行中标题行的文字（「正在检索资料」）。 */
  runningTitle: string
  /** 标题行的来源摘要。空串 = 不显示。 */
  sourceText: string
  /** 标题行的计时文案。 */
  timeText?: string
  /** 进度卡右栏用的数据。 */
  nodes: AgentNode[]
  toolCalls: ToolCall[]
  citations: Citation[]
  /** 错误横幅。 */
  errorInfo: { code: string; message: string; retryable: boolean } | null
  /** 模型的思考摘要（按轮分组）。画板 CardV3 的「正在想」那一行。 */
  thinking: Map<number, string>
  /** 引用核对结论。 */
  faithfulness: FaithfulnessKind
  /** 存疑角标编号 → 理由与条数。 */
  doubtful: ReadonlyMap<number, DoubtInfo>
  /** 存疑原句。 */
  doubtfulSentences: readonly string[]
  /** 存疑高亮是否展开（「N 处存疑」按钮的 aria-pressed）。 */
  showDoubtful: boolean
  /** 引用表 → 展示态。 */
  citationMap: Map<number, ReportCitation>
  /** 正文。 */
  streamedText: string
  /** 收尾统计。 */
  summary: DoneSummary | null
  /** 引用核对摘要行。 */
  faithfulnessSummary: { text: string; doubtfulCount: number } | null
  /** 输入框的值。 */
  promptValue: string
  /** 「/」命令弹层是否显示。 */
  slashVisible: boolean
  /** 斜杠命令表。 */
  slashCommands: SlashCommand[]
  /** 模板卡。 */
  templates: ResearchTemplate[]
  /** 上次研究的问题。 */
  lastQuestion?: string
  /** 上次研究的完整记录（恢复条用）。 */
  lastRun: LastRunLike | null
  /** 「回到底部」是否暂停跟随。 */
  stickPaused: boolean
  /** 当前有没有一轮（决定「新建会话」是否显示）。 */
  hasRun: boolean
  /** 滚动容器。 */
  scrollRef: RefObject<HTMLDivElement | null>
  /** 输入框 ref。 */
  promptInputRef: RefObject<HTMLInputElement | null>
  onPromptChange: (value: string) => void
  onPromptSubmit: (value: string) => void
  onSlashSelect: (cmd: SlashCommand) => void
  onSelectCitation: (reference: Citation) => void
  onToggleDoubtful: () => void
  onScrollToBottom: () => void
  onNewSession: () => void
  onToggleInspector: () => void
  /** 停止当前这一轮。 */
  onStop?: () => void
  /** 检查器抽屉是否展开（操作行按钮的 aria-pressed）。 */
  inspectorOpen: boolean
}

/** 「上次研究」的记录。字段与 `lastRun.ts` 的 `LastRun` 一致。 */
export interface LastRunLike {
  reportId: number
  question: string
  sessionId: string
  savedAt: string
}

export function ResearchView(props: ResearchViewProps) {
  const {
    question,
    runState,
    steps,
    miniProgress,
    miniText,
    runningTitle,
    sourceText,
    timeText,
    nodes,
    toolCalls,
    citations,
    errorInfo,
    thinking,
    faithfulness,
    doubtful,
    doubtfulSentences,
    showDoubtful,
    citationMap,
    streamedText,
    summary,
    faithfulnessSummary,
    promptValue,
    slashVisible,
    slashCommands,
    templates,
    lastQuestion,
    lastRun,
    stickPaused,
    hasRun,
    scrollRef,
    promptInputRef,
    onPromptChange,
    onPromptSubmit,
    onSlashSelect,
    onSelectCitation,
    onToggleDoubtful,
    onScrollToBottom,
    onNewSession,
    onToggleInspector,
    onStop,
    inspectorOpen,
  } = props
  const t = useTranslations('research.view')

  // ── 局部别名：JSX 里的名字与 prop 名不完全一致（历史原因）──
  // 空态：这一轮还没开始（没在跑、没正文、没收尾统计）。
  //
  // **不看 lastRun**：「上次研究」由空状态里那行链接承担（设计稿
  // ResearchEmpty.dc.html）。早先这里多了 `!lastRun`，结果只要跑过一次
  // 研究，/explore 就再也进不了空状态，而是显示一张五步全灰、标题却写着
  // 「研究完成」的进度卡。
  const isBlank = runState === 'idle' && streamedText === '' && !summary
  const handlePromptSubmit = onPromptSubmit
  const setPromptValue = onPromptChange
  const bottomRef = useRef<HTMLDivElement>(null)
  const handleSelectCitation = onSelectCitation

  // 「定位存疑句子」：存疑高亮只在打开时才渲染，先打开再滚。点击是离散
  // 事件，React 在事件末尾同步提交，下一个宏任务里高亮已经在 DOM 上。
  const locateDoubts = () => {
    if (!showDoubtful) onToggleDoubtful()
    setTimeout(() => {
      scrollRef.current
        ?.querySelector('[data-doubtful-sentence]')
        ?.scrollIntoView({ block: 'center' })
    }, 0)
  }

  return (
    // **本页自己滚**（AppShell 的面板是外层容器，够不到它的 ref）。
    // 贴底跟随的 hook 需要一个可指向的滚动容器，所以这里给根 div 一个
    // overflow-y-auto——内容短时不会滚，长时面板内滚。
    <div ref={scrollRef} className="flex h-full flex-col overflow-y-auto">
      <Toolbar
        title={question || t('newResearch')}
        chevron={Boolean(question)}
        // 分享：后端没有分享功能，**不显示**。设计稿画了这个按钮，
        // 但画出来点不动比不画更糟。
        share={false}
      />

      {/* 操作行 */}
      {isBlank ? null : (
        <ResearchActions
          hasRun={hasRun}
          inspectorOpen={inspectorOpen}
          onNewSession={onNewSession}
          onToggleInspector={onToggleInspector}
        />
      )}

      {isBlank ? (
        <ResearchEmpty
          templates={templates}
          lastQuestion={lastQuestion}
          lastReportId={lastRun?.reportId}
          value={promptValue}
          onChange={setPromptValue}
          onSubmit={handlePromptSubmit}
          onOpenTemplates={() => setPromptValue('/')}
          slashCommands={slashCommands}
          onSlashSelect={onSlashSelect}
        />
      ) : (
        <>
          <div className="px-12 pt-4">
            <div className="mx-auto w-full max-w-[760px]">
              {/* 问题标题 */}
              {question ? (
                <h1 className="m-0 text-[26px] leading-9 font-semibold tracking-[-0.016em] text-title">
                  {question}
                </h1>
              ) : null}

              {/* 进度卡 */}
              <div className="mt-[18px]">
                <ProgressCard
                  phase={runState === 'running' ? 'running' : 'done'}
                  steps={steps}
                  miniProgress={miniProgress}
                  miniText={miniText}
                  title={runningTitle}
                  sourceText={sourceText}
                  sources={toProgressSources(citations)}
                  timeText={timeText}
                  detail={
                    <ResearchDetail
                      nodes={nodes}
                      toolCalls={toolCalls}
                      citations={citations}
                      runState={runState}
                      errorInfo={errorInfo}
                      thinking={thinking}
                      verification={
                        faithfulness.kind === 'done' && faithfulnessSummary
                          ? {
                              supported: faithfulness.report.supported,
                              doubtful: faithfulnessSummary.doubtfulCount,
                            }
                          : null
                      }
                      onLocateDoubts={locateDoubts}
                    />
                  }
                />
              </div>

              {/* 错误横幅 */}
              {errorInfo ? (
                <div
                  role="alert"
                  className="mt-4 rounded-card bg-caution-bg px-3.5 py-3 text-caution"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-code text-[12px] font-semibold">{errorInfo.code}</span>
                    {!errorInfo.retryable ? (
                      <span className="text-[12px]">{t('notRetryable')}</span>
                    ) : null}
                  </div>
                  <p className="mt-1 mb-0 text-[13px]">{errorInfo.message}</p>
                </div>
              ) : null}

              {/* 报告区 */}
              <ResearchReport
                faithfulness={faithfulness}
                faithfulnessSummary={faithfulnessSummary}
                showDoubtful={showDoubtful}
                errorInfo={errorInfo}
                streamedText={streamedText}
                citationMap={citationMap}
                doubtful={doubtful}
                doubtfulSentences={doubtfulSentences}
                runState={runState}
                summary={summary}
                stickPaused={stickPaused}
                onSelectCitation={handleSelectCitation}
                onToggleDoubtful={onToggleDoubtful}
                onScrollToBottom={onScrollToBottom}
              />
              {/* 报告末尾的哨兵：追问框据它判断用户是否读到底。 */}
              <div ref={bottomRef} aria-hidden="true" className="h-px" />
            </div>
          </div>

          {/* 浮动输入框：往上读时收成胶囊，研究进行中不收（要够得着停止键） */}
          <CollapsibleComposer
            value={promptValue}
            onChange={setPromptValue}
            onSubmit={handlePromptSubmit}
            slashVisible={slashVisible}
            slashCommands={slashCommands}
            disabled={runState === 'running'}
            onSlashSelect={onSlashSelect}
            inputRef={promptInputRef}
            onStop={onStop}
            scrollRef={scrollRef}
            bottomRef={bottomRef}
          />
        </>
      )}

    </div>
  )
}
