'use client'

/**
 * /error-500 — server-fault diagnostics page.
 *
 * 与 /error-404 共用同一套组件（不另起一套布局），但换成 500 的文案与
 * 真实诊断信息。
 *
 * ## 原来这里是什么
 *
 * 一整套编造的集群故障叙事：「DAG 集群：14 节点活跃 · 探针降级巡检中」、
 * 「Argus 已暂停写入并准备回滚」、拓扑图，以及 ⌘K 时弹一个
 * `window.alert('正在呼出全局命令面板')` ——那个命令面板**根本不存在**，
 * 弹出来只有一句话。
 *
 * 现在只保留两件真事：
 * 1. 后端 liveness 探针的结果（`/api/v1/healthz`）
 * 2. 这次访问的真实运行时信息（路径、UA、时间、trace id）
 */

import * as React from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'use-intl'

import { ErrorHeader } from '@/app/(dashboard)/error-404/components/ErrorHeader'
import { ErrorDisplay } from '@/app/(dashboard)/error-404/components/ErrorDisplay'
import { TraceIdBar } from '@/app/(dashboard)/error-404/components/TraceIdBar'
import { ActionGroup } from '@/app/(dashboard)/error-404/components/ActionGroup'
import { TelemetryDrawer } from '@/app/(dashboard)/error-404/components/TelemetryDrawer'
import { StatusFooter } from '@/app/(dashboard)/error-404/components/StatusFooter'
import type { TelemetrySnapshot } from '@/app/(dashboard)/error-404/mock'

import { useHealthProbe, useHealthStatusText } from '@/lib/api/health'
import styles from './page.module.css'

/** trace id：页面加载时生成一次，之后保持不变。 */
function makeTraceId(): string {
  const rand = Math.random().toString(16).slice(2, 10)
  return `argus_err_500_${rand}`
}

export default function Error500Page() {
  const pathname = usePathname()
  const [traceId] = React.useState(makeTraceId)
  // 时间戳同样固定在首次渲染——render 期间读时钟会拿到不同的值。
  const [epoch] = React.useState(() => Date.now())
  const health = useHealthProbe()
  const serviceStatus = useHealthStatusText(health)
  const t = useTranslations('errorPages')

  const snapshot = React.useMemo<TelemetrySnapshot>(
    () => ({
      status: 500,
      targetUri: pathname,
      epoch,
      occurredAt: new Date(epoch).toISOString(),
      path: pathname,
      userAgent: typeof navigator === 'undefined' ? t('unknownUserAgent') : navigator.userAgent,
      backendProbe: health.kind === 'ready' ? serviceStatus : null,
      traceId,
      suggestion: t('serverError.suggestion'),
      summary: t('serverError.summary'),
    }),
    [epoch, health.kind, pathname, serviceStatus, t, traceId],
  )

  return (
    <div className={styles.shell}>
      <ErrorHeader serviceStatus={serviceStatus} />

      <div className={styles.center}>
        <ErrorDisplay title={t('serverError.title')} subtitle={t('serverError.subtitle')} />
        <TraceIdBar traceId={traceId} path={pathname} />
        <ActionGroup />
      </div>

      <TelemetryDrawer snapshot={snapshot} />

      <StatusFooter serviceStatus={serviceStatus} />
    </div>
  )
}
