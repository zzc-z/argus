'use client'

import { useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import { ChevronsGlyph, ClearGlyph, EyeGlyph, EyeOffGlyph, InfoBadgeGlyph } from '../SettingsIcons'

/**
 * 设置页里的一行（标签 + 控件）及其输入框。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/settings/SettingsPage.dc.html`：
 * 124px 标签列 + 控件列；输入框 32px 高、8px 圆角、0.5px 内描边，聚焦时
 * 描边加粗并带一圈 4px 光晕。描边色取标题文字色按比例混合，这样暗色主题
 * 自动跟着变，不用写两套色值。
 *
 * 注意：带聚焦阴影的框上不要写 `dark:shadow-*`——暗色变体的特异性更高，
 * 会把聚焦光晕盖掉。
 *
 * ## 密钥框为什么没有「替换」按钮
 *
 * 设计稿原话：「没有『替换』按钮，点进框里直接改」。密钥框有三种样子：
 *
 * - 没配（框是空的）：占位文字 + 可点的眼睛；
 * - 已保存、还没动：只显示掩码，眼睛是划掉的灰色、点不了
 *   （「已保存的密钥只显示掩码，输入新密钥后可以切换显示」）；
 * - 正在改：多一个清空按钮，眼睛可以切换明文。
 *
 * 清空是**放弃这次修改、保留原来的密钥**，不是把密钥删掉。
 *
 * 共享密钥（别人配的，框里只有占位串）在改之前按「没配」画：框里显示空，
 * 点进去 `onFocus` 会清掉占位串（见 `useCredentialsForm.bind`）。
 *
 * 输入框的值由父组件给：本组件不存值，因为「用户动过哪些字段」是保存时
 * 决定提交什么的唯一依据（见 `useCredentialsForm`）。
 */

const BOX_BASE =
  'rounded-[8px] bg-surface shadow-input'
const BOX_FOCUS_WITHIN =
  'focus-within:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--text-title)_70%,transparent),0_0_0_4px_color-mix(in_srgb,var(--text-title)_10%,transparent)]'
const BOX_FOCUS =
  'focus-visible:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--text-title)_70%,transparent),0_0_0_4px_color-mix(in_srgb,var(--text-title)_10%,transparent)]'
// 模型框：画板里是下拉按钮，描边比输入框略重、没有内阴影。
const SELECT_BASE =
  'rounded-[8px] bg-surface shadow-select'
const ICON_BUTTON =
  'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[6px] focus-visible:ring-2 focus-visible:ring-evidence'

const FIELDS_NS = 'settings.fields'

export interface SettingsRowProps {
  label: string
  /** 标签指向的输入框 id。没有输入框的行（如「检索索引」）不传。 */
  htmlFor?: string
  /** 末行：底部留 16px（画板里只有「检索索引」和联网搜索的密钥行是 16，其余 14）。 */
  roomy?: boolean
  /** 标签与内容首行对齐方式：内容首行不是 32px 高的框时用（画板是 3px）。 */
  labelTight?: boolean
  children: ReactNode
}

/** 一行：左边标签，右边内容。 */
export function SettingsRow({
  label,
  htmlFor,
  roomy = false,
  labelTight = false,
  children,
}: SettingsRowProps) {
  const labelClass = `${labelTight ? 'pt-[3px]' : 'pt-[7px]'} text-[13.5px] font-medium text-title`
  return (
    <div
      className={`grid grid-cols-[124px_minmax(0,1fr)] gap-x-5 px-[18px] pt-3.5 ${roomy ? 'pb-4' : 'pb-3.5'}`}
    >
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

/** 输入框下面的说明文字。`withBadge`：末尾跟一个 14px 的「i」徽标，两者同一行。 */
export function FieldHint({
  children,
  withBadge = false,
}: {
  children: ReactNode
  withBadge?: boolean
}) {
  return (
    <p
      className={`text-body-secondary mt-1.5 text-[12.5px] leading-[18px] ${withBadge ? 'flex items-center gap-[5px]' : ''}`}
    >
      {children}
    </p>
  )
}

/** 密钥框所处的样子，决定显示哪条说明。 */
type SecretMode = 'empty' | 'saved' | 'editing'

export interface SettingsFieldProps {
  label: string
  id: string
  value: string
  placeholder?: string
  /** 密钥框：打码 + 眼睛 + 清空。 */
  secret?: boolean
  /** 密钥是共享的（框里的值是占位串）：没改之前按「没配」画。 */
  shared?: boolean
  /** 下拉外观（画板的模型框是 300px 宽的下拉按钮）。 */
  model?: boolean
  /** 模型框箭头里可选的模型名。 */
  options?: string[]
  /** 模型框「不填」那一项的文字；不传就没有这一项。 */
  emptyOption?: string
  /** 值用次要的深灰（画板里「服务地址」是这个颜色）。 */
  quiet?: boolean
  /** 末行底部留 16px。 */
  roomy?: boolean
  onChange: (value: string) => void
  onFocus?: () => void
  onBlur?: () => void
  /** 放弃这次修改。只在用户改过之后才传。 */
  onClear?: () => void
  /** 普通框的说明。 */
  hint?: ReactNode
  /** 填的内容有问题：代替说明显示，并标记输入框无效。 */
  error?: string
  /** 密钥框「已保存、还没动」时的说明。 */
  savedHint?: ReactNode
  /** 密钥框「正在改」时的说明。 */
  editingHint?: ReactNode
  /** 带「i」徽标的说明（模型框）：说明文字之后紧跟的徽标。 */
  badge?: ReactNode
  /** 框下面的提示条（联网搜索的共享 / 未配置说明）。 */
  note?: ReactNode
}

function secretMode(touched: boolean, shown: string): SecretMode {
  if (touched) return 'editing'
  return shown === '' ? 'empty' : 'saved'
}

export function SettingsField({
  label,
  id,
  value,
  placeholder,
  secret = false,
  shared = false,
  model = false,
  options,
  emptyOption,
  quiet = false,
  roomy = false,
  onChange,
  onFocus,
  onBlur,
  onClear,
  hint,
  error,
  savedHint,
  editingHint,
  badge,
  note,
}: SettingsFieldProps) {
  const touched = onClear !== undefined
  const shown = secret && shared && !touched ? '' : value
  const mode = secretMode(touched, shown)
  const secretHints: Record<SecretMode, ReactNode> = {
    empty: null,
    saved: savedHint ?? null,
    editing: editingHint ?? null,
  }
  const text = secret ? secretHints[mode] : hint
  const errorId = error ? `${id}-error` : undefined
  const common = { id, value: shown, placeholder, errorId, onChange, onFocus, onBlur }

  return (
    <SettingsRow label={label} htmlFor={id} roomy={roomy}>
      {secret ? <SecretBox {...common} mode={mode} onClear={onClear} /> : null}
      {!secret && model ? (
        <ModelBox {...common} label={label} options={options} emptyOption={emptyOption} />
      ) : null}
      {!secret && !model ? <TextBox {...common} quiet={quiet} /> : null}
      <FieldMessage errorId={errorId} error={error} text={text} badge={badge} />
      {note}
    </SettingsRow>
  )
}

interface FieldMessageProps {
  errorId: string | undefined
  error: string | undefined
  text: ReactNode
  badge: ReactNode
}

/** 框下面那行：填错了显示错误，否则显示说明。 */
function FieldMessage({ errorId, error, text, badge }: FieldMessageProps) {
  if (error) {
    return (
      <p id={errorId} className="text-caution mt-1.5 text-[12.5px] leading-[18px]">
        {error}
      </p>
    )
  }
  if (!text && !badge) return null
  return (
    <FieldHint withBadge={badge !== undefined}>
      {text}
      {badge}
    </FieldHint>
  )
}

interface BoxProps {
  id: string
  value: string
  placeholder?: string
  /** 错误说明的元素 id。有它就是填错了。 */
  errorId?: string
  onChange: (value: string) => void
  onFocus?: () => void
  onBlur?: () => void
}

/** 普通文本框（各项服务的地址）。 */
function TextBox({
  id,
  value,
  placeholder,
  errorId,
  onChange,
  onFocus,
  onBlur,
  quiet,
}: BoxProps & { quiet: boolean }) {
  return (
    <input
      id={id}
      type="text"
      value={value}
      placeholder={placeholder}
      aria-invalid={errorId !== undefined}
      aria-describedby={errorId}
      onChange={(e) => onChange(e.target.value)}
      onFocus={onFocus}
      onBlur={onBlur}
      className={`placeholder:text-body-tertiary h-8 w-full px-[11px] text-[13px] outline-none ${quiet ? 'text-control' : 'text-title'} ${BOX_BASE} ${BOX_FOCUS}`}
    />
  )
}

/**
 * 模型框：左边直接输入，右边的双箭头点开能选。
 *
 * 后端没有可选模型列表，各家的模型名也不一样，所以主体是文本框，可选项只有
 * 本页填过的名字。箭头上盖一个透明的原生 `<select>`：键盘、读屏、弹层都由
 * 浏览器管，不用自己写一套下拉。
 */
function ModelBox({
  id,
  value,
  placeholder,
  errorId,
  onChange,
  onFocus,
  onBlur,
  label,
  options,
  emptyOption,
}: BoxProps & { label: string; options?: string[]; emptyOption?: string }) {
  const t = useTranslations(FIELDS_NS)
  const selected = value.trim()
  return (
    <div className="relative w-[300px] max-w-full">
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        aria-invalid={errorId !== undefined}
        aria-describedby={errorId}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        className={`text-title placeholder:text-toolbar-search-text h-8 w-full pl-[11px] pr-[30px] text-[13px] outline-none ${SELECT_BASE} ${BOX_FOCUS}`}
      />
      <select
        aria-label={t('pickModel', { label })}
        value={options?.includes(selected) ? selected : ''}
        onChange={(e) => onChange(e.target.value)}
        className="peer absolute inset-y-0 right-0 w-[30px] cursor-pointer opacity-0"
      >
        <option value="" hidden={emptyOption === undefined}>
          {emptyOption}
        </option>
        {options?.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <ChevronsGlyph
        size={12}
        className="text-body-secondary peer-hover:text-title peer-focus-visible:ring-evidence pointer-events-none absolute right-[9px] top-1/2 -translate-y-1/2 rounded-[3px] peer-focus-visible:ring-2"
      />
    </div>
  )
}

interface SecretBoxProps extends BoxProps {
  mode: SecretMode
  onClear?: () => void
}

/** 密钥框，三种样子见文件头。 */
function SecretBox({
  id,
  value,
  placeholder,
  mode,
  onChange,
  onFocus,
  onBlur,
  onClear,
}: SecretBoxProps) {
  const t = useTranslations(FIELDS_NS)
  const [revealed, setRevealed] = useState(false)
  const editing = mode === 'editing'
  // 打码字符的字距：已保存的掩码 .04em，输入新密钥时 .12em，明文和空框不加。
  const tracking = {
    empty: '',
    saved: 'tracking-[0.04em]',
    editing: revealed ? '' : 'tracking-[0.12em]',
  }[mode]
  return (
    <div
      className={`flex h-8 w-full items-center pl-[11px] pr-1 ${editing ? 'gap-1' : 'gap-2'} ${BOX_BASE} ${BOX_FOCUS_WITHIN}`}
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
        className={`text-title placeholder:text-body-tertiary min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none placeholder:tracking-normal ${tracking}`}
      />
      {editing ? (
        <button
          type="button"
          onClick={onClear}
          aria-label={t('clearKey')}
          className={`${ICON_BUTTON} cursor-pointer`}
        >
          <ClearGlyph size={15} />
        </button>
      ) : null}
      <EyeButton mode={mode} revealed={revealed} onToggle={() => setRevealed((prev) => !prev)} />
    </div>
  )
}

interface EyeButtonProps {
  mode: SecretMode
  revealed: boolean
  onToggle: () => void
}

/** 眼睛按钮。已保存且没动时只是个灰色摆设（画板：只显示掩码，输入新密钥后才能切换）。 */
function EyeButton({ mode, revealed, onToggle }: EyeButtonProps) {
  const t = useTranslations(FIELDS_NS)
  if (mode === 'saved') {
    return (
      <button
        type="button"
        disabled
        aria-label={t('showKey')}
        className={`${ICON_BUTTON} text-key-eye-muted cursor-default`}
      >
        <EyeOffGlyph size={16} />
      </button>
    )
  }
  const tone = mode === 'editing' ? 'bg-toolbar-search text-control' : 'text-toolbar-search-text'
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={revealed ? t('hideKey') : t('showKey')}
      aria-pressed={revealed}
      className={`${ICON_BUTTON} cursor-pointer ${tone}`}
    >
      {revealed ? <EyeOffGlyph size={16} /> : <EyeGlyph size={16} />}
    </button>
  )
}

/**
 * 「这项由哪几个智能体使用」的悬停提示（14px 的「i」徽标）。
 *
 * 设计规范：智能体英文名只出现在悬停提示里。用可聚焦的按钮 + 纯 CSS
 * 显示，键盘聚焦同样弹出（不用 `title` 属性——它读屏与触屏都不可靠）。
 */
export function AgentHint({ names }: { names: string }) {
  const t = useTranslations(FIELDS_NS)
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={t('usedBy', { names })}
        className="text-toolbar-search-text focus-visible:ring-evidence flex h-[14px] w-[14px] cursor-help items-center justify-center rounded-full focus-visible:ring-2"
      >
        <InfoBadgeGlyph />
      </button>
      <span
        role="tooltip"
        className="bg-glass text-title shadow-popover pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[12px] group-focus-within:block group-hover:block"
      >
        {t('usedBy', { names })}
      </span>
    </span>
  )
}
