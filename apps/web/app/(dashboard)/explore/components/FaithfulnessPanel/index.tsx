'use client'

/**
 * 引用忠实度校验结论面板（Critic 节点）。
 *
 * 刻意**不阻断**：后端已跑完多轮检索，把未支撑的角标从正文里剔除等于让
 * 它的工作白费。这里只把结论标注出来让用户自己判断。
 *
 * ## 为什么必须有「校验中」这一态
 *
 * 后端把 done 事件**先于**校验帧发出（`agent.py`：先 `yield ledger.done()`
 * 再 `_settle()`），因为 judge 调用最坏 120s × 3 次重试，挡在 done 前面
 * 会让用户在报告读完后干等，且会占死 `MAX_CONCURRENT_STREAMS` 的准入。
 *
 * 代价是这段窗口里 UI 上「一切正常」：DAG 五节点已 completed、收尾统计
 * 已出、报告打字机已结束，而校验面板还不存在。若此时不画任何东西，
 * **「面板没出现」和「校验全通过」在视觉上完全一样**——用户会认定
 * 引用没问题然后关掉页面。所以收到 done 就要立刻画「校验中」。
 *
 * ## 四种终态 + 一种中间态
 *
 *   - 校验中：done 已到、faithfulness 未到。
 *   - 中断：结论永远没来（流在 done 之后被掐断）。**不能回落成「不显示」**——
 *     「面板不存在」与「全部通过」在视觉上一样，用户会读成没问题。
 *   - skipped：压根没走到校验（无引用 / 无对应原文 / 调用失败 / 模型未判定）。
 *     画成「通过率 0%」会把「没检查」说成「全部无据」，方向完全相反。
 *   - checked > 0 且有 unsupported：真结论，逐条列出句子 + 理由。
 *   - checked > 0 且无 unsupported：全通过，一行结论即可，不占空间。
 *
 * `missing` 两种 skipped 分支都要显示：后端 `faithfulness.py` 的「引用表里
 * 没有对应原文」那条路径**必然带非空 missing**（只在 `verifiable` 为空而
 * `cited` 非空时触发，此时 `missing == cited`），而悬空的角标号恰恰是用户
 * 最需要知道的那个——把它吞掉等于面板只交代了一半结论。另两条 skipped
 * 路径（调用失败 / 模型未判定）的 missing 则可能为空，所以渲染时按长度判断。
 */

import type * as React from 'react'

import { CircleAlert, ClipboardCheck, ShieldCheck, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'use-intl'

import type { FaithfulnessEventV, UnsupportedV } from '@/lib/api/sse'

const NAMESPACE = 'research.faithfulness'

export interface FaithfulnessPanelProps {
  report: FaithfulnessEventV
}

interface PanelShellProps {
  icon: LucideIcon
  /** 图标颜色（设计 token 工具类）。 */
  iconClass: string
  tag: string
  /** 标签底色与字色（设计 token 工具类）。 */
  tagClass: string
  children: React.ReactNode
}

/**
 * 三种语气的配色。设计规范：证据绿只表示「已核对 / 可引用」，琥珀只表示
 * 「存疑 / 需要处理」，不用红色。没有结论的状态（校验中 / 未完成 / 未校验）
 * 用中性灰——它们不是好消息也不是坏消息，只是「还不知道」。
 */
const TONE = {
  ok: { icon: 'text-evidence', tag: 'bg-evidence-tint text-evidence-text' },
  warn: { icon: 'text-caution', tag: 'bg-caution-bg text-caution' },
  muted: { icon: 'text-body-secondary', tag: 'bg-muted text-body-secondary' },
} as const

/**
 * 通过率的展示文本。
 *
 * 分母是 `checked`（**实际判定过的条数**），不是角标总数——模型没回的条目
 * 已被后端从分母里剔除（`faithfulness.py` 的 `unjudged`）。除零防护在调用
 * 它的 `FaithfulnessPanel` 里（`skipped || checked === 0` 先 early return），
 * 这里不必重复判：两个 boolean 的组合一旦以后放宽，这处会静默印出 `"NaN%"`。
 */
function formatRate(report: FaithfulnessEventV): string {
  return `${((report.supported / report.checked) * 100).toFixed(0)}%`
}

/** `missing` 是**标注层面**的问题（正文引用了引用表里没有的编号），与忠实度无关——单独一句。 */
function MissingHint({ numbers }: { numbers: number[] }) {
  const t = useTranslations(NAMESPACE)
  if (numbers.length === 0) return null
  return (
    <p className="mt-1.5 mb-0 text-[12.5px] text-caution">
      {t('missing', { list: numbers.map((n) => `[${n}]`).join(t('listSeparator')) })}
    </p>
  )
}

/**
 * 面板外壳。
 *
 * 五种形态共用的只是「一个带标题行的 section」，正文各不相同——所以只把
 * 壳提出来，内容仍由各处自给。
 *
 * `role="status"`：面板是在 done 帧之后**新挂载**的，读屏用户不会因为焦点
 * 没落在这里就自动得知「结论开始了」——这个组件的整个立论就是让用户知道
 * 结论到没到，对读屏用户这条链不能断。
 */
function PanelShell({ icon: Icon, iconClass, tag, tagClass, children }: PanelShellProps) {
  const t = useTranslations(NAMESPACE)
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- <output> 只能装行内内容，面板里有段落与列表
    <section role="status"
      className="mt-4 rounded-card bg-subtle px-3.5 py-3 shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_8%,transparent)]"
      aria-label={t('title')}
    >
      <div className="flex items-center gap-2 text-[13px] font-semibold text-title">
        <Icon aria-hidden="true" size={14} strokeWidth={2} className={iconClass} />
        <span>{t('title')}</span>
        <span className={`ml-auto rounded-pill px-2 py-px text-[12px] font-medium ${tagClass}`}>
          {tag}
        </span>
      </div>
      {children}
    </section>
  )
}

