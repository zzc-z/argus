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

import { createTranslator } from 'use-intl/core'

import type { ProgressStep, StepStatus } from '@/components/argus/ProgressCard'
import type { Locale } from '@/lib/i18n/config'
import { MESSAGES } from '@/lib/i18n/messages'
import type { AgentNode } from './constants'
import { formatClock } from './formatElapsed'

/** 五步在设计稿里的固定展示顺序。 */
export const STEP_ORDER = ['supervisor', 'researcher', 'analyst', 'writer', 'critic'] as const

/** 后端 stage id → 设计稿的五步（label 是字典 research.steps.label.* 的 key）。 */
const STEP_BY_STAGE: Record<(typeof STEP_ORDER)[number], { who: string }> = {
  supervisor: { who: 'Supervisor' },
  researcher: { who: 'Researcher' },
  analyst: { who: 'Analyst' },
  writer: { who: 'Writer' },
  critic: { who: 'Critic' },
}

function stepsTranslator(locale: Locale) {
  return createTranslator({ locale, messages: MESSAGES[locale], namespace: 'research.steps' })
}

/** 正在跑的那一步对应的 stage。toProgressSteps 按 STEP_ORDER 的顺序产出，下标一一对应。 */
function activeStage(steps: ProgressStep[]): (typeof STEP_ORDER)[number] | undefined {
  return STEP_ORDER[steps.findIndex((s) => s.status === 'active')]
}

/**
 * 运行态 → 步骤状态。
 *
 * ## 为什么没有 parallel
 *
 * 设计稿画了「撰写报告」标着「边核对边写」（虚线圆圈），但**当前后端
 * 表达不出这个状态**：agent 的节点追踪器 `NodeTracker._active` 是**单值**，
 * `switch()` 先 complete 旧的再 activate 新的——任何时刻只有一个节点
 * active。analyst 与 writer 是串行的，不是并行的。
 *
 * 所以这一版不画 parallel：那个圈画出来会是假的（用户会以为两个步骤
 * 同时在跑，实际上后端做不到）。等后端真支持并行再画。
 *
 * ## failed 不合成 pending
 *
 * 后端 `app/services/agent_nodes.py:164` 会在节点崩掉时发
 * `lifecycle="failed"`。画成 pending（灰圈「未开始」）等于告诉用户
 * 「还在排队」——而实际上那一轮早就断了，用户在干等。
 */
function stepStatus(node: AgentNode): StepStatus {
  if (node.lifecycle === 'completed') return 'done'
  if (node.lifecycle === 'failed') return 'failed'
  if (node.lifecycle === 'active') return 'active'
  return 'pending'
}

/**
 * 把后端的节点列表转成设计稿的五步骤。
 *
 * @param nodes 后端节点（5 个，顺序固定）
 * @param now 当前时刻（毫秒时间戳）。有值时「正在跑的那一步」显示实时时钟
 *   （画板：`1:08`）；null 时该步不显示耗时——不编数字。
 */
export function toProgressSteps(nodes: AgentNode[], now: number | null, locale: Locale): ProgressStep[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const t = stepsTranslator(locale)

  return STEP_ORDER.map((stageId) => {
    const node = byId.get(stageId)
    const meta = STEP_BY_STAGE[stageId]
    const status = node ? stepStatus(node) : 'pending'

    return {
      label: t(`label.${stageId}`),
      who: meta.who,
      status,
      // 耗时只在「跑完」与「正在跑」时显示。pending 的那几步不编数字。
      time: timeOf(node, status, now),
    }
  })
}

/** `latency` 里不是耗时的占位文案（初始态与运行中）。 */
const PLACEHOLDER_LATENCY: ReadonlySet<string> = new Set(['排队中', '运行中'])

/**
 * 步骤右侧的耗时文案（`分:秒`）。
 *
 * 跑完的用后端的权威值（`latency` 已在收帧时格式化好）；正在跑的用
 * 「本段开始前的累计耗时 + 本段已过时间」，这样 researcher 分多段跑时
 * 数字是连续增长的，不会每段从 0 重跳。
 */
function timeOf(node: AgentNode | undefined, status: StepStatus, now: number | null): string {
  if (!node) return ''
  if (status === 'done') return PLACEHOLDER_LATENCY.has(node.latency) ? '' : node.latency
  if (status === 'active' && now != null && node.segmentStartedAt != null) {
    return formatClock(node.elapsedBaseMs + Math.max(0, now - node.segmentStartedAt))
  }
  return ''
}

/**
 * 这一轮研究的开始时刻。
 *
 * 每个节点记着「本段开始前的累计耗时」与「本段开始的时刻」，两者相减是
 * 该节点的起点；取所有节点里最早的一个，就是整轮的起点（拆解问题最先开始）。
 * 还没有任何节点开始时返回 null。
 */
export function runStartedAt(nodes: AgentNode[]): number | null {
  let start: number | null = null
  for (const node of nodes) {
    if (node.segmentStartedAt == null) continue
    const candidate = node.segmentStartedAt - node.elapsedBaseMs
    if (start === null || candidate < start) start = candidate
  }
  return start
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
 * 设计稿的例子是「核对证据，已开始撰写」——那是**并行**时的说法，当前
 * 后端表达不出来（见 stepStatus 的注释）。串行时说「正在核对证据」。
 */
export function toMiniText(steps: ProgressStep[], locale: Locale): string {
  const stage = activeStage(steps)
  if (!stage) return ''
  return stepsTranslator(locale)(`running.${stage}`)
}

/**
 * 标题行的引用摘要。
 *
 * **数的是引用条数，不是来源个数**——两者不相等：一份资料被多个切片
 * 引用时，每个切片各占一个角标编号。画板写的是「23 个来源」，但那个
 * 数字的后端语义是引用数；直接说「个来源」会让用户以为资料库里有 23
 * 份资料，而实际可能只有 3 份。
 *
 * 所以这里说「处引用」——那是引用数准确的叫法。胶囊左边叠放的图标仍
 * 按**去重后的来源**画（图标是来源的图标），两者各说各的，不混。
 *
 * 引用表还没来时**不显示数字**：编一个「0 处引用」会让用户以为
 * 什么都没查到。
 */
export function toSourceText(citationCount: number, running: boolean, locale: Locale): string {
  if (citationCount === 0) return ''
  const t = stepsTranslator(locale)
  return running ? t('citationsChecked', { count: citationCount }) : t('citations', { count: citationCount })
}
/**
 * 进行中标题行的文字（画板：「正在核对证据」）。
 *
 * 跟着当前正在跑的那一步走。两步之间没有 active 的瞬间说「正在研究」，
 * 不沿用上一步的名字。
 */
export function toRunningTitle(steps: ProgressStep[], locale: Locale): string {
  const stage = activeStage(steps)
  const t = stepsTranslator(locale)
  return stage ? t(`running.${stage}`) : t('researching')
}
