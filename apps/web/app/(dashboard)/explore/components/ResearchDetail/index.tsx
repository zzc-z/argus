'use client'

import type { AgentNode, Citation, ToolCall } from '../../constants'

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
}: {
  nodes: AgentNode[]
  toolCalls: ToolCall[]
  citations: Citation[]
  runState: RunState
  /** 本轮的错误信息。有值 = 这一轮失败了。 */
  errorInfo: { code: string; message: string; retryable: boolean } | null
  /** 模型的思考摘要（按轮分组）。画板 CardV3 的「正在想」那一行。 */
  thinking: Map<number, string>
}) {
  const active = nodes.find((n) => n.lifecycle === 'active')
  const doneTools = toolCalls.filter((t) => t.ok === true)
  const failedTools = toolCalls.filter((t) => t.ok === false)
  // 失败的节点。后端 `agent_nodes.py:164` 会发 lifecycle='failed'。
  const failed = nodes.find((n) => n.lifecycle === 'failed')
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


