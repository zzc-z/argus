import * as React from 'react'
import { useTranslations } from 'use-intl'
import { IconSpan } from '@/components/common/IconSpan'
import styles from './index.module.css'

/**
 * Streaming synthesis terminal view inside the DAG card.
 * Two static agent messages + an animated caret.
 */
export function LiveTerminal() {
  const t = useTranslations('auth.terminal')
  return (
    <div className={`${styles.terminal} font-code`}>
      <div className={styles.head}>
        <span className={styles.headLeft}>
          <IconSpan name="terminal" size={13} className="text-purple-400" />
          <span>live-stream // report_gen_task_892b.md</span>
        </span>
        <span className={styles.live}>{t('live')}</span>
      </div>
      <p className={styles.line}>
        <span className={styles.agentTag}>» [Agent-02]:</span> {t('agentLine')}
      </p>
      <p className={styles.line}>
        <span className={styles.systemTag}>» [System]:</span> {t('systemLine')}
        <span className={styles.caret} />
      </p>
    </div>
  )
}
