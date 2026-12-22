'use client'

import { useTranslations } from 'use-intl'

import type { CredentialsV } from '@/lib/api/settings'

import { summarizeModel } from '../../services'
import type { CredentialsForm } from '../../useCredentialsForm'
import { AgentHint, SettingsField } from '../SettingsField'
import { ModelGlyph } from '../SettingsIcons'
import { ServiceSection } from '../ServiceSection'

/**
 * 模型服务（设计稿分组 1）：API 密钥、API 地址、三个模型。
 *
 * 引用核对模型默认**跟随复杂任务模型**：后端用户没配 critic 时回落到
 * complex，回显的 `anthropic_critic_model` 因此等于复杂任务模型。
 * 这里把「相同」显示成空框 + 占位「跟随复杂任务模型」，保存时空 = 不改。
 * 用户要真的清掉自己配过的 critic 模型，把框清空再保存即发 `null`。
 *
 * 模型框以文本输入为主：后端没有「可选模型列表」接口，各家的模型名也不一样
 * （见 `app/config.py` 的注释），写死一份列表会过期。箭头里能选的是本页填过的名字。
 */
export interface ModelSectionProps {
  credentials: CredentialsV
  form: CredentialsForm
}

export function ModelSection({ credentials, form }: ModelSectionProps) {
  const t = useTranslations('settings.model')
  const tf = useTranslations('settings.fields')
  const criticPrefill =
    credentials.anthropic_critic_model === credentials.anthropic_complex_model
      ? ''
      : credentials.anthropic_critic_model

  const complex = form.bind('anthropic_complex_model', credentials.anthropic_complex_model)
  const simple = form.bind('anthropic_default_model', credentials.anthropic_default_model)
  const critic = form.bind('anthropic_critic_model', criticPrefill)
  const names = [complex, simple, critic].map((field) => field.value.trim())
  const options = [...new Set(names)].filter((name) => name !== '')
  // 说出跟随的是哪个模型：填了和复杂任务模型相同的名字，保存后会变回「跟随」，
  // 只写「跟随复杂任务模型」看起来像没填上。
  const followLabel = t('criticFollow', { model: names[0] || 'claude-sonnet-5' })

  return (
    <ServiceSection
      id="model"
      icon={<ModelGlyph size={16} />}
      title={t('title')}
      description={t('description')}
      badge={summarizeModel(credentials)}
    >
      <SettingsField
        label={tf('apiKey')}
        id="k-model"
        secret
        placeholder="sk-ant-…"
        shared={credentials.masked_key_fields.includes('anthropic_api_key')}
        savedHint={t('savedKeyHint')}
        editingHint={tf('editingKeyHint')}
        {...form.bind('anthropic_api_key', credentials.anthropic_api_key_value ?? '')}
      />
      <SettingsField
        label={tf('baseUrl')}
        id="model-url"
        placeholder="https://api.anthropic.com"
        hint={t('baseUrlHint')}
        {...form.bind('anthropic_base_url', credentials.anthropic_base_url_value ?? '')}
      />
      <SettingsField
        label={t('complex')}
        id="m-complex"
        model
        options={options}
        placeholder="claude-sonnet-5"
        hint={t('complexHint')}
        badge={<AgentHint names={t('complexAgents')} />}
        {...complex}
      />
      <SettingsField
        label={t('simple')}
        id="m-simple"
        model
        options={options}
        placeholder="claude-haiku-5-5"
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
    </ServiceSection>
  )
}
