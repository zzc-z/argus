import * as React from 'react'
import { useTranslations } from 'use-intl'
import { IconSpan } from '@/components/common/IconSpan'
import styles from './index.module.css'

const BADGES = [
  { icon: 'verified_user', label: 'isolation' },
  { icon: 'bolt', label: 'zeroRetention' },
  { icon: 'security', label: 'soc2' },
] as const

/**
 * Bottom-left three trust micro-badges. Single source for the row,
 * rendered as a flex with / separators (semantic delimiter, not a control).
 */
export function TrustBadges() {
  const t = useTranslations('auth.badges')
  return (
    <footer className={`${styles.root} font-label-sm text-secondary`}>
      {BADGES.map((b, i) => (
        <React.Fragment key={b.icon}>
          <div className={styles.badge}>
            <IconSpan name={b.icon} size={15} className="text-primary-container" />
            <span>{t(b.label)}</span>
          </div>
          {i < BADGES.length - 1 && <span className={styles.sep}>/</span>}
        </React.Fragment>
      ))}
    </footer>
  )
}
