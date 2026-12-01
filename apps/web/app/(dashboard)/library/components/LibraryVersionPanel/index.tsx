'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'

import {
  fetchSourceCitations,
  fetchSourceVersions,
  type SourceCitationV,
  type SourceVersionV,
} from '@/lib/api/sources'
import { Loader } from '@/components/argus'
import { ReportIcon, UploadIcon } from '../LibraryIcons'
import { formatRelativeTime, type SourceGroup } from '../../lib/libraryTypes'
import { BTN_SECONDARY_SHADOW, CARD_RING_SHADOW, FOCUS_RING } from '../../lib/styles'

const NS = 'library.versionPanel'

/**
 * 资料行展开后的详情面板。
 *
 * 设计稿 `LibList.dc.html` 的展开区是左右两块：
 * - **左**：版本清单 + 「上传新版本」
 * - **右**：引用它的研究 + 被引页码
 *
 * 两个数据都是**按需拉**的（`/versions` 与 `/citations`），展开时才请求——
 * 列表页一次拿全部资料的版本与引用会让首屏变成 N×2 个请求。
 *
 * 拉取失败**就地显示**而不是静默：用户展开是为了看内容，看到一个空面板
 * 会以为「这资料没有版本 / 没被引用过」。
 */
export interface LibraryVersionPanelProps {
  group: SourceGroup
  /** 被 `?source=` 定位到的版本：高亮它；若它是归档旧版再加一句说明。 */
  highlightVersionId?: number
  /** 切换生效版。 */
  onActivate: (sourceId: number) => void
  /** 上传新版本。 */
  onUploadVersion: (sourceId: number, file: File) => void
  /** 打开某个版本的预览。 */
  onPreview: (sourceId: number) => void
}

export function LibraryVersionPanel({
  group,
  highlightVersionId,
  onActivate,
  onUploadVersion,
  onPreview,
}: LibraryVersionPanelProps) {
  const t = useTranslations(NS)
  const [versions, setVersions] = useState<SourceVersionV[] | null>(null)
  const [citations, setCitations] = useState<SourceCitationV[] | null>(null)
  // 存字典 key 而不是文案：切换语言时错误提示跟着换。
  const [loadError, setLoadError] = useState<'versions' | 'citations' | null>(null)

  const primaryId = group.primary.id

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false

    // 两个请求都拉，任一失败都要说出来——但不互相阻塞。
    void fetchSourceVersions(primaryId, controller.signal)
      .then((data) => {
        if (!cancelled) setVersions(data.items)
        return data
      })
      .catch(() => {
        if (!cancelled) setLoadError('versions')
      })

    void fetchSourceCitations(primaryId, controller.signal)
      .then((data) => {
        if (!cancelled) setCitations(data.items)
        return data
      })
      .catch(() => {
        if (!cancelled) setLoadError('citations')
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [primaryId])

  return (
    <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2.5">
      <section aria-label={t('versions')} className="rounded-[12px] bg-subtle px-3 pt-2.5 pb-2">
        <h3 className="mb-1 text-[12px] font-semibold text-body-secondary">{t('versions')}</h3>

        {loadError ? (
          <p role="alert" className="py-1 text-[12px] text-caution">
            {t(`loadError.${loadError}`)}
          </p>
        ) : null}

        {versions === null && !loadError ? (
          <Loader label={t('loading')} className="py-1 text-[12px]" />
        ) : null}

        {versions?.toSorted((a, b) => b.version_no - a.version_no).map((version) => (
          <VersionRow
            key={version.id}
            version={version}
            highlighted={version.id === highlightVersionId}
            citationCount={group.versions.find((v) => v.id === version.id)?.citation_count ?? 0}
            onActivate={onActivate}
            onPreview={onPreview}
          />
        ))}

        <label className="mt-1 flex h-7 w-fit cursor-pointer items-center gap-1.5 bg-transparent px-1 text-[12.5px] text-control has-focus-visible:outline-2 has-focus-visible:outline-evidence">
          <UploadIcon size={13} strokeWidth={2} />
          {t('uploadVersion')}
          <input
            type="file"
            className="sr-only"
            aria-label={t('uploadVersion')}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) onUploadVersion(primaryId, file)
            }}
          />
        </label>
      </section>

      <section aria-label={t('citedByResearch')} className="rounded-[12px] bg-subtle px-3 py-2.5">
        <h3 className="mb-1.5 text-[12px] font-semibold text-body-secondary">
          {t('citedByResearch')}
        </h3>

        {citations === null && !loadError ? (
          <Loader label={t('loading')} className="py-1 text-[12px]" />
        ) : null}

        {citations?.length === 0 ? (
          <p className="py-1 text-[12px] text-body-tertiary">{t('noCitations')}</p>
        ) : null}

        {citations?.map((citation) => (
          <CitationCard key={citation.report_id} citation={citation} />
        ))}
      </section>
    </div>
  )
}

