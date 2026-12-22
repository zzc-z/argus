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
 * 联网搜索（设计稿分组 3）：Tavily 与 Firecrawl 各一把密钥、一个地址。
 *
 * 画板只画了 Tavily 密钥一行，其余三行沿用同一套行样式。两个服务配一个就能用，
 * 都配时后端先用 Tavily、失败再换 Firecrawl（`apps/api/app/services/search.py`）。
 * 地址框只回显用户自己填的，不显示部署方的地址。
 *
 * 第一个框下面按状态给一条说明：用共享密钥时说明「在用共享的，填自己的即可覆盖」，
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
        label={t('tavilyKey')}
        id="k-search"
        secret
        placeholder="tvly-…"
        shared={credentials.masked_key_fields.includes('tavily_api_key')}
        editingHint={tf('editingKeyHint')}
        note={summary.state === 'ok' ? undefined : <SearchNote state={summary.state} />}
        {...form.bind('tavily_api_key', credentials.tavily_api_key_value ?? '')}
      />
      <SettingsField
        label={t('tavilyUrl')}
        id="tavily-url"
        placeholder="https://api.tavily.com"
        hint={t('urlHint')}
        {...form.bind('tavily_base_url', credentials.user_tavily_base_url ?? '')}
      />
      <SettingsField
        label={t('firecrawlKey')}
        id="k-firecrawl"
        secret
        placeholder="fc-…"
        shared={credentials.masked_key_fields.includes('firecrawl_api_key')}
        editingHint={tf('editingKeyHint')}
        {...form.bind('firecrawl_api_key', credentials.firecrawl_api_key_value ?? '')}
      />
      <SettingsField
        label={t('firecrawlUrl')}
        id="firecrawl-url"
        placeholder="https://api.firecrawl.dev"
        hint={t('urlHint')}
        roomy
        {...form.bind('firecrawl_base_url', credentials.user_firecrawl_base_url ?? '')}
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