/** 校验进行中。done 已到但结论未到的那段窗口。 */
export function FaithfulnessPending() {
  const t = useTranslations(NAMESPACE)
  return (
    <PanelShell
      icon={ClipboardCheck}
      iconClass={TONE.muted.icon}
      tag={t('pendingTag')}
      tagClass={TONE.muted.tag}
    >
      <p className="mt-1.5 mb-0 text-[13px] leading-5 text-body-secondary">{t('pendingText')}</p>
    </PanelShell>
  )
}

/**
 * 结论永远没到。
 *
 * 与「不渲染任何东西」必须区分：面板空白 = 用户读到「引用没问题」，
 * 而这里真实发生的是「校验压根没跑完」。这是本组件存在的全部理由——
 * 让每一个「没有结论」的时刻都被显式说出来。
 *
 * 调用方负责在本轮压根失败（红色横幅已说明原因）时不渲染它：那种情况下
 * 没有报告、没有引用，「重试可得到结论」指向一个不存在的问题。
 */
export function FaithfulnessAbort() {
  const t = useTranslations(NAMESPACE)
  return (
    <PanelShell
      icon={ClipboardCheck}
      iconClass={TONE.muted.icon}
      tag={t('abortTag')}
      tagClass={TONE.muted.tag}
    >
      <p className="mt-1.5 mb-0 text-[13px] leading-5 text-body-secondary">
        {t('abortText')}
      </p>
    </PanelShell>
  )
}

/** 一条未被支撑的引用。单独成组件是为了把 JSX 嵌套压回 4 层上限内。 */
function UnsupportedItem({ item }: { item: UnsupportedV }) {
  return (
    <li className="flex gap-2.5 rounded-row bg-surface px-3 py-2">
      <span className="shrink-0 font-code text-[12px] font-semibold text-caution">
        [{item.footnote}]
      </span>
      <div className="min-w-0">
        <p className="m-0 text-[13px] leading-5 text-title">{item.sentence}</p>
        {item.reason && (
          <p className="mt-0.5 mb-0 text-[12.5px] leading-[19px] text-body-secondary">{item.reason}</p>
        )}
      </div>
    </li>
  )
}

export function FaithfulnessPanel({ report }: FaithfulnessPanelProps) {
  const t = useTranslations(NAMESPACE)
  // `checked === 0` 与 `skipped` 是两个独立的判据，不能只看后者。
  // 后端保证 skipped 时 checked 必为 0，但**反过来不保证**：数据跨网络
  // 边界，前端不该把「没判定过任何一条」画成绿色对勾——那是把「没检查」
  // 说成「全部通过」。reason 可能是空的，那也不能显示成空白。
  if (report.skipped || report.checked === 0) {
    return (
      <PanelShell
        icon={ClipboardCheck}
        iconClass={TONE.muted.icon}
        tag={t('skippedTag')}
        tagClass={TONE.muted.tag}
      >
        <p className="mt-1.5 mb-0 text-[13px] leading-5 text-body-secondary">{report.reason || t('skippedText')}</p>
        <MissingHint numbers={report.missing} />
      </PanelShell>
    )
  }

  const hasIssues = report.unsupported.length > 0
  const tone = hasIssues ? TONE.warn : TONE.ok

  return (
    <PanelShell
      icon={hasIssues ? CircleAlert : ShieldCheck}
      iconClass={tone.icon}
      tag={formatRate(report)}
      tagClass={tone.tag}
    >
      {/* 分母是「实际判定过的条数」，不是报告里的角标总数。这里显式写出
          两个数字，避免用户把「20 条角标校验了 18 条」误读成漏了 2 条。

          注意「条」指的是**判定项**：同一角标被多个句子引用时，每个句子
          是独立的一项（后端逐条判定），所以 checked 可能大于角标数。 */}
      <p className="mt-1.5 mb-0 text-[13px] leading-5 text-body-secondary">
        {report.unsupported.length > 0
          ? t('resultSome', {
              checked: report.checked,
              supported: report.supported,
              unsupported: report.unsupported.length,
            })
          : t('resultAll', { checked: report.checked, supported: report.supported })}
      </p>

      {/* 只核对了一部分时后端在 reason 里说明剩下几条、为什么没成；不显示的话，
          「已判定 15 条」会被读成报告一共就 15 条。 */}
      {report.reason && <p className="mt-1 mb-0 text-[13px] leading-5 text-body-secondary">{report.reason}</p>}

      <MissingHint numbers={report.missing} />

      {hasIssues && (
        // role="list"：Safari / VoiceOver 在 `list-style: none` 时会**有意**移除
        // 列表语义（读屏不再播报「N 项列表」）——这不算 bug，是 WebKit 对
        // 「视觉上去掉项目符号的列表」的既定处理，且是否触发还取决于嵌套上下文。
        // role="list" 是标准补法，CSS 补不了这个语义。
        // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari 对 list-style:none 的列表会去掉列表语义，见上方注释
        <ul className="mt-2 mb-0 flex list-none flex-col gap-1.5 p-0" role="list">
          {/* key 必须含 variant：同一角标被多个句子引用时，后端会产出**多条**
              Unsupported（每个句子一条）。只用 footnote 会让 React 复用同一个
              DOM 节点，列表项显示的内容会串。 */}
          {report.unsupported.map((u) => (
            <UnsupportedItem key={`${u.footnote}-${u.variant}`} item={u} />
          ))}
        </ul>
      )}
    </PanelShell>
  )
}
