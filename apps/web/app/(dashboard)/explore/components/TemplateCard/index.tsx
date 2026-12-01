'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import type { ResearchTemplate } from '../ResearchEmpty'

/**
 * 空状态的模板卡：上面是这个模板产出的缩略样子，下面是标题与一句话说明。
 *
 * 版式参考 Kimi slides 的模板卡（大预览 + 标题在卡片外、悬停浮出「做同款」）：
 * 用户先看到「会得到什么」，再读文字。预览不用图片，用设计 token 画出报告 /
 * 对照表 / 结论列表的骨架，亮暗主题自动跟随。
 *
 * 悬停：预览纸面上浮 3px（带一点回弹的缓动）+ 浮出玻璃胶囊「用这个模板」。
 * 系统「减少动态效果」时不位移。点它把模板填进输入框，不自动提交。
 */

/** 回弹缓动：到位时轻微过冲，与追问框的果冻形变同一手感。 */
const SPRINGY = 'ease-[cubic-bezier(.34,1.56,.64,1)]'

export function TemplateCard({ template, onPick }: { template: ResearchTemplate; onPick: () => void }) {
  const t = useTranslations('research.templateCard')
  return (
    <button
      type="button"
      onClick={onPick}
      className="group block rounded-card bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence"
    >
      <span className="relative block h-[118px] overflow-hidden rounded-[16px] bg-subtle shadow-[inset_0_0_0_0.5px_var(--ring)] transition-colors duration-200 group-hover:bg-muted">
        <span
          className={`absolute inset-x-4 top-4 -bottom-2 block rounded-[10px] bg-surface px-3 pt-3 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-card)] transition-[translate,box-shadow] duration-300 ${SPRINGY} group-hover:-translate-y-[3px] group-hover:shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-hover)] motion-reduce:transition-none motion-reduce:group-hover:translate-y-0`}
        >
          {PREVIEWS[template.preview]}
        </span>
        <span
          className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <span
            className={`rounded-pill bg-glass px-3.5 py-1.5 text-[12.5px] font-medium text-title shadow-glass backdrop-blur-[20px] transition-transform duration-300 ${SPRINGY} scale-95 group-hover:scale-100 motion-reduce:transition-none`}
          >
            {t('use')}
          </span>
        </span>
      </span>
      <span className="mt-2.5 flex items-center gap-1.5 px-0.5">
        <template.icon size={13} strokeWidth={1.9} className="text-body-secondary" />
        <span className="text-[14px] font-semibold text-title">{template.title}</span>
      </span>
      <span className="mt-0.5 block px-0.5 text-[12.5px] leading-[19px] text-body-secondary">
        {template.description}
      </span>
    </button>
  )
}

/** 一条灰色文字线。`w` 是宽度类。 */
function Line({ w, children }: { w: string; children?: ReactNode }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`block h-[5px] rounded-full bg-muted ${w}`} />
      {children}
    </span>
  )
}

/** 绿色引用角标（缩小版）。 */
function Cite() {
  return <span className="block h-[7px] w-[7px] shrink-0 rounded-[2px] bg-evidence-tint shadow-[inset_0_0_0_0.5px_var(--green)]" />
}

/** 深度检索：一页报告——标题、几行正文，句尾带引用角标，一句铺荧光笔底色。 */
function ReportPreview() {
  return (
    <span className="flex flex-col gap-[7px]" aria-hidden="true">
      <span className="block h-[7px] w-2/5 rounded-full bg-strong" />
      <Line w="w-11/12" />
      <Line w="w-4/5">
        <Cite />
      </Line>
      <span className="flex items-center gap-1">
        <span className="block h-[7px] w-3/5 rounded-full bg-evidence-highlight" />
        <Cite />
        <Cite />
      </span>
      <Line w="w-10/12" />
      <Line w="w-2/3">
        <Cite />
      </Line>
    </span>
  )
}

/** 对照矩阵各格：✓ 有出处 / – 没有 / ! 说法不一致。 */
const MATRIX_ROWS = [
  ['ok', 'ok', 'none'],
  ['ok', 'warn', 'ok'],
  ['none', 'ok', 'ok'],
] as const

const CELL_CLASS = {
  ok: 'bg-evidence-tint shadow-[inset_0_0_0_0.5px_var(--green)]',
  warn: 'bg-caution-bg shadow-[inset_0_0_0_0.5px_var(--amber-text)]',
  none: 'bg-muted',
} as const

/** 对照矩阵：表头一行 + 三行三列，格子标出有无出处。 */
function MatrixPreview() {
  return (
    <span className="block" aria-hidden="true">
      <span className="grid grid-cols-[1.4fr_1fr_1fr_1fr] items-center gap-x-2 border-b-[0.5px] border-divider pb-[7px]">
        <span className="block h-[5px] w-3/4 rounded-full bg-strong" />
        <span className="block h-[5px] w-3/4 rounded-full bg-strong" />
        <span className="block h-[5px] w-3/4 rounded-full bg-strong" />
        <span className="block h-[5px] w-3/4 rounded-full bg-strong" />
      </span>
      {MATRIX_ROWS.map((row, rowIndex) => (
        <span
          key={`row-${row.join('-')}-${rowIndex.toString()}`}
          className="grid grid-cols-[1.4fr_1fr_1fr_1fr] items-center gap-x-2 border-b-[0.5px] border-divider py-[6px] last:border-b-0"
        >
          <span className="block h-[5px] w-4/5 rounded-full bg-muted" />
          {row.map((cell, cellIndex) => (
            <span
              key={`${cell}-${cellIndex.toString()}`}
              className={`block h-[9px] w-[9px] rounded-full ${CELL_CLASS[cell]}`}
            />
          ))}
        </span>
      ))}
    </span>
  )
}

/** 结论摘要：三条编号结论，每条右侧一枚证据胶囊。 */
function SummaryPreview() {
  return (
    <span className="flex flex-col gap-[9px]" aria-hidden="true">
      {['w-3/4', 'w-2/3', 'w-4/5'].map((w, index) => (
        <span key={w} className="flex items-center gap-1.5">
          <span className="flex h-[13px] w-[13px] shrink-0 items-center justify-center rounded-[4px] bg-evidence-tint text-[12px] leading-none font-semibold text-evidence-text">
            <span className="scale-[0.6]">{index + 1}</span>
          </span>
          <span className={`block h-[5px] rounded-full bg-strong ${w}`} />
          <span className="ml-auto block h-[9px] w-6 shrink-0 rounded-full bg-evidence-tint" />
        </span>
      ))}
      <Line w="w-1/2" />
    </span>
  )
}

/** 预览类型 → 画法。新增模板类型只在这里加一项。 */
const PREVIEWS = {
  report: <ReportPreview />,
  matrix: <MatrixPreview />,
  summary: <SummaryPreview />,
} as const satisfies Record<string, ReactNode>

export type TemplatePreview = keyof typeof PREVIEWS
