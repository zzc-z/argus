'use client'

import { Languages } from 'lucide-react'
import { useLocale, useTranslations } from 'use-intl'

import { toLocale } from '@/lib/i18n/config'
import { useSetLocale } from '@/lib/i18n/setLocaleContext'

import { SettingsRow } from '../SettingsField'
import { ChevronsGlyph } from '../SettingsIcons'

/**
 * 界面偏好：目前只有界面语言。
 *
 * 选了立即生效（`useSetLocale` 写 cookie 并刷新服务端部分），不进保存条——
 * 保存条只管提交到后端的服务配置。头部与白卡的写法照 `ServiceSection`，
 * 但没有右上角的状态胶囊。
 */
const CARD_SHADOW =
  'shadow-[0_0_0_0.5px_var(--ring),0_1px_3px_rgb(20_22_26/0.04)] dark:shadow-[0_0_0_0.5px_var(--ring),0_1px_3px_rgb(0_0_0/0.12)]'

export function PreferencesSection() {
  const t = useTranslations('settings.preferences')
  const locale = useLocale()
  const setLocale = useSetLocale()

  return (
    <section aria-labelledby="h-preferences">
      <header className="flex items-center gap-3 px-1 pb-2.5">
        <span
          aria-hidden="true"
          className="bg-muted text-control flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px]"
        >
          <Languages size={16} strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1">
          <span id="h-preferences" className="text-title block text-[15px] font-semibold">
            {t('title')}
          </span>
          <span className="text-body-secondary block text-[12.5px]">{t('description')}</span>
        </span>
      </header>
      <div className={`rounded-card bg-surface ${CARD_SHADOW}`}>
        <SettingsRow label={t('language')} htmlFor="ui-language" roomy>
          <div className="relative w-[300px] max-w-full">
            <select
              id="ui-language"
              value={locale}
              onChange={(e) => setLocale(toLocale(e.target.value))}
              className="text-title rounded-[8px] bg-surface shadow-select h-8 w-full cursor-pointer appearance-none pl-[11px] pr-[30px] text-[13px] outline-none focus-visible:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--text-title)_70%,transparent),0_0_0_4px_color-mix(in_srgb,var(--text-title)_10%,transparent)]"
            >
              <option value="zh-CN" lang="zh-CN">
                {t('zh')}
              </option>
              <option value="en" lang="en">
                {t('en')}
              </option>
            </select>
            <ChevronsGlyph
              size={12}
              className="text-body-secondary pointer-events-none absolute right-[9px] top-1/2 -translate-y-1/2"
            />
          </div>
        </SettingsRow>
      </div>
    </section>
  )
}
