'use client'

import { useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { useTranslations } from 'use-intl'

import type { SlashCommand } from '../../constants'
import { SendIcon } from '../../icons'

import { SlashCommandPopover } from '../SlashCommandPopover'

export interface PromptInputProps {
  value: string
  onChange: (next: string) => void
  onSubmit: (value: string) => void
  slashVisible: boolean
  slashCommands: SlashCommand[]
  onSlashSelect: (cmd: SlashCommand) => void
  /** 一轮研究在跑时禁止再提交。后端并发上限 4，再发就是 503。 */
  disabled?: boolean
  /**
   * 聚焦输入框。
   *
   * 「新建会话」后要让用户能接着输入 —— 焦点得主动送过去。
   * 组件内部已经有 input 的 ref，这里只是把它透出去。
   */
  inputRef?: React.RefObject<HTMLInputElement | null>
  /**
   * 停止当前这一轮。
   *
   * 研究进行中时右下角那个圆按钮是「停止」而不是「发送」——设计稿
   * （MacV3.dc.html）明确画了这个状态。没给这个回调就画成发送。
   */
  onStop?: () => void
}

/**
 * 底部的追问输入框。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/research/MacV3.dc.html`：
 * 浮在底部的玻璃面板（22px 圆角）、上面一行 textarea、下面一行按钮
 * （左边加号与「/ 模板」、右边的圆形发送/停止键）、最底部一行免责文案。
 *
 * 与空状态那个居中大输入框（`ResearchEmpty`）是同一套外观——
 * 空状态时用那个（视觉重心在那里），研究开始后用这个（面板一长，
 * 居中的那个就跑到视口外了）。
 */
export function PromptInput({
  value,
  onChange,
  onSubmit,
  slashVisible,
  slashCommands,
  onSlashSelect,
  disabled = false,
  inputRef: externalRef,
  onStop,
}: PromptInputProps) {
  const t = useTranslations('research.promptInput')
  const localRef = useRef<HTMLInputElement | null>(null)
  // 外部 ref 与内部 ref 二选一：外部给了就用外部的（调用方要控制焦点），
  // 没给就用内部的。
  const inputRef = externalRef ?? localRef
  // popover 里当前高亮的行。-1 = 没有高亮（还没按过方向键）。
  const [activeIndex, setActiveIndex] = useState(-1)

  const submit = () => {
    const trimmed = value.trim()
    if (!trimmed || disabled) return
    onSubmit(trimmed)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // popover 打开时的键盘导航。
    //
    // 方向键移动高亮、Tab/Shift+Tab 在高亮行之间循环、Enter 选中。
    // 早期版本只有「Tab 选第一行」——弹层每一行都标着 Tab 提示，但 Tab
    // 永远落在第一行，且 Shift+Tab 被 preventDefault 吞掉（弹层按钮在 DOM
    // 里位于 input 之前，本来要靠 Shift+Tab 才能聚焦过去）。
    if (slashVisible && slashCommands.length > 0) {
      const last = slashCommands.length - 1
      if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault()
        setActiveIndex((i) => (i + 1) % slashCommands.length)
        return
      }
      if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
        e.preventDefault()
        setActiveIndex((i) => (i <= 0 ? last : i - 1))
        return
      }
      if (e.key === 'Enter' && activeIndex >= 0) {
        e.preventDefault()
        const cmd = slashCommands[activeIndex]
        if (cmd) onSlashSelect(cmd)
        return
      }
    }
    if (e.key === 'Escape' && slashVisible) {
      onChange('')
      setActiveIndex(-1)
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      submit()
    }
  }

  const running = disabled && onStop != null

  return (
    <div className="relative w-full">
      <SlashCommandPopover
        visible={slashVisible}
        commands={slashCommands}
        activeIndex={activeIndex}
        onSelect={onSlashSelect}
      />

      {/* 玻璃面板 */}
      <div className="rounded-composer bg-glass py-3.5 pr-3.5 pb-3 pl-5 shadow-glass backdrop-blur-[30px] backdrop-saturate-[1.7]">
        <label htmlFor="followup-ask" className="sr-only">
          {t('label')}
        </label>
        <input
          id="followup-ask"
          ref={inputRef}
          type="text"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          // 研究进行中 / 结束后的占位文案分别来自画板 MacV3 / ResearchDone。
          placeholder={disabled ? t('runningPlaceholder') : t('donePlaceholder')}
          className="h-10 w-full border-0 bg-transparent p-0 text-[15px] leading-6 text-title outline-none placeholder:text-body-tertiary disabled:cursor-not-allowed"
        />

        <div className="flex items-center gap-3.5">
          <button
            type="button"
            aria-label={t('addDocument')}
            className="flex h-[30px] w-[30px] items-center justify-center rounded-pill bg-transparent text-body-secondary transition-colors hover:bg-muted"
          >
            <Plus aria-hidden="true" size={20} strokeWidth={1.7} />
          </button>
          <span className="flex items-center gap-1.5 text-[13px] text-body-secondary">
            <kbd className="rounded-[5px] bg-sidebar-kbd px-1.5 text-[11px] leading-[18px] text-body">
              /
            </kbd>
            {t('templates')}
          </span>
          <span className="flex-1" />
          {running ? (
            <button
              type="button"
              onClick={onStop}
              aria-label={t('stop')}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-btn-primary shadow-[inset_0_1px_0_rgb(255_255_255/0.18)] transition-opacity hover:opacity-85 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]"
            >
              <span aria-hidden="true" className="h-[11px] w-[11px] rounded-[3px] bg-btn-primary-text" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={disabled || value.trim() === ''}
              aria-label={t('send')}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-btn-primary text-btn-primary-text transition-opacity disabled:opacity-30"
            >
              <SendIcon size={16} strokeWidth={2.3} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
