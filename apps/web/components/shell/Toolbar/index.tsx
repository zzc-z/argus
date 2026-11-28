'use client'

import { IconSpan } from '@/components/common/IconSpan'

/**
 * 新外壳的顶部工具栏。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/components/Toolbar.dc.html`：
 * 54px 高、左边标题加下拉箭头、右边搜索框 / 添加按钮 / 胶囊按钮组。
 *
 * 配色走设计 token。工具栏底色是内容面板色（--bg-panel），不是窗口底色。
 */
export interface ToolbarProps {
  /** 左侧标题（页面名）。 */
  title: string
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
}

export function Toolbar({
  title,
  chevron = false,
  share = false,
  search = false,
  searchPlaceholder = '搜索',
  addLabel = '',
  onAdd,
  onSearch,
}: ToolbarProps) {
  return (
    // sticky：面板自己滚（AppShell 的 overflow-y-auto），工具栏钉在面板顶部，
    // 内容在它下面滚走。z-10 保证它盖过滚上来的内容。
    <div className="sticky top-0 z-10 flex h-toolbar shrink-0 items-center gap-1.5 bg-panel pl-6 pr-3.5">
      <span className="whitespace-nowrap text-[14px] font-semibold text-title">{title}</span>
      {chevron ? (
        <IconSpan name="unfold_more" size={14} className="text-body-secondary" />
      ) : null}

      <span className="flex-1" />

      {search ? (
        <label className="mr-1 flex h-[30px] w-[220px] items-center gap-[7px] rounded-pill bg-black/[0.05] px-2.5 text-[13px] text-body-tertiary">
          <IconSpan name="search" size={14} />
          <input
            type="search"
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            onChange={(e) => onSearch?.(e.target.value)}
            className="min-w-0 flex-1 border-0 bg-transparent text-title outline-none"
          />
        </label>
      ) : null}

      {addLabel ? (
        <button
          type="button"
          onClick={onAdd}
          className="mr-1.5 flex h-[30px] items-center gap-1.5 rounded-pill bg-btn-primary px-3.5 pl-2.5 text-[13px] font-medium text-btn-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_2px_6px_rgb(20_22_26/0.14)]"
        >
          <IconSpan name="add" size={14} />
          {addLabel}
        </button>
      ) : null}

      <div className="flex h-8 items-center rounded-pill bg-glass px-[3px] shadow-[0_0_0_0.5px_rgb(0_0_0/0.16),inset_0_1px_0_#fff,inset_0_-1px_0_rgb(0_0_0/0.05),0_2px_8px_rgb(20_22_26/0.08)]">
        {share ? (
          <button
            type="button"
            aria-label="分享"
            className="flex h-7 w-8 items-center justify-center rounded-pill bg-transparent text-body transition-colors hover:bg-muted"
          >
            <IconSpan name="upload" size={16} />
          </button>
        ) : null}
        <button
          type="button"
          aria-label="更多"
          className="flex h-7 w-8 items-center justify-center rounded-pill bg-transparent text-body transition-colors hover:bg-muted"
        >
          <IconSpan name="more_horiz" size={16} />
        </button>
      </div>
    </div>
  )
}
