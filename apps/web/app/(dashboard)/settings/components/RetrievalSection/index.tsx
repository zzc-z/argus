'use client'

import Link from 'next/link'
import { useTranslations } from 'use-intl'

import type { CredentialsV } from '@/lib/api/settings'

import { summarizeRetrieval, type IndexHealth } from '../../services'
import type { CredentialsForm } from '../../useCredentialsForm'
import { FieldHint, SettingsField, SettingsRow } from '../SettingsField'
import { RetrievalGlyph } from '../SettingsIcons'
import { ServiceSection } from '../ServiceSection'
import { StatusMark } from '../StatusMark'

/**
 * 资料检索服务（设计稿分组 2）：嵌入密钥、服务地址、检索索引状态。
 *
 * 嵌入**模型名**不在这里：它是部署级的，向量索引全库共享且维度写死在
 * 建表 DDL 里，用户不能改（见根 CLAUDE.md §6）。
 *
 * 检索索引的状态用真实数据：已嵌入切片数对切片总数（来自
 * `GET /settings/status`）。设计稿「有 [N] 份资料的索引有告警」里的 N 是
 * 资料份数，后端只给切片数，所以文案改成「还有 N 个切片没建立检索索引」。
 */
export interface RetrievalSectionProps {
  credentials: CredentialsV
  form: CredentialsForm
  health: IndexHealth
}

const RETRIEVAL_NS = 'settings.retrieval'

export function RetrievalSection({ credentials, form, health }: RetrievalSectionProps) {
  const t = useTranslations(RETRIEVAL_NS)
  const tf = useTranslations('settings.fields')
  // 头部胶囊只说密钥来历，不带索引——索引状态在最下面那行单独说。
  const keySummary = summarizeRetrieval(credentials, { state: 'unknown', pending: 0, total: 0 })

  return (
    <ServiceSection
      id="retrieval"
      icon={<RetrievalGlyph size={16} />}
      title={t('title')}
      description={t('description')}
      badge={keySummary}
    >
      <SettingsField
        label={tf('apiKey')}
        id="k-embedding"
        secret
        placeholder="sk-…"
        shared={credentials.masked_key_fields.includes('embedding_api_key')}
        savedHint={t('savedKeyHint')}
        // 画板只画了「已保存」一种；改密钥时的说明沿用模型服务那条 [未核实：画板没画这一态]。
        editingHint={tf('editingKeyHint')}
        {...form.bind('embedding_api_key', credentials.embedding_api_key_value ?? '')}
      />
      <SettingsField
        label={t('baseUrl')}
        id="emb-url"
        placeholder={t('baseUrlPlaceholder')}
        quiet
        {...form.bind('embedding_base_url', credentials.embedding_base_url_value ?? '')}
      />
      <SettingsRow label={t('index')} labelTight roomy>
        <IndexStatus health={health} keyMissing={keySummary.state === 'warn'} />
      </SettingsRow>
    </ServiceSection>
  )
}

function LibraryLink() {
  const t = useTranslations(RETRIEVAL_NS)
  return (
    <Link
      href="/library"
      className="text-title focus-visible:ring-evidence text-[12.5px] focus-visible:ring-2"
    >
      {t('viewLibrary')}
    </Link>
  )
}

/** 检索索引一行：正常 / 告警 / 没取到。 */
function IndexStatus({ health, keyMissing }: { health: IndexHealth; keyMissing: boolean }) {
  const t = useTranslations(RETRIEVAL_NS)
  if (health.state === 'warn') {
    return (
      <div className="bg-caution-bg flex items-center gap-3 rounded-[10px] px-3 py-2.5 shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--amber-text)_20%,transparent)] dark:shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--amber-text)_30%,transparent)]">
        <StatusMark state="warn" size={18} />
        <div className="text-body min-w-0 flex-1 text-[12.5px] leading-[19px]">
          <div className="text-caution font-semibold">
            {t('pending', { count: health.pending })}
          </div>
          <div>{t('pendingHint')}</div>
        </div>
        <Link
          href="/library"
          className="bg-surface text-title focus-visible:ring-evidence flex h-7 shrink-0 items-center rounded-[8px] px-[11px] text-[12.5px] font-medium shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_15%,transparent),0_1px_2px_rgb(0_0_0/0.06)] focus-visible:ring-2"
        >
          {t('goLibrary')}
        </Link>
      </div>
    )
  }
  if (health.state === 'unknown') {
    return <FieldHint>{t('unknown')}</FieldHint>
  }
  const text = health.total === 0 ? t('emptyHint') : t('allIndexedHint')
  return (
    <>
      <div className="flex items-center gap-2">
        <StatusMark state="ok" size={18} />
        <span className="text-evidence-text text-[13.5px] font-semibold">
          {health.total === 0 ? t('empty') : t('healthy')}
        </span>
        <span className="flex-1" />
        <LibraryLink />
      </div>
      <FieldHint>{keyMissing ? t('keyMissing') : text}</FieldHint>
    </>
  )
}
