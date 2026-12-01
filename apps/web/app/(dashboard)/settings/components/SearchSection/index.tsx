'use client'

import { useTranslations } from 'use-intl'

import type { CredentialsV } from '@/lib/api/settings'

import { summarizeSearch, type ServiceState } from '../../services'
import type { CredentialsForm } from '../../useCredentialsForm'
import { SettingsField } from '../SettingsField'
import { KeyGlyph, SearchGlyph } from '../SettingsIcons'
import { ServiceSection } from '../ServiceSection'
import { StatusMark } from '../StatusMark'

/**
 * 联网搜索（设计稿分组 3）：Tavily 密钥。
 *
 * 框下面按状态给一条说明：用共享密钥时说明「在用共享的，填自己的即可覆盖」，
 * 没配时说明「研究只会用你的资料，不会搜公开网络」。
 */
export interface SearchSectionProps {
  credentials: CredentialsV
  form: CredentialsForm
}

export function SearchSection({ credentials, form }: SearchSectionProps) {
  const t = useTranslations('settings.search')
  const tf = useTranslations('settings.fields')
  const summary = summarizeSearch(credentials)
  return (
    <ServiceSection
      id="search"
      icon={<SearchGlyph size={16} />}
      title={t('title')}
      description={t('description')}
      badge={summary}
    >
      <SettingsField
        label={tf('apiKey')}
        id="k-search"
        secret
        placeholder={t('keyPlaceholder')}
        shared={summary.state === 'shared'}
        roomy
        note={summary.state === 'ok' ? undefined : <SearchNote state={summary.state} />}
        {...form.bind('tavily_api_key', credentials.tavily_api_key_value ?? '')}
      />
    </ServiceSection>
  )
}

/** 密钥框下的状态说明。自己的密钥不需要说明，调用方不渲染它。 */
function SearchNote({ state }: { state: ServiceState }) {
  const t = useTranslations('settings.search')
  if (state === 'shared') {
    return (
      <p className="bg-subtle text-control mt-2 flex items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] leading-[18px]">
        <KeyGlyph size={14} className="text-body-secondary shrink-0" />
        {t('sharedNote')}
      </p>
    )
  }
  return (
    <p className="bg-caution-bg text-body mt-2 flex items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] leading-[18px] shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--amber-text)_20%,transparent)] dark:shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--amber-text)_30%,transparent)]">
      <StatusMark state="warn" size={14} />
      <span>
        <span className="text-caution font-semibold">{t('missingTitle')}</span>
        {t('missingBody')}
      </span>
    </p>
  )
}
