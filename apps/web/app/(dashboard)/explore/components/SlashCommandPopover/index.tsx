'use client'

import { m } from 'motion/react'
import { useTranslations } from 'use-intl'

import type { SlashCommand } from '../../constants'

export interface SlashCommandPopoverProps {
  visible: boolean
  commands: SlashCommand[]
  /** 当前高亮行；-1 表示没有高亮。方向键 / Tab 移动它。 */
  activeIndex: number
  onSelect: (cmd: SlashCommand) => void
}

/**
 * 输入「/」时在输入框上方弹出的模板菜单。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/research/ResearchEmpty.dc.html`
 * 的「选择模板」浮层：340px 宽的玻璃卡，标题「选择模板」，每行一个模板。
 *
 * 每行是「模板名 + 一句话说明」，不显示 `/research` 这类指令名——设计规范要求
 * 文案用用户听得懂的话，不出现内部术语。
 *
 * 选中不是「执行指令」而是把 `template` 填进输入框——后端不认斜杠指令，
 * 真正发出去的必须是展开后的中文问题（见 constants.ts 的 SlashCommand）。
 */
export function SlashCommandPopover({
  visible,
  commands,
  activeIndex,
  onSelect,
}: SlashCommandPopoverProps) {
  const t = useTranslations('research.slashPopover')
  if (!visible) return null

  return (
    <m.div
      role="listbox" // oxlint-disable-line jsx-a11y/prefer-tag-over-role -- 原生 select/datalist 做不了「焦点留在输入框、方向键移高亮」的浮层
      aria-label={t('title')}
      initial={{ opacity: 0, y: 4, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      className="absolute bottom-[calc(100%+8px)] left-0 z-20 box-border w-[340px] rounded-card bg-glass p-1.5 shadow-popover backdrop-blur-[30px] backdrop-saturate-[1.7]"
    >
      <div className="px-2.5 pt-1.5 pb-1 text-[12px] text-quiet">{t('title')}</div>
      {commands.map((c, i) => (
        <button
          role="option" // oxlint-disable-line jsx-a11y/prefer-tag-over-role -- 同上：自绘 listbox 的选项，原生 option 只能放在 select 里
          key={c.cmd}
          type="button"
          aria-selected={i === activeIndex}
          onClick={() => onSelect(c)}
          className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left transition-colors hover:bg-subtle aria-selected:bg-subtle"
        >
          <span className="text-[13.5px] font-semibold text-title">{c.title}</span>
          <span className="text-[12.5px] text-body-secondary">{c.description}</span>
        </button>
      ))}
    </m.div>
  )
}
