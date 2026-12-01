'use client'

import * as React from 'react'
import { useTranslations } from 'use-intl'
import { IconSpan } from '@/components/common/IconSpan'
import { useTheme } from '@/lib/theme/themeContext'
import styles from './index.module.css'

/**
 * Light/Dark theme toggle button（登录页顶栏）。
 *
 * 主题由根 layout 按 cookie 服务端直出 `<html data-theme>`（lib/theme），
 * 首屏就是用户的主题，不闪；这里只读当前值、点击时交给 ThemeProvider 切换并写 cookie。
 * 图标用 Material Symbols `light_mode` / `dark_mode`（经 IconSpan，见 §13）。
 */
export function ThemeToggle() {
  const t = useTranslations('argus.themeToggle')
  const { theme, setTheme } = useTheme()

  function toggle() {
    setTheme(theme === 'light' ? 'dark' : 'light')
  }

  return (
    // oxlint-disable-next-line github/a11y-no-title-attribute -- 原有的悬停提示，本次只翻译文案；可访问名由 aria-label 提供
    <button
      type="button"
      onClick={toggle}
      className={styles.toggle}
      aria-label={theme === 'light' ? t('toDark') : t('toLight')}
      title={theme === 'light' ? t('toDark') : t('toLight')}
    >
      <IconSpan name={theme === 'light' ? 'dark_mode' : 'light_mode'} size={16} />
    </button>
  )
}
