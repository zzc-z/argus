'use client'

import { useState } from 'react'
import type { ReactNode } from 'react'
import { Eye, EyeOff, Info, X } from 'lucide-react'

/**
 * 设置页里的一行（标签 + 控件）及其输入框。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/settings/SettingsPage.dc.html`：
 * 124px 标签列 + 控件列；输入框 32px 高、8px 圆角、0.5px 内描边，聚焦时
 * 描边加粗并带一圈 4px 光晕。描边色取标题文字色按比例混合，这样暗色主题
 * 自动跟着变，不用写两套色值。
 *
 * ## 密钥框为什么没有「替换」按钮
 *
 * 设计稿原话：「没有『替换』按钮，点进框里直接改」。密钥框默认打码
 * （`type="password"`），眼睛按钮切换明文；用户改过之后多一个清空按钮——
 * 清空是**放弃这次修改、保留原来的密钥**，不是把密钥删掉。
 *
 * 输入框的值由父组件给：本组件不存值，因为「用户动过哪些字段」是保存时
 * 决定提交什么的唯一依据（见 `useCredentialsForm`）。
 */

const BOX_BASE =
  'rounded-[8px] bg-surface shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_20%,transparent),inset_0_1px_2px_rgb(0_0_0/0.04)]'
const BOX_FOCUS_WITHIN =
  'focus-within:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--text-title)_70%,transparent),0_0_0_4px_color-mix(in_srgb,var(--text-title)_10%,transparent)]'
const BOX_FOCUS =
  'focus-visible:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--text-title)_70%,transparent),0_0_0_4px_color-mix(in_srgb,var(--text-title)_10%,transparent)]'
const ICON_BUTTON =
  'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[6px] transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-evidence'

export interface SettingsRowProps {
  label: string
  /** 标签指向的输入框 id。没有输入框的行（如「检索索引」）不传。 */
  htmlFor?: string
  children: ReactNode
}

/** 一行：左边标签，右边内容。 */
export function SettingsRow({ label, htmlFor, children }: SettingsRowProps) {
  const labelClass = 'pt-[7px] text-[13.5px] font-medium text-body'
  return (
    <div className="grid grid-cols-[124px_minmax(0,1fr)] gap-x-5 px-[18px] py-3.5">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelClass}>
          {label}
        </label>
      ) : (
        <span className={labelClass}>{label}</span>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** 输入框下面的说明文字。 */
export function FieldHint({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 text-[12.5px] leading-[18px] text-body-secondary">{children}</p>
}

export interface SettingsFieldProps {
  label: string
  id: string
  value: string
  placeholder?: string
  /** 密钥框：打码 + 眼睛 + 清空。 */
  secret?: boolean
  /** 窄框（设计稿的模型框是 300px）。 */
  narrow?: boolean
  onChange: (value: string) => void
  onFocus?: () => void
  onBlur?: () => void
  /** 放弃这次修改。只在用户改过之后才传。 */
  onClear?: () => void
  hint?: ReactNode
}

export function SettingsField({
  label,
  id,
  value,
  placeholder,
  secret = false,
  narrow = false,
  onChange,
  onFocus,
  onBlur,
  onClear,
  hint,
}: SettingsFieldProps) {
  const widthClass = narrow ? 'max-w-[300px]' : ''
  return (
    <SettingsRow label={label} htmlFor={id}>
      {secret ? (
        <SecretBox
          id={id}
          value={value}
          placeholder={placeholder}
          widthClass={widthClass}
          onChange={onChange}
          onFocus={onFocus}
          onBlur={onBlur}
          onClear={onClear}
        />
      ) : (
        <input
          id={id}
          type="text"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          className={`h-8 w-full px-[11px] text-[13px] text-title outline-none placeholder:text-body-tertiary ${BOX_BASE} ${BOX_FOCUS} ${widthClass}`}
        />
      )}
      {hint ? <FieldHint>{hint}</FieldHint> : null}
    </SettingsRow>
  )
}

interface SecretBoxProps {
  id: string
  value: string
  placeholder?: string
  widthClass: string
  onChange: (value: string) => void
  onFocus?: () => void
  onBlur?: () => void
  onClear?: () => void
}

/** 密钥框：默认打码，眼睛切换明文；改过之后带清空按钮。 */
function SecretBox({
  id,
  value,
  placeholder,
  widthClass,
  onChange,
  onFocus,
  onBlur,
  onClear,
}: SecretBoxProps) {
  const [revealed, setRevealed] = useState(false)
  return (
    <div
      className={`flex h-8 w-full items-center gap-1 pl-[11px] pr-1 ${BOX_BASE} ${BOX_FOCUS_WITHIN} ${widthClass}`}
    >
      <input
        id={id}
        type={revealed ? 'text' : 'password'}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        className="min-w-0 flex-1 border-0 bg-transparent text-[13px] tracking-[0.04em] text-title outline-none placeholder:tracking-normal placeholder:text-body-tertiary"
      />
      {onClear ? (
        <button
          type="button"
          onClick={onClear}
          aria-label="清空这次修改，保留原来的内容"
          className={`${ICON_BUTTON} text-body-tertiary`}
        >
          <X size={15} strokeWidth={2} />
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => setRevealed((prev) => !prev)}
        aria-label={revealed ? '隐藏密钥' : '显示密钥'}
        aria-pressed={revealed}
        className={`${ICON_BUTTON} bg-black/[0.05] text-body`}
      >
        {revealed ? <EyeOff size={16} strokeWidth={1.8} /> : <Eye size={16} strokeWidth={1.8} />}
      </button>
    </div>
  )
}

/**
 * 「这项由哪几个智能体使用」的悬停提示。
 *
 * 设计规范：智能体英文名只出现在悬停提示里。用可聚焦的按钮 + 纯 CSS
 * 显示，键盘聚焦同样弹出（不用 `title` 属性——它读屏与触屏都不可靠）。
 */
export function AgentHint({ names }: { names: string }) {
  return (
    <span className="group relative ml-1.5 inline-flex align-middle">
      <button
        type="button"
        aria-label={`由 ${names} 使用`}
        className="flex h-4 w-4 items-center justify-center rounded-full text-body-tertiary focus-visible:ring-2 focus-visible:ring-evidence"
      >
        <Info size={13} strokeWidth={2} />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-[8px] bg-glass px-2.5 py-1 text-[12px] text-title shadow-popover group-focus-within:block group-hover:block"
      >
        由 {names} 使用
      </span>
    </span>
  )
}
