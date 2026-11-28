'use client'

import type { CredentialsV } from '@/lib/api/settings'

import { summarizeModel } from '../../services'
import type { CredentialsForm } from '../../useCredentialsForm'
import { AgentHint, SettingsField } from '../SettingsField'
import { ModelGlyph } from '../SettingsIcons'
import { ServiceSection } from '../ServiceSection'

/**
 * 模型服务（设计稿分组 1）：API 密钥、中转站地址、三个模型。
 *
 * 引用核对模型默认**跟随复杂任务模型**：后端用户没配 critic 时回落到
 * complex，回显的 `anthropic_critic_model` 因此等于复杂任务模型。
 * 这里把「相同」显示成空框 + 占位「跟随复杂任务模型」，保存时空 = 不改。
 * 用户要真的清掉自己配过的 critic 模型，把框清空再保存即发 `null`。
 *
 * 模型框是文本输入而不是设计稿的下拉：后端没有「可选模型列表」接口，
 * 中转站的模型 alias 也因站而异（见 `app/config.py` 的注释），写死一份
 * 列表会过期。
 */
export interface ModelSectionProps {
  credentials: CredentialsV
  form: CredentialsForm
}

const SAVED_KEY_HINT = '已保存，只显示掩码。直接输入新的密钥即可替换，留空表示不修改'
const EDITING_KEY_HINT = '点眼睛可以核对刚输入的密钥；清空则保留原来的密钥。保存后同样只显示掩码'

export function ModelSection({ credentials, form }: ModelSectionProps) {
  const criticPrefill =
    credentials.anthropic_critic_model === credentials.anthropic_complex_model
      ? ''
      : credentials.anthropic_critic_model

  return (
    <ServiceSection
      id="model"
      icon={<ModelGlyph size={16} />}
      title="模型服务"
      description="由 Anthropic 提供，用来理解问题、撰写报告、核对引用"
      badge={summarizeModel(credentials)}
    >
      <SettingsField
        label="API 密钥"
        id="k-model"
        secret
        placeholder="sk-ant-…"
        shared={credentials.masked_key_fields.includes('anthropic_api_key')}
        savedHint={SAVED_KEY_HINT}
        editingHint={EDITING_KEY_HINT}
        {...form.bind('anthropic_api_key', credentials.anthropic_api_key_value ?? '')}
      />
      <SettingsField
        label="中转站地址"
        id="relay"
        placeholder="https://你的中转站地址"
        hint="留空则使用 Anthropic 官方地址"
        {...form.bind('anthropic_base_url', credentials.anthropic_base_url_value ?? '')}
      />
      <SettingsField
        label="复杂任务模型"
        id="m-complex"
        model
        placeholder="claude-sonnet-5"
        hint="负责检索资料、撰写报告、校验引用"
        badge={<AgentHint names="Researcher、Writer、Critic" />}
        {...form.bind('anthropic_complex_model', credentials.anthropic_complex_model)}
      />
      <SettingsField
        label="简单任务模型"
        id="m-simple"
        model
        placeholder="claude-haiku-5-5"
        hint="负责拆解问题、分析、写摘要"
        badge={<AgentHint names="Supervisor、Analyst、Summarizer" />}
        {...form.bind('anthropic_default_model', credentials.anthropic_default_model)}
      />
      <SettingsField
        label="引用核对模型"
        id="m-critic"
        model
        placeholder="跟随复杂任务模型"
        hint="判断报告里每处引用是否真的支撑结论；不填则跟随复杂任务模型"
        {...form.bind('anthropic_critic_model', criticPrefill)}
      />
    </ServiceSection>
  )
}
