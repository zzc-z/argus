'use client'

import { SourceIcon } from '@/components/argus/SourceIcon'

import type { AgentNode, Citation, ToolCall } from '../../constants'
import { CheckIcon, WarnIcon } from '../../icons'
import { toProgressSources } from '../../sources'

/**
 * 运行态。
 *
 * 与 `page.tsx` 里的是同一个定义——**复制**而不是 import，因为 page.tsx
 * 里的那个不是导出的（导出它就得让 page.tsx 多一个导出项，Next 的
 * page 文件约定上不干净）。两边都是三个字面量的联合，不会漂移。
 */
export type RunState = 'idle' | 'running' | 'completed'

/**
 * 进度卡右栏的内容。
 *
 * 设计稿画的是「正在对照 3 份资料」——但后端没有结构化事件说「当前对照
 * 哪几份」。IMPLEMENTATION-PLAN.md 里已经定了这件事：**第一版用工具调用
 * + 思考摘要代替，标签不显示**。
 *
 * 所以这里给的是「本轮工具轨迹 + 最近一步」——真数据，但不说「正在对照
 * N 份」这种后端给不出的数字。
 */
export function ResearchDetail({
  nodes,
  toolCalls,
  citations,
  runState,
  errorInfo,
  thinking,
  verification,
  onLocateDoubts,
}: {
  nodes: AgentNode[]
  toolCalls: ToolCall[]
  citations: Citation[]
  runState: RunState
  /** 本轮的错误信息。有值 = 这一轮失败了。 */
  errorInfo: { code: string; message: string; retryable: boolean } | null
  /** 模型的思考摘要（按轮分组）。画板 CardV3 的「正在想」那一行。 */
  thinking: Map<number, string>
  /** 引用核对结论。null = 没核对完（被跳过 / 中断），完成态不能说「都核对过」。 */
  verification: { supported: number; doubtful: number } | null
  /** 「定位存疑句子」：打开存疑高亮并滚到第一处。 */
  onLocateDoubts: () => void
}) {
  const active = nodes.find((n) => n.lifecycle === 'active')
  const doneTools = toolCalls.filter((t) => t.ok === true)
  const failedTools = toolCalls.filter((t) => t.ok === false)
  // 失败的节点。后端 `agent_nodes.py:164` 会发 lifecycle='failed'。
  const failed = nodes.find((n) => n.lifecycle === 'failed')

  if (runState === 'completed' && !errorInfo && !failed) {
    return (
      <DoneResult
        citations={citations}
        verification={verification}
        onLocateDoubts={onLocateDoubts}
      />
    )
  }
  // 最新一轮的思考摘要。取最大 turn——一次研究有多轮模型请求，
  // 画板只显示当前这一轮在想什么。
  const latestThinking = latestThinkingOf(thinking)

  return (
    <div className="rounded-[10px] bg-surface p-3.5 pb-3 shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_10%,transparent),0_1px_3px_rgb(20_22_26/0.06)]">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="flex h-5 w-5 items-center justify-center rounded-[6px] bg-evidence-tint text-[12px] leading-none text-evidence"
        >
          ⇄
        </span>
        <span className="text-[12px] text-body-secondary">
          {runState === 'running' ? '正在推进这一步' : '本轮做过的操作'}
        </span>
      </div>

      <p
        className={`mt-1.5 mb-0 text-[15px] leading-[22px] font-semibold ${
          errorInfo ? 'text-caution' : 'text-title'
        }`}
      >
        {headline(active, failed, errorInfo)}
      </p>

      {toolCalls.length > 0 ? (
        <ul className="mt-2 mb-0 list-none p-0 text-[13px]">
          {toolCalls.slice(-4).map((tool) => (
            <li
              key={tool.id}
              className="flex h-[33px] items-center gap-2.5 border-t border-hairline"
            >
              <span className="font-medium text-title">{toolLabel(tool.name)}</span>
              <span className="truncate text-body-secondary">{tool.preview || tool.args}</span>
              <span className="flex-1" />
              <span className={`shrink-0 rounded-pill px-2 py-px text-[12px] font-medium ${toolTone(tool.ok).className}`}>
                {toolTone(tool.ok).label}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {citations.length > 0 ? (
        <p className="mt-2 mb-0 border-t border-hairline pt-2 text-[12.5px] leading-5 text-body-secondary">
          {citations.length} 处引用 · {doneTools.length} 次工具调用成功
          {failedTools.length > 0 ? ` · ${failedTools.length} 次失败` : ''}
        </p>
      ) : null}

      {/* 「正在想」：模型的思考摘要。画板 CardV3.dc.html 的最后一行
          （绿字前缀 + 摘要，分隔线上方）。后端 `stream.py` 的
          `ThinkingEvent` 已经在发这个数据——拿到的是**摘要**不是原始思维链。 */}
      {latestThinking ? (
        <p className="mt-1 mb-0 border-t border-hairline pt-2 text-[12.5px] leading-5 text-body-secondary">
          <span className="mr-1.5 font-semibold text-evidence-text">正在想</span>
          {latestThinking}
        </p>
      ) : null}
    </div>
  )
}

/** 右栏外框（画板：白底、10px 圆角、发丝线 + 1px 浮起）。 */
const PANEL =
  'rounded-[10px] bg-surface p-3.5 pb-3 shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_10%,transparent),0_1px_3px_rgb(20_22_26/0.06)]'

/** 结果行（画板：36px 高、顶部发丝线、左侧 64px 标签列）。 */
const RESULT_ROW = 'flex h-9 items-center gap-2.5 border-t-[0.5px] border-hairline'

/**
 * 已完成态的右栏：画板 `CardV3.dc.html` 的「研究结果」——
 * 来源（叠放图标 + 数量 + 跳到来源清单）与引用核对（支持 / 存疑 + 定位存疑句）。
 *
 * 数量按「处引用」计，不说「个来源」——与进度卡、来源清单同一口径（2026-11-28 定）。
 */
function DoneResult({
  citations,
  verification,
  onLocateDoubts,
}: {
  citations: Citation[]
  verification: { supported: number; doubtful: number } | null
  onLocateDoubts: () => void
}) {
  const icons = toProgressSources(citations).slice(0, 4)

  return (
    <div className={PANEL}>
      <div className="flex items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-[6px] bg-evidence-tint text-evidence">
          <CheckIcon size={12} strokeWidth={2.4} />
        </span>
        <span className="text-[12px] text-body-secondary">研究结果</span>
      </div>
      <p className="mt-1.5 mb-0 text-[15px] leading-[22px] font-semibold text-title">
        {verification ? '报告已写完，每处引用都核对过' : '报告已写完'}
      </p>

      <ul className="mt-2 mb-0 list-none p-0 text-[13px]">
        {citations.length > 0 ? (
          <li className={RESULT_ROW}>
            <span className="w-16 flex-none text-body-secondary">来源</span>
            <span aria-hidden="true" className="flex [&>*+*]:-ml-1">
              {icons.map((icon) => (
                <SourceIcon key={icon.key} kind={icon.kind} sourceType={icon.sourceType} size={18} ringed />
              ))}
            </span>
            <span className="text-title">共 {citations.length} 处引用</span>
            <span className="flex-1" />
            <a href="#report-sources" className="text-[12.5px] text-title no-underline hover:underline">
              来源清单 ↓
            </a>
          </li>
        ) : null}
        {verification ? (
          <li className={`${RESULT_ROW} gap-2`}>
            <span className="w-16 flex-none text-body-secondary">引用核对</span>
            <span className="inline-flex items-center gap-1 rounded-pill bg-evidence-tint py-px pr-[9px] pl-1.5 text-[12px] font-medium text-evidence-text">
              <CheckIcon size={11} strokeWidth={2.6} />
              {verification.supported} 处有原文支持
            </span>
            {verification.doubtful > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-pill bg-caution-bg py-px pr-[9px] pl-1.5 text-[12px] font-medium text-caution">
                <WarnIcon size={11} strokeWidth={2.4} />
                {verification.doubtful} 处存疑
              </span>
            ) : null}
            <span className="flex-1" />
            {verification.doubtful > 0 ? (
              <button
                type="button"
                onClick={onLocateDoubts}
                className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] text-title hover:underline"
              >
                定位存疑句子
              </button>
            ) : null}
          </li>
        ) : null}
      </ul>
    </div>
  )
}

/**
 * 最新一轮的思考摘要。
 *
 * 一次研究有多轮模型请求（`turn` 0、1、2…），每轮各有一段思考。
 * 画板只显示当前这一轮在想什么——所以取**最大的 turn**，不是把所有轮
 * 拼起来。
 */
function latestThinkingOf(thinking: Map<number, string>): string {
  let latestTurn = -1
  for (const turn of thinking.keys()) {
    if (turn > latestTurn) latestTurn = turn
  }
  if (latestTurn === -1) return ''
  return thinking.get(latestTurn) ?? ''
}

/**
 * 右栏标题行。
 *
 * **失败时不能说「每处引用都核对过」**——那一轮压根没跑完，校验也没
 * 跑过。用户看到红色横幅说「失败了」、这里说「每处都核对过」，两句话
 * 互相矛盾，用户不知道该信哪个。
 *
 * 优先级：失败 > 正在跑 > 完成。
 */
function headline(
  active: AgentNode | undefined,
  failed: AgentNode | undefined,
  errorInfo: { code: string; message: string; retryable: boolean } | null,
): string {
  if (errorInfo) return errorInfo.message
  if (failed) return failed.detail || failed.note || '这一步没能完成'
  if (active) return active.detail || active.role
  return '报告已写完，每处引用都核对过'
}

/**
 * 工具执行结果的展示态。
 *
 * `ok` 有三态（null = 还在执行），所以查表而不是三元套三元。
 */
function toolTone(ok: boolean | null): { className: string; label: string } {
  if (ok === false) return { className: 'bg-caution-bg text-caution', label: '失败' }
  if (ok === true) return { className: 'bg-evidence-tint text-evidence-text', label: '完成' }
  return { className: 'bg-muted text-body-secondary', label: '执行中' }
}

/** 工具名的中文标签。设计规范：文案用用户听得懂的动作，不出现内部术语。 */
function toolLabel(name: string): string {
  if (name === 'local_search') return '检索你的资料'
  if (name === 'tavily_search') return '搜索公开网络'
  if (name === 'dedup') return '去重'
  return name
}


