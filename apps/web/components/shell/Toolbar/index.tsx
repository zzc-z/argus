'use client'

import { useTranslations } from 'use-intl'

/**
 * 新外壳的顶部工具栏。
 *
 * 逐项照设计稿 `docs/design/handoff/components/Toolbar.dc.html`（暗色对照
 * `dark/ToolbarDark.dc.html`）：54px 高、左 24px 右 14px 内边距、元素间距 6px；
 * 左边标题（14px/600）+ 可选下拉箭头；右边可选搜索框、可选「添加」按钮、
 * 胶囊按钮组（分享 / 更多）。
 *
 * 图标照搬画板的 SVG path：「更多」是三个实心圆点，lucide 的同名图标是
 * 描边圆，形状不一致。
 */
export interface ToolbarProps {
  /** 左侧标题（页面名）。 */
  title: string
  /** 标题前的上级页面名，显示成「上级 › 标题」。 */
  crumb?: string
  /** 是否显示「更多」按钮。没有可操作对象的页面（如找不到的空间）关掉。 */
  more?: boolean
  /** 标题后是否带下拉箭头。 */
  chevron?: boolean
  /** 是否显示分享按钮。默认不显示——后端没有分享功能。 */
  share?: boolean
  /** 是否显示搜索框。 */
  search?: boolean
  /** 搜索框占位文字。 */
  searchPlaceholder?: string
  /** 添加按钮的文字。空串 = 不显示这个按钮。 */
  addLabel?: string
  /** 添加按钮的点击。 */
  onAdd?: () => void
  /** 搜索框的输入。 */
  onSearch?: (value: string) => void
  /** 受控值。不传 = 搜索框自己管（行为不变）；传了页面才能从外面清空它。 */
  searchValue?: string
}

export function Toolbar({
  title,
  crumb = '',
  more = true,
  chevron = false,
  share = false,
  search = false,
  searchPlaceholder,
  addLabel = '',
  onAdd,
  onSearch,
  searchValue,
}: ToolbarProps) {
  const t = useTranslations('shell.toolbar')
  return (
    // sticky：面板自己滚（AppShell 的 overflow-y-auto），工具栏钉在面板顶部，
    // 内容在它下面滚走。z-10 保证它盖过滚上来的内容。
    <div className="sticky top-0 z-10 flex h-toolbar shrink-0 items-center gap-1.5 bg-panel pr-3.5 pl-6 text-title">
      <span className="min-w-0 truncate text-[14px] font-semibold">
        {crumb ? <span className="font-medium text-body-tertiary">{crumb} › </span> : null}
        {title}
      </span>
      {chevron ? (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="text-body-secondary"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      ) : null}

      <span className="flex-1" />

      {search ? (
        <label className="mr-1 flex h-[30px] w-[220px] items-center gap-[7px] rounded-pill bg-toolbar-search px-2.5 text-[13px] text-toolbar-search-text">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4-4" />
          </svg>
          <input
            type="search"
            placeholder={searchPlaceholder ?? t('search')}
            aria-label={searchPlaceholder ?? t('search')}
            value={searchValue}
            onChange={(e) => onSearch?.(e.target.value)}
            className="min-w-0 flex-1 border-0 bg-transparent text-title outline-none placeholder:text-toolbar-search-text"
          />
        </label>
      ) : null}

      {addLabel ? (
        <button
          type="button"
          onClick={onAdd}
          className="mr-1.5 flex h-[30px] items-center gap-1.5 rounded-pill bg-btn-primary pr-3.5 pl-[11px] text-[13px] font-medium text-btn-primary-text shadow-btn-primary"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          {addLabel}
        </button>
      ) : null}

      {share || more ? (
        <div className="flex h-8 items-center rounded-pill bg-toolbar-pill px-[3px] shadow-toolbar-pill">
          {share ? (
            <button
              type="button"
              aria-label={t('share')}
              className="flex h-7 w-8 items-center justify-center rounded-pill bg-transparent text-control"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
                <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
              </svg>
            </button>
          ) : null}
          {more ? (
            <button
              type="button"
              aria-label={t('more')}
              className="flex h-7 w-8 items-center justify-center rounded-pill bg-transparent text-control"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.7" />
                <circle cx="12" cy="12" r="1.7" />
                <circle cx="19" cy="12" r="1.7" />
              </svg>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
