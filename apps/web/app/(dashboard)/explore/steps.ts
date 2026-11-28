/**
 * 研究页的展示映射：后端的运行态 → 设计稿的五步骤。
 *
 * ## 为什么单独一个文件
 *
 * `page.tsx` 已经 900 多行（逻辑为主），设计稿的映射规则又有一整套
 * 命名约定。混在一起会让那个文件更难读，也不好单独验证映射对不对。
 *
 * ## 五步骤的命名
 *
 * 设计规范（docs/design/handoff/docs/design-spec.md §研究页）要求：
 * 「智能体英文名只在悬停提示里出现」——所以步骤名用**动作**（拆解问题、
 * 检索资料、核对证据、撰写报告、校验引用），智能体名进 `who`（悬停提示）。
 *
 * ## 后端只有 5 个 stage，与设计稿的 5 步一一对应
 *
 * 但顺序不完全一样：后端是「检索 → （分析）→ 撰写」，而 `analyst`（分析）
 * 阶段在**没有检索证据时会被 complete_skipped**。所以「核对证据」这一步在
 * 那种情况下也是 done，只是 note 写着「没有检索证据可核对」。
 */

import type { ProgressStep, StepStatus } from '@/components/argus/ProgressCard'
import type { AgentNode } from './constants'

/** 五步在设计稿里的固定展示顺序。 */
export const STEP_ORDER = ['supervisor', 'researcher', 'analyst', 'writer', 'critic'] as const

/** 后端 stage id → 设计稿的五步。 */
const STEP_BY_STAGE: Record<(typeof STEP_ORDER)[number], { label: string; who: string }> = {
  supervisor: { label: '拆解问题', who: 'Supervisor' },
  researcher: { label: '检索资料', who: 'Researcher' },
  analyst: { label: '核对证据', who: 'Analyst' },
  writer: { label: '撰写报告', who: 'Writer' },
  critic: { label: '校验引用', who: 'Critic' },
}

/**
 * 运行态 → 步骤状态。
 *
 * `parallel`（虚线圆圈）表示「边核对边写」：后端在检索到足够证据后会
 * **同时**跑 analyst 与 writer（`agent.py` 的 `tracker.switch(Stage.WRITER)`
 * 就在 researcher 的循环里）。所以 writer 已 active 而 analyst 还在跑时，
 * writer 画成 parallel。
 */
function stepStatus(node: AgentNode, analystStillRunning: boolean): StepStatus {
  if (node.lifecycle === 'completed') return 'done'
  if (node.lifecycle === 'failed') return 'pending'
  if (node.lifecycle === 'active') {
    // writer 活跃但分析还在跑 = 边核对边写。
    if (node.id === 'writer' && analystStillRunning) return 'parallel'
    return 'active'
  }
  return 'pending'
}

/**
 * 把后端的节点列表转成设计稿的五步骤。
 *
 * @param nodes 后端节点（5 个，顺序固定）
 * @param elapsed 当前累计耗时（毫秒）。有值时显示在「正在跑的那一步」上。
 */
export function toProgressSteps(nodes: AgentNode[], elapsed: number | null): ProgressStep[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const analyst = byId.get('analyst')
  const analystStillRunning = analyst?.lifecycle === 'active'

  return STEP_ORDER.map((stageId) => {
    const node = byId.get(stageId)
    const meta = STEP_BY_STAGE[stageId]
    const status = node ? stepStatus(node, analystStillRunning) : 'pending'

    return {
      label: meta.label,
      who: meta.who,
      status,
      // 耗时只在「跑完」与「正在跑」时显示。pending 的那几步不编数字。
      time: timeOf(node, status, elapsed),
    }
  })
}

/** 步骤右侧的耗时文案。 */
function timeOf(node: AgentNode | undefined, status: StepStatus, elapsed: number | null): string {
  if (status === 'done') return node?.latency && node.latency !== '排队中' ? node.latency : ''
  if (status === 'active' || status === 'parallel') {
    if (elapsed != null) return `${(elapsed / 1000).toFixed(1)}s`
    return node?.latency ?? ''
  }
  return ''
}

/**
 * 收起时显示的迷你进度条（每段的状态）。
 *
 * 设计稿画的是「前 3 段实心、第 4 段半满、第 5 段空」——「半满」是
 * 示意，后端没有「完成一半」这个状态。所以这里只给三种：done（实心绿）、
 * active/parallel（浅绿）、pending（灰）。
 */
export function toMiniProgress(steps: ProgressStep[]): StepStatus[] {
  return steps.map((s) => s.status)
}

/**
 * 收起时显示的进度文案。
 *
 * 设计稿的例子是「核对证据，已开始撰写」——即「当前步骤 + 已经开始的下一步」。
 * 只在真有并行时才这么说；串行时说「正在核对证据」。
 */
export function toMiniText(steps: ProgressStep[]): string {
  const active = steps.find((s) => s.status === 'active')
  const parallel = steps.find((s) => s.status === 'parallel')
  if (active && parallel) return `${active.label}，已开始${parallel.label}`
  if (active) return `正在${active.label}`
  if (parallel) return `正在${parallel.label}`
  return ''
}

/**
 * 标题行的来源摘要。
 *
 * 「已查阅 N 个来源」——N 来自引用表的长度（每条引用一个来源，可能重复）。
 * 引用表还没来时**不显示数字**：编一个「0 个来源」会让用户以为资料库里
 * 什么都没有。
 */
export function toSourceText(citationCount: number): string {
  if (citationCount === 0) return ''
  return `已查阅 ${citationCount} 个来源`
}
