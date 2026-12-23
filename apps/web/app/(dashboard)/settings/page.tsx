'use client'

import { m } from 'motion/react'
import { useTranslations } from 'use-intl'

import { SaveBar } from '@/components/argus'
import { Toolbar } from '@/components/shell'
import { useUser } from '@/lib/auth'
import { enterVariants, staggerContainer } from '@/lib/motion'

import { ModelSection } from './components/ModelSection'
import { PreferencesSection } from './components/PreferencesSection'
import { ProfileSection } from './components/ProfileSection'
import { RetrievalSection } from './components/RetrievalSection'
import { SearchSection } from './components/SearchSection'
import { SettingsServicesSkeleton } from './components/SettingsSkeleton'
import { ServiceStatusOverview, type ServiceTile } from './components/ServiceStatusOverview'
import { indexHealth, summarizeModel, summarizeRetrieval, summarizeSearch } from './services'
import { useCredentials } from './useCredentials'
import { useCredentialsForm } from './useCredentialsForm'
import { useSettingsStatus } from './useSettingsStatus'
import { toVectorIndexDiagnostic } from './view'

/**
 * /settings —— 一整页，从上到下：个人资料、界面偏好、服务状态总览、三个服务分组；
 * 改动后底部浮出保存条（设计稿 `screens/settings/`）。
 *
 * ## 数据源
 *
 * - `GET /api/v1/settings/credentials` → 表单当前值与每把密钥的来历（`useCredentials`）。
 * - `GET /api/v1/settings/status` → 向量索引规模，用来判断检索索引是否正常
 *   （`useSettingsStatus`）。
 * - `GET /api/v1/me` → 个人资料。**不重复请求**：全局 `UserProvider` 已经拉过
 *   同一个端点，这里直接读 context。
 *
 * 保存后两个端点都要重拉：它们反映的是同一份配置，只刷一个会让用户看到
 * 「分组说已配置，总览说未配置」。
 *
 * 保存结果走底部保存条（有改动 / 保存成功 / 没有改动 / 保存失败带原因）。
 */
export default function SettingsPage() {
  const { requestId, result, reload } = useSettingsStatus()
  const credentialsState = useCredentials()
  const { user } = useUser()
  const t = useTranslations('settings')
  const tc = useTranslations('common')

  const reloadAll = () => {
    credentialsState.reload()
    reload()
  }

  const credentials = credentialsState.state.kind === 'ready' ? credentialsState.state.data : null

  const form = useCredentialsForm({
    credentials,
    onSaved: reloadAll,
  })

  // 状态接口：重拉期间继续用上一次成功的数据，不闪回「没取到」。
  const status = result.kind === 'ready' ? result.data : null
  const statusFailed = result.kind === 'error' && result.requestId === requestId
  const health = indexHealth(status ? toVectorIndexDiagnostic(status.vector_index) : null)

  const tiles: ServiceTile[] = credentials
    ? [
        { target: 'model', ...summarizeModel(credentials) },
        { target: 'retrieval', ...summarizeRetrieval(credentials, health) },
        { target: 'search', ...summarizeSearch(credentials) },
      ]
    : []

  return (
    <>
      <Toolbar title={t('title')} />

      {/* 外层给 48px 左右留白，内层最宽 760px 居中（画板就是这两层）。 */}
      <div className="w-full shrink-0 px-12 pb-[120px] pt-2">
        <m.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="mx-auto flex max-w-[760px] flex-col"
        >
          <m.div variants={enterVariants}>
            <ProfileSection user={user} />
          </m.div>

          <m.div variants={enterVariants} className="mb-7">
            <PreferencesSection />
          </m.div>

          {credentialsState.state.kind === 'loading' ? (
            <SettingsServicesSkeleton />
          ) : null}

          {credentialsState.state.kind === 'error' ? (
            <p role="alert" className="text-caution mt-7 text-[13.5px]">
              {t('credentialsLoadFailed', { message: credentialsState.state.message })}
              <button
                type="button"
                onClick={reloadAll}
                className="rounded-pill bg-muted text-title ml-3 px-3 py-1 text-[12.5px]"
              >
                {tc('retry')}
              </button>
            </p>
          ) : null}

          {statusFailed ? (
            <p role="alert" className="text-caution mt-7 text-[13.5px]">
              {t('statusLoadFailed')}
              <button
                type="button"
                onClick={reload}
                className="rounded-pill bg-muted text-title ml-3 px-3 py-1 text-[12.5px]"
              >
                {tc('retry')}
              </button>
            </p>
          ) : null}

          {credentials ? (
            <>
              <m.div variants={enterVariants}>
                <ServiceStatusOverview tiles={tiles} />
              </m.div>
              <m.div variants={enterVariants} className="mt-7">
                <ModelSection credentials={credentials} form={form} />
              </m.div>
              <m.div variants={enterVariants} className="mt-7">
                <RetrievalSection credentials={credentials} form={form} health={health} />
              </m.div>
              <m.div variants={enterVariants} className="mt-7">
                <SearchSection credentials={credentials} form={form} />
              </m.div>
            </>
          ) : null}
        </m.div>
      </div>

      {/* 保存条：贴着面板底部浮出（画板：底边距 28px、水平居中）。SaveBar 自己
          管 560px 宽和出入场动画，kind 为 null 时不显示；外壳常驻、不随结果
          挂载卸载（卸载会吃掉收起动画）。 */}
      <div className="sticky bottom-7 z-20 mx-auto w-full max-w-[560px] shrink-0">
        <SaveBar
          kind={form.barKind}
          count={form.dirtyCount}
          blocked={form.modelIssue ? t(`model.blocked.${form.modelIssue}`) : undefined}
          reason={form.failureReason ?? undefined}
          onSave={form.save}
          onDiscard={form.discard}
        />
      </div>
    </>
  )
}
