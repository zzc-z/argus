'use client'

import Link from 'next/link'
import { ArrowRight, Database } from 'lucide-react'

import type { CredentialsV } from '@/lib/api/settings'

import { summarizeRetrieval, type IndexHealth } from '../../services'
import type { CredentialsForm } from '../../useCredentialsForm'
import { FieldHint, SettingsField, SettingsRow } from '../SettingsField'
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

export function RetrievalSection({ credentials, form, health }: RetrievalSectionProps) {
  // 头部胶囊只说密钥来历，不带索引——索引状态在最下面那行单独说。
  const keySummary = summarizeRetrieval(credentials, { state: 'unknown', pending: 0, total: 0 })

  return (
    <ServiceSection
      id="retrieval"
      icon={<Database size={16} strokeWidth={1.8} />}
      title="资料检索服务"
      description="把你资料库里的资料建立成检索索引，研究时才能找到并引用"
      badge={keySummary}
    >
      <SettingsField
        label="API 密钥"
        id="k-embedding"
        secret
        placeholder="sk-…"
        hint="提供文本嵌入（Embedding）的服务密钥。已保存的只显示掩码，直接输入新的即可替换"
        {...form.bind('embedding_api_key', credentials.embedding_api_key_value ?? '')}
      />
      <SettingsField
        label="服务地址"
        id="emb-url"
        placeholder="https://你的服务地址"
        hint="留空则使用部署默认的服务地址"
        {...form.bind('embedding_base_url', credentials.embedding_base_url_value ?? '')}
      />
      <SettingsRow label="检索索引">
        <IndexStatus health={health} keyMissing={keySummary.state === 'warn'} />
      </SettingsRow>
    </ServiceSection>
  )
}

function LibraryLink({ children }: { children: string }) {
  return (
    <Link
      href="/library"
      className="inline-flex items-center gap-1 text-[12.5px] text-title hover:underline focus-visible:ring-2 focus-visible:ring-evidence"
    >
      {children}
      <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
    </Link>
  )
}

/** 检索索引一行：正常 / 告警 / 没取到。 */
function IndexStatus({ health, keyMissing }: { health: IndexHealth; keyMissing: boolean }) {
  if (health.state === 'warn') {
    return (
      <div className="flex items-center gap-3 rounded-[10px] bg-caution-bg px-3 py-2.5 shadow-[inset_0_0_0_0.5px_rgb(154_77_0/0.2)]">
        <StatusMark state="warn" size={18} />
        <div className="min-w-0 flex-1 text-[12.5px] leading-[19px] text-body">
          <div className="font-semibold text-caution">
            还有 {health.pending} 个切片没建立检索索引
          </div>
          <div>研究时可能检索不到这些资料里的部分内容</div>
        </div>
        <Link
          href="/library"
          className="flex h-7 shrink-0 items-center rounded-[8px] bg-surface px-[11px] text-[12.5px] font-medium text-title shadow-[0_0_0_0.5px_rgb(0_0_0/0.14),0_1px_2px_rgb(0_0_0/0.05)] focus-visible:ring-2 focus-visible:ring-evidence"
        >
          去资料库处理
        </Link>
      </div>
    )
  }
  if (health.state === 'unknown') {
    return <FieldHint>索引状态暂时取不到，稍后刷新页面再看</FieldHint>
  }
  const text = health.total === 0 ? '资料库里还没有资料' : '资料库里的资料都已建立检索索引，研究时都能检索到'
  return (
    <>
      <div className="flex items-center gap-2">
        <StatusMark state="ok" size={18} />
        <span className="text-[13.5px] font-semibold text-evidence-text">
          {health.total === 0 ? '暂无资料' : '索引正常'}
        </span>
        <span className="flex-1" />
        <LibraryLink>查看资料库</LibraryLink>
      </div>
      <FieldHint>{keyMissing ? '还没有可用的嵌入密钥，新资料暂时无法建立索引' : text}</FieldHint>
    </>
  )
}