/** 版本清单里的一行：圆点（生效 = 粗绿环）、版本号、「生效中」、上传时间、引用情况、动作。 */
function VersionRow({
  version,
  highlighted,
  citationCount,
  onActivate,
  onPreview,
}: {
  version: SourceVersionV
  /** 是被定位到的那一版。 */
  highlighted: boolean
  citationCount: number
  onActivate: (sourceId: number) => void
  onPreview: (sourceId: number) => void
}) {
  const t = useTranslations('library')
  const uploadedAt = formatRelativeTime(version.created_at)
  const marker = version.is_active ? (
    <span className="h-4 w-4 shrink-0 rounded-full border-[5px] border-evidence bg-surface">
      <span className="sr-only">{t('versionPanel.active')}</span>
    </span>
  ) : (
    <span className="h-4 w-4 shrink-0 rounded-full border-[1.5px] border-strong bg-surface">
      <span className="sr-only">{t('versionPanel.inactive')}</span>
    </span>
  )
  const cited = citationCount > 0

  return (
    <div
      aria-current={highlighted ? 'true' : undefined}
      className={`border-t-[0.5px] border-divider first:border-t-0 ${highlighted ? '-mx-1.5 rounded-[8px] bg-evidence-tint px-1.5' : ''}`}
    >
      <div className="flex h-[38px] items-center gap-2.5">
        {marker}
        <span
          className={`text-[13px] ${version.is_active ? 'font-semibold' : 'font-medium text-control'}`}
        >
          v{version.version_no}
        </span>
        {version.is_active ? (
          <span className="rounded-pill bg-evidence-tint px-[7px] text-[12px] leading-[19px] font-semibold text-evidence-text">
            {t('versionPanel.activeBadge')}
          </span>
        ) : null}
        <span className="text-[12.5px] text-body-secondary">
          {t('versionPanel.uploadedAt', {
            time: t(`relativeTime.${uploadedAt.key}`, { count: uploadedAt.count }),
          })}
        </span>
        {version.is_active ? null : (
          <span className="text-[12.5px] text-body-tertiary">
            {cited ? t('row.citedBy', { count: citationCount }) : t('row.notCited')}
          </span>
        )}
        <span className="flex-1" />
        {version.is_active && cited ? (
          <span className="text-[12.5px] text-evidence-text">
            {t('row.citedBy', { count: citationCount })}
          </span>
        ) : null}
        {version.is_active && !cited ? (
          <span className="text-[12.5px] text-body-tertiary">{t('row.notCited')}</span>
        ) : null}
        {/* 没建好索引的版本没有正文：按钮禁用，原因由右边 VersionAction 的文字说明。 */}
        <button
          type="button"
          onClick={() => onPreview(version.id)}
          disabled={version.status !== 'indexed'}
          className={`h-[26px] rounded-[7px] bg-transparent px-2 text-[12.5px] text-control disabled:cursor-not-allowed disabled:text-body-tertiary ${FOCUS_RING}`}
        >
          {t('versionPanel.previewVersion')}
        </button>
        <VersionAction version={version} onActivate={onActivate} />
      </div>
      {highlighted && !version.is_active ? (
        <p className="m-0 pb-2 pl-[26px] text-[12px] text-evidence-text">
          {t('versionPanel.citedArchived')}
        </p>
      ) : null}
    </div>
  )
}

/**
 * 版本行尾的动作。
 *
 * 只有**已建成索引且未生效**的版本给「设为生效版」——没建成索引的版本
 * 接管生效位等于「整组都搜不到」，后端也会以 409 拒掉（见
 * `source_versions.NotIndexableError`）。前端不给点不出错的按钮。
 */
function VersionAction({
  version,
  onActivate,
}: {
  version: SourceVersionV
  onActivate: (sourceId: number) => void
}) {
  const t = useTranslations(NS)
  if (version.status !== 'indexed') {
    const text = version.status === 'failed' ? t('failed') : t('stillProcessing')
    return <span className="text-[12.5px] text-body-tertiary">{text}</span>
  }
  if (version.is_active) {
    return null
  }
  return (
    <button
      type="button"
      onClick={() => onActivate(version.id)}
      className={`h-[26px] rounded-[7px] bg-surface px-2.5 text-[12.5px] text-title ${BTN_SECONDARY_SHADOW} ${FOCUS_RING}`}
    >
      {t('setActive')}
    </button>
  )
}

/** 「引用它的研究」里的一张卡。 */
function CitationCard({ citation }: { citation: SourceCitationV }) {
  const t = useTranslations(NS)
  return (
    <a
      href={`/report/${citation.report_id}`}
      className={`flex items-center gap-2.5 rounded-row bg-surface px-2.5 py-[9px] text-title no-underline ${CARD_RING_SHADOW}`}
    >
      <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] bg-evidence-tint">
        <ReportIcon size={14} strokeWidth={2} className="text-evidence" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-semibold">
          {citation.title ?? citation.question}
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-body-secondary">
          {citation.pages.length > 0 ? (
            <span>{t('citedPages', { pages: citation.pages.join(t('pageSeparator')) })}</span>
          ) : (
            <span>{t('citedTimes', { count: citation.cite_count })}</span>
          )}
          <span className="inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-[4px] bg-evidence-tint text-[12px] leading-none font-semibold text-evidence-text">
            {citation.cite_count}
          </span>
        </span>
      </span>
      <span className="whitespace-nowrap text-[12.5px] text-control">{t('openReport')}</span>
    </a>
  )
}
