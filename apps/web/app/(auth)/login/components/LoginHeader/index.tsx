'use client'

import * as React from 'react'
import { ArgusMark } from '@/components/common/ArgusMark'
import { IconSpan } from '@/components/common/IconSpan'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { useLocale, useTranslations } from 'use-intl'
import { useSetLocale } from '@/lib/i18n/setLocaleContext'
import styles from './index.module.css'

/**
 * Login page top header — left: brand + version chip; right: docs + language.
 * 1:1 extracted from argus_3/code.html.
 */
export function LoginHeader() {
  const t = useTranslations('auth.header')
  const locale = useLocale()
  const setLocale = useSetLocale()
  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <ArgusMark size={20} />
        <div className={styles.brandText}>
          <span
            className={`${styles.brandName} font-headline-md font-semibold tracking-tight`}
          >
            Argus
          </span>
          <span className={`${styles.versionChip} font-label-sm font-medium tracking-tight`}>
            v2.4 Tech Preview
          </span>
        </div>
      </div>

      <nav className={styles.utility}>
        <a className={`${styles.utilityLink} hidden text-xs font-medium sm:flex`} href="#">
          <IconSpan name="help" size={15} className="text-outline" />
          <span>{t('docs')}</span>
        </a>
        <span className={`${styles.utilitySep} font-code hidden text-xs sm:inline`}>/</span>
        <button
          type="button"
          className={`${styles.langBtn} text-xs`}
          aria-label={t('switchLanguage')}
          onClick={() => setLocale(locale === 'en' ? 'zh-CN' : 'en')}
        >
          <IconSpan name="translate" size={14} />
          <span>{t('langLabel')}</span>
        </button>
        <span className={`${styles.utilitySep} font-code hidden text-xs sm:inline`}>/</span>
        <ThemeToggle />
      </nav>
    </header>
  )
}
