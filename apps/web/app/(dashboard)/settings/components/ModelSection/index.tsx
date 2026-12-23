'use client'

import { useState } from 'react'
import { useTranslations } from 'use-intl'

import type { CredentialsV } from '@/lib/api/settings'

import {
  isClaudeModel,
  normalizeModelUrl,
  OFFICIAL_URL,
  providerOf,
  WORKSPACE_PLACEHOLDER,
  type Provider,
} from '../../providers'
import { summarizeModel } from '../../services'
import type { CredentialsForm } from '../../useCredentialsForm'
import { ConnectionTest } from '../ConnectionTest'
import { ProviderPicker } from '../ProviderPicker'
import { AgentHint, SettingsField } from '../SettingsField'
import { ModelGlyph } from '../SettingsIcons'
import { ServiceSection } from '../ServiceSection'

/**
 * 模型服务：服务商、API 密钥、API 地址、三个模型、测试连接。
 *
 * 引用核对模型默认**跟随复杂任务模型**；复杂任务模型不是 Claude 时，简单任务模型也是。
 * 后端把跟随后的名字回显出来，这里显示成空框 + 占位「跟随复杂任务模型」，把框清空
 * 再保存即发 `null`（原值的算法在 `useCredentialsForm` 的 `SAVED_VALUE`）。
 *
 * 模型框以文本输入为主：后端没有「可选模型列表」接口，各家的模型名也不一样
 * （见 `app/config.py` 的注释），写死一份列表会过期。箭头里能选的是本页填过的名字。
 */
export interface ModelSectionProps {
  credentials: CredentialsV
  form: CredentialsForm
}

const URL_FIELD_ID = 'model-url'

export function ModelSection({ credentials, form }: ModelSectionProps) {
  const t = useTranslations('settings.model')
  const tf = useTranslations('settings.fields')
  const url = form.bind('anthropic_base_url')
  const complex = form.bind('anthropic_complex_model')
  const simple = form.bind('anthropic_default_model')
  const critic = form.bind('anthropic_critic_model')

  // 点「自定义」时地址还没变，按地址反推仍是原来那家，所以记下是对着哪个地址点的；
  // 地址一改，这个标记自动失效，回到按地址反推。
  const [customUrl, setCustomUrl] = useState<string | null>(null)
  const provider = providerOf(url.value)
  const selected = customUrl === url.value ? 'custom' : provider.id

  const pick = (next: Provider) => {
    if (next.id === 'custom') {
      setCustomUrl(url.value)
      document.querySelector<HTMLElement>(`#${URL_FIELD_ID}`)?.focus()
      return
    }
    setCustomUrl(null)
    url.onChange(next.url)
  }

  const names = [complex, simple, critic].map((field) => field.value.trim())
  const options = [...new Set(names)].filter((name) => name !== '')
  // 说出跟随的是哪个模型：填了和复杂任务模型相同的名字，保存后会变回「跟随」，
  // 只写「跟随复杂任务模型」看起来像没填上。
  const complexName = names[0] || provider.complexExample
  const followLabel = complexName ? t('follow', { model: complexName }) : t('followPlain')
  // 与后端一致：复杂任务模型是 Claude 时，没填的简单任务模型用部署默认的名字，不跟随。
  const simpleFollows = !isClaudeModel(complexName)
  const example = (name: string) => (name ? t('example', { model: name }) : t('exampleNone'))

  const urlMoved = form.isChanged('anthropic_base_url') && !form.isChanged('anthropic_api_key')

  return (
    <ServiceSection
      id="model"
      icon={<ModelGlyph size={16} />}
      title={t('title')}
      description={t('description')}
      badge={summarizeModel(credentials)}
    >
      <ProviderPicker selected={selected} onPick={pick} />
      <SettingsField
        label={tf('apiKey')}
        id="k-model"
        secret
        placeholder="sk-…"
        shared={credentials.masked_key_fields.includes('anthropic_api_key')}
        savedHint={urlMoved ? undefined : t('savedKeyHint')}
        editingHint={tf('editingKeyHint')}
        note={urlMoved ? <KeyReminder /> : undefined}
        {...form.bind('anthropic_api_key')}
      />
      <SettingsField
        label={tf('baseUrl')}
        id={URL_FIELD_ID}
        placeholder={OFFICIAL_URL}
        hint={t('requestUrl', {
          url: `${normalizeModelUrl(url.value) || OFFICIAL_URL}/v1/messages`,
        })}
        error={
          form.modelIssue === 'workspaceId'
            ? t('workspaceIdError', { placeholder: WORKSPACE_PLACEHOLDER })
            : undefined
        }
        {...url}
      />
      <SettingsField
        label={t('complex')}
        id="m-complex"
        model
        options={options}
        placeholder={example(provider.complexExample)}
        hint={t('complexHint')}
        badge={<AgentHint names={t('complexAgents')} />}
        error={form.modelIssue === 'modelName' ? t('modelNameError') : undefined}
        {...complex}
      />
      <SettingsField
        label={t('simple')}
        id="m-simple"
        model
        options={options}
        emptyOption={simpleFollows ? followLabel : undefined}
        placeholder={simpleFollows ? followLabel : example(provider.simpleExample ?? '')}
        hint={t('simpleHint')}
        badge={<AgentHint names={t('simpleAgents')} />}
        {...simple}
      />
      <SettingsField
        label={t('critic')}
        id="m-critic"
        model
        options={options}
        emptyOption={followLabel}
        placeholder={followLabel}
        hint={t('criticHint')}
        {...critic}
      />
      <ConnectionTest dirty={form.dirtyCount > 0} savedCount={form.savedCount} />
    </ServiceSection>
  )
}

/** 换了地址没换密钥：不提醒的话，旧密钥会被发给新服务商。 */
function KeyReminder() {
  const t = useTranslations('settings.model')
  return <p className="text-caution mt-1.5 text-[12.5px] leading-[18px]">{t('keyReminder')}</p>
}
