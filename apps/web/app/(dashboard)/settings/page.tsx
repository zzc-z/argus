'use client'

import { useState } from 'react'
import { m } from 'motion/react'

import { SaveBar } from '@/components/argus'
import { Toast } from '@/components/common/Toast'
import { Toolbar } from '@/components/shell'
import { useUser } from '@/lib/auth'
import { enterVariants, staggerContainer } from '@/lib/motion'

import { ModelSection } from './components/ModelSection'
import { ProfileSection } from './components/ProfileSection'
import { RetrievalSection } from './components/RetrievalSection'
import { SearchSection } from './components/SearchSection'
import { ServiceStatusOverview, type ServiceTile } from './components/ServiceStatusOverview'
import {
  indexHealth,
  summarizeModel,
  summarizeRetrieval,
  summarizeSearch,
} from './services'
import { useCredentials } from './useCredentials'
import { useCredentialsForm } from './useCredentialsForm'
import { useSettingsStatus } from './useSettingsStatus'
import { toVectorIndexDiagnostic } from './view'

/**
 * /settings —— 一整页，从上到下：个人资料、服务状态总览、三个服务分组；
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
 * 保存结果走底部保存条（有改动 / 保存成功 / 保存失败带原因）。「没有改动」
 * 保存条不画，改用一句提示。
 */
export default function SettingsPage() {
  const { requestId, result, reload } = useSettingsStatus()
  const credentialsState = useCredentials()
  const { user } = useUser()
  const [notice, setNotice] = useState<string | null>(null)

  const reloadAll = () => {
    credentialsState.reload()
    reload()
  }

  const credentials = credentialsState.state.kind === 'ready' ? credentialsState.state.data : null

  const form = useCredentialsForm({
    credentials,
    onSaved: reloadAll,
    onNoChange: () => setNotice('没有需要保存的改动'),
  })

  // 状态接口：重拉期间继续用上一次成功的数据，不闪回「没取到」。
  const status = result.kind === 'ready' ? result.data : null
  const statusFailed = result.kind === 'error' && result.requestId === requestId
  const health = indexHealth(status ? toVectorIndexDiagnostic(status.vector_index) : null)

  const tiles: ServiceTile[] = credentials
    ? [
        { target: 'model', name: '模型服务', ...summarizeModel(credentials) },
        { target: 'retrieval', name: '资料检索', ...summarizeRetrieval(credentials, health) },
        { target: 'search', name: '联网搜索', ...summarizeSearch(credentials) },
      ]
    : []

  return (
    <>
      <Toolbar title="设置" />

      <m.div
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
        className="mx-auto flex w-full max-w-[760px] shrink-0 flex-col gap-7 px-12 pb-[120px] pt-2"
      >
        <m.div variants={enterVariants}>
          <ProfileSection user={user} />
        </m.div>

        {credentialsState.state.kind === 'loading' ? (
          <p aria-busy="true" className="text-[13.5px] text-body-secondary">
            正在加载服务配置…
          </p>
        ) : null}

        {credentialsState.state.kind === 'error' ? (
          <p role="alert" className="text-[13.5px] text-caution">
            服务配置加载失败：{credentialsState.state.message}
            <button
              type="button"
              onClick={reloadAll}
              className="ml-3 rounded-pill bg-muted px-3 py-1 text-[12.5px] text-title"
            >
              重试
            </button>
          </p>
        ) : null}

        {statusFailed ? (
          <p role="alert" className="text-[13.5px] text-caution">
            索引状态加载失败，暂时无法判断检索索引是否正常
            <button
              type="button"
              onClick={reload}
              className="ml-3 rounded-pill bg-muted px-3 py-1 text-[12.5px] text-title"
            >
              重试
            </button>
          </p>
        ) : null}

        {credentials ? (
          <>
            <m.div variants={enterVariants}>
              <ServiceStatusOverview tiles={tiles} />
            </m.div>
            <m.div variants={enterVariants}>
              <ModelSection credentials={credentials} form={form} />
            </m.div>
            <m.div variants={enterVariants}>
              <RetrievalSection credentials={credentials} form={form} health={health} />
            </m.div>
            <m.div variants={enterVariants}>
              <SearchSection credentials={credentials} form={form} />
            </m.div>
          </>
        ) : null}
      </m.div>

      {/* 保存条：贴着面板底部浮出。SaveBar 内部自带出入场动画，
          kind 取 nochange 时它什么都不画，所以外壳常驻、不随结果挂载卸载
          （卸载会吃掉收起动画）。 */}
      <div className="sticky bottom-7 z-20 mx-auto w-[560px] max-w-full shrink-0 px-4">
        <SaveBar
          kind={form.barKind ?? 'nochange'}
          count={form.dirtyCount}
          reason={form.failureReason ?? undefined}
          onSave={form.save}
          onDiscard={form.discard}
        />
      </div>

      <Toast message={notice} tone="info" onDismiss={() => setNotice(null)} />
    </>
  )
}
