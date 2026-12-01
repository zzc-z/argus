'use client'

/**
 * Dashboard page (Research Dashboard) — body only.
 * Sidebar + TopBar are owned by (dashboard)/layout.tsx; this page renders
 * only the inner content via the shared PageLayout.
 *
 * Composition:
 *   1. PageLayout header — title + DAG Cluster chip + greeting + 3 actions
 *   2. KPI grid (4 cards) — KpiCard
 *   3. RecentActivity — 最近报告活动流
 *   4. Explore grid — 最近报告卡片，点进去进 /report/{id}
 *
 * ## 数据源
 *
 *   - `GET /api/v1/dashboard`        → KPI 数字、最近报告
 *   - `GET /api/v1/settings/status`  → 向量化完成率、外部能力就绪数
 *
 * 原先这里是 `mock.ts` 里的一整页假数据（4 张 KPI 磁贴 + 8 条活动 +
 * 5 条订阅 + 3 张报告卡），数字全是编的。假数据已删。
 *
 * ## 加载态 / 错误态
 *
 * 沿用 reports 页的「结果 + 它属于哪次请求」判别联合：加载中与否从
 * `state.loadedFor !== reloadToken` **推导**出来，而不是在 effect 里同步
 * `setState({loading})`——那个写法触发级联渲染
 * （React 的 `react-hooks/set-state-in-effect` 规则会报）。
 */

import * as React from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { PageLayout } from '@/components/common/PageLayout'
import { useUser } from '@/lib/auth'
import {
  fetchDashboard,
  fetchSettingsStatus,
  type DashboardV,
  type SettingsStatusV,
} from '@/lib/api/dashboard'

import { KpiCard } from './components/KpiCard'
import { RecentActivity } from './components/RecentActivity'
import { ExploreGrid } from './components/ExploreGrid'
import { formatToday, toActivities, toExploreReports, toKpis } from './view'
import styles from './page.module.css'

/**
 * 加载结果 + 它属于哪次请求。
 *
 * `loadedFor` 存的是发起请求时的 `reloadToken`；token 变了但结果还没回来
 * （或失败）时，页面显示加载态而不是旧数据。
 */
type LoadState =
  | { kind: 'error'; message: string; loadedFor: number }
  | {
      kind: 'ready'
      dashboard: DashboardV
      /** 系统状态拉不到时为 null——KPI 少了完成率，其余照常。 */
      settings: SettingsStatusV | null
      /** 客户端取到的当前时间，用于页头的日期。 */
      today: Date
      loadedFor: number
    }

export default function DashboardPage() {
  const { user } = useUser()
  const t = useTranslations('dashboard.page')
  const tView = useTranslations('dashboard.view')
  const locale = useLocale()
  const [state, setState] = React.useState<LoadState | null>(null)
  const [reloadToken, setReloadToken] = React.useState(0)

  React.useEffect(() => {
    const controller = new AbortController()

    void (async () => {
      try {
        const dashboard = await fetchDashboard(controller.signal)
        // 系统状态是锦上添花：拉不到不该让整页报错，缺的那块降级即可。
        const settings = await fetchSettingsStatus(controller.signal).catch(() => null)
        if (controller.signal.aborted) return
        setState({ kind: 'ready', dashboard, settings, today: new Date(), loadedFor: reloadToken })
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        // 兜底文案在渲染时按当前语言取（空串 → loadFailedFallback），effect 里不依赖 t。
        setState({
          kind: 'error',
          message: err instanceof Error ? err.message : '',
          loadedFor: reloadToken,
        })
      }
    })()

    return () => controller.abort()
  }, [reloadToken])

  // 加载中：还没结果，或结果是上一次请求的。
  const loading = state === null || state.loadedFor !== reloadToken
  const ready = state?.kind === 'ready' && state.loadedFor === reloadToken ? state : null
  const failed = state?.kind === 'error' && state.loadedFor === reloadToken ? state : null

  const greeting = t('greeting', { name: user?.display_name ?? t('defaultName') })

  return (
    <PageLayout
      header={{
        title: t('title'),
        enLabel: 'DAG Cluster v2.4',
        meta: [
          { text: greeting, emphasis: true },
          { text: ready ? formatToday(ready.today, locale) : '—' },
          { text: t('topologyReady'), dot: 'success' },
        ],
        actions: [
          { icon: 'notifications', ariaLabel: t('notifications') },
          { label: t('preferences'), icon: 'tune', variant: 'secondary' },
          {
            label: t('newResearch'),
            icon: 'add',
            variant: 'primary',
            href: '/explore',
            shortcut: '⌘N',
            shortcutTone: 'dark',
          },
        ],
      }}
    >
      {loading && <p className="text-body-sm text-secondary">{t('loading')}</p>}

      {failed && (
        <p role="alert" className="text-body-sm text-error">
          {t('loadFailed', { message: failed.message || t('loadFailedFallback') })}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => setReloadToken((t) => t + 1)}
          >
            {t('retry')}
          </button>
        </p>
      )}

      {ready && (
        <>
          <section className={styles.kpiGrid}>
            {toKpis(ready.dashboard, ready.settings, tView).map((k) => (
              <KpiCard key={k.id} kpi={k} />
            ))}
          </section>

          <RecentActivity items={toActivities(ready.dashboard.recent_reports, tView)} />

          <ExploreGrid reports={toExploreReports(ready.dashboard.recent_reports, tView)} />
        </>
      )}
    </PageLayout>
  )
}
