'use client'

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
 * 行内只显示中文说明，不显示 `/research` 这类指令名——设计规范要求文案用
 * 用户听得懂的话，不出现内部术语。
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
  if (!visible) return null

  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- 原生 select/datalist 做不了「焦点留在输入框、方向键移高亮」的浮层
    <div role="listbox"
      aria-label="选择模板"
      className="absolute bottom-[calc(100%+8px)] left-0 z-20 w-[340px] rounded-card bg-glass p-1.5 shadow-popover"
    >
      <div className="px-2.5 pt-1.5 pb-1 text-[12px] text-body-tertiary">选择模板</div>
      {commands.map((c, i) => (
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- 同上：自绘 listbox 的选项，原生 option 只能放在 select 里
        <button role="option"
          key={c.cmd}
          type="button"
          aria-selected={i === activeIndex}
          onClick={() => onSelect(c)}
          className="flex w-full items-center rounded-[9px] px-2.5 py-2 text-left text-[13.5px] text-title transition-colors hover:bg-muted aria-selected:bg-muted"
        >
          {c.description}
        </button>
      ))}
    </div>
  )
}
