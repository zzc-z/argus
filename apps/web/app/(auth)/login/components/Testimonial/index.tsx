import * as React from 'react'
import { useTranslations } from 'use-intl'
import styles from './index.module.css'

/**
 * Bottom testimonial block — customer quote + avatar + copyright row.
 */
export function Testimonial() {
  const t = useTranslations('auth.testimonial')
  return (
    <div className={styles.root}>
      <blockquote className={styles.quote}>{t('quote')}</blockquote>
      <div className={styles.meta}>
        <div className={styles.author}>
          <div className={styles.avatar}>L</div>
          <div>
            <div className={styles.authorName}>{t('author')}</div>
            <div className={`${styles.authorRole} font-code`}>
              Silicon Core Lab · Global Research
            </div>
          </div>
        </div>
        <div className={`${styles.copyright} font-code`}>© 2026 Argus Systems Inc.</div>
      </div>
    </div>
  )
}
