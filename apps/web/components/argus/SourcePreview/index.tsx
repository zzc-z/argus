'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { FileText } from 'lucide-react'
import { useTranslations } from 'use-intl'

import { Loader } from '@/components/argus/Loader'
import { MarkdownBlocks } from '@/components/argus/MarkdownBlocks'
import { SideDrawer } from '@/components/argus/SideDrawer'
import { reasonOf } from '@/lib/api/client'
import { fetchChunks, fetchSource, type SourceTypeV, type SourceV } from '@/lib/api/sources'
import { parseBlocks, type Block } from '@/lib/markdown/parse'
import { safeHttpUrl } from '@/lib/safeUrl'
import {
  blockRangeOf,
  joinSegments,
  stitchChunks,
  type ChunkSpan,
  type StitchedPage,
} from '@/lib/sourceText'

export interface SourcePreviewProps {
  /** null = 没有可拉取的资料（此时只有 `webSummary` 能渲染内容）。 */
  sourceId: number | null
  /** 打开后滚到该切片并高亮；不传就停在开头。 */
  highlightChunkId?: number
  open: boolean
  onClose: () => void
  /**
   * 这是联网搜索来的来源：没有原文件，正文只是搜索引擎给的摘要。
   * 后端的 `SourceV` 里没有区分字段，由调用方（知道引用来自哪里）显式声明。
   */
  webSummary?: { url: string | null; title?: string }
}

const PREVIEW_NS = 'argus.sourcePreview'

const TYPE_LABEL: Record<SourceTypeV, 'type.pdf' | 'type.html' | 'type.text' | 'type.docx'> = {
  pdf: 'type.pdf',
  html: 'type.html',
  text: 'type.text',
  docx: 'type.docx',
}

/** 一页：整页文本、各切片在其中的区间、整页解析出的块（加载时解析一次，渲染时不重复解析）。 */
interface PageDoc {
  page: number | null
  text: string
  spans: ChunkSpan[]
  blocks: Block[]
}

function toDoc(stitched: StitchedPage): PageDoc {
  const { text, spans } = joinSegments(stitched.segments)
  return { page: stitched.page, text, spans, blocks: parseBlocks(text) }
}

type Outcome =
  | { kind: 'ok'; source: SourceV; pages: PageDoc[] }
  | { kind: 'error'; message: string }

/** 按「某个 sourceId 的结果」存放，换资料后旧结果自然失效，不必在 Effect 里同步清 state。 */
interface Loaded {
  sourceId: number
  outcome: Outcome
}

/**
 * 拉元数据，已就绪且有切片再拉切片。被取消返回 null（调用方丢弃）。
 *
 * 处理中 / 失败 / 无切片时不拉切片：处理中切片可能还不全，失败的没有切片。
 */
async function load(id: number, signal: AbortSignal): Promise<Outcome | null> {
  try {
    const source = await fetchSource(id, signal)
    if (source.status !== 'indexed' || source.chunk_count === 0) return { kind: 'ok', source, pages: [] }
    const chunks = await fetchChunks(id, signal)
    return { kind: 'ok', source, pages: stitchChunks(chunks).map(toDoc) }
  } catch (error) {
    if (signal.aborted) return null
    return { kind: 'error', message: reasonOf(error) }
  }
}

/**
 * 资料预览抽屉：显示整份资料的正文，自动滚到被引片段并高亮。
 *
 * 正文来自 `GET /sources/{id}/chunks`，用 `stitchChunks` 去掉切片重叠后按页拼成整页文本，
 * 再**整页**交给 Markdown 解析、用 `MarkdownBlocks`（与报告正文同一个渲染器）渲染——
 * 逐切片解析会切断表格 / 代码围栏。pdf / docx / txt 解析出的纯文本走同一条路，
 * 解析出来基本就是段落。
 *
 * 被引切片的高亮是**块 / 列表项 / 表格行粒度**（见 `blockRangeOf`）：命中的元素带
 * `data-highlight` 与荧光底，打开后滚到第一处。
 * 后端没有原文件接口，所以「原文件」入口是禁用的占位。
 */
export function SourcePreview({ sourceId, highlightChunkId, open, onClose, webSummary }: SourcePreviewProps) {
  const t = useTranslations(PREVIEW_NS)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const run = async () => {
      if (!open || sourceId === null) return
      const outcome = await load(sourceId, controller.signal)
      if (outcome && !controller.signal.aborted) setLoaded({ sourceId, outcome })
    }
    void run()
    return () => controller.abort()
  }, [open, sourceId])

  const outcome = loaded && loaded.sourceId === sourceId ? loaded.outcome : null
  const pages = outcome?.kind === 'ok' ? outcome.pages : null

  // 内容渲染完（pages 换了新引用）后滚到被引片段。
  useEffect(() => {
    if (!open || highlightChunkId === undefined || !pages) return
    bodyRef.current?.querySelector('[data-highlight]')?.scrollIntoView({ block: 'center' })
  }, [open, highlightChunkId, pages])

  const source = outcome?.kind === 'ok' ? outcome.source : null
  const title = source?.title ?? webSummary?.title ?? t('fallbackTitle')
  const subtitle = source
    ? t('subtitle', {
        type: t(TYPE_LABEL[source.source_type]),
        chunks: source.chunk_count,
        chars: source.char_count,
      })
    : undefined

  return (
    <SideDrawer open={open} onClose={onClose} title={title} {...(subtitle ? { subtitle } : {})}>
      <div ref={bodyRef} className="px-5 py-4">
        {webSummary ? (
          <WebSummaryNote url={safeHttpUrl(webSummary.url ?? source?.url)} />
        ) : (
          <OriginalFileSlot />
        )}
        <Content outcome={outcome} loading={sourceId !== null && outcome === null} highlightChunkId={highlightChunkId} />
      </div>
    </SideDrawer>
  )
}

interface ContentProps {
  outcome: Outcome | null
  loading: boolean
  highlightChunkId: number | undefined
}

function Content({ outcome, loading, highlightChunkId }: ContentProps) {
  const t = useTranslations(PREVIEW_NS)
  const tc = useTranslations('common')
  if (loading) return <Loader label={tc('loading')} className="py-10 text-center" />
  if (outcome?.kind === 'error') {
    return (
      <p role="alert" className="m-0 py-10 text-center text-[13px] text-caution">
        {t('loadFailed', { message: outcome.message })}
      </p>
    )
  }
  if (outcome?.kind === 'ok') {
    return <Body source={outcome.source} pages={outcome.pages} highlightChunkId={highlightChunkId} />
  }
  return null
}

/** 「原文件」入口：后端没有下载接口，如实标「即将支持」，不画能点的假按钮。 */
function OriginalFileSlot() {
  const t = useTranslations(PREVIEW_NS)
  const noteId = useId()
  return (
    <div className="mb-4 flex items-center gap-2 text-[12.5px]">
      <button
        type="button"
        disabled
        aria-describedby={noteId}
        className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg bg-subtle px-2.5 py-1 text-body-tertiary"
      >
        <FileText aria-hidden="true" size={13} />
        {t('originalFile')}
      </button>
      <span id={noteId} className="text-body-tertiary">
        {t('originalFileSoon')}
      </span>
    </div>
  )
}

function WebSummaryNote({ url }: { url: string | null }) {
  const t = useTranslations(PREVIEW_NS)
  return (
    <div className="mb-4 rounded-row bg-subtle px-3 py-2.5 text-[12.5px] leading-5 text-body-secondary">
      <p className="m-0">{t('webSummary')}</p>
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-block font-medium text-evidence-text hover:underline"
        >
          {t('openOriginal')}
        </a>
      ) : null}
    </div>
  )
}

function Notice({ title, hint }: { title: string; hint?: string }) {
  return (
    <output className="block py-10 text-center">
      <span className="block text-[14px] font-semibold text-title">{title}</span>
      {hint ? <span className="mt-1 block text-[13px] text-body-secondary">{hint}</span> : null}
    </output>
  )
}

interface BodyProps {
  source: SourceV
  pages: PageDoc[]
  highlightChunkId: number | undefined
}

function Body({ source, pages, highlightChunkId }: BodyProps) {
  const t = useTranslations(PREVIEW_NS)
  if (source.status === 'failed') {
    return <Notice title={t('failedTitle')} hint={source.error_message ?? t('noMoreInfo')} />
  }
  if (source.status !== 'indexed') {
    return <Notice title={t('processingTitle')} hint={t('processingHint')} />
  }
  if (pages.length === 0) {
    return <Notice title={t('noBody')} />
  }

  const targetMissing =
    highlightChunkId !== undefined &&
    !pages.some((doc) => doc.spans.some((span) => span.chunkId === highlightChunkId))

  return (
    <>
      {targetMissing ? (
        <output className="mb-4 block rounded-row bg-caution-bg px-3 py-2 text-[12.5px] text-caution">
          {t('targetMissing')}
        </output>
      ) : null}
      {pages.map((doc) => (
        <PageView
          key={doc.page ?? 'all'}
          doc={doc}
          showPageTitle={source.source_type === 'pdf'}
          highlightChunkId={highlightChunkId}
        />
      ))}
    </>
  )
}

interface PageViewProps {
  doc: PageDoc
  showPageTitle: boolean
  highlightChunkId: number | undefined
}

function PageView({ doc, showPageTitle, highlightChunkId }: PageViewProps) {
  const span = highlightChunkId === undefined ? undefined : doc.spans.find((s) => s.chunkId === highlightChunkId)
  const highlight = span ? blockRangeOf(doc.text, doc.blocks, span) : null
  const t = useTranslations(PREVIEW_NS)
  return (
    <section className="mb-6">
      {showPageTitle && doc.page !== null ? (
        <h3 className="mt-0 mb-2 text-[12px] font-semibold text-body-tertiary">{t('page', { page: doc.page })}</h3>
      ) : null}
      {/* 段落间距：MarkdownBlocks 的段落是 my-0（报告里另有排版），预览里自己补。 */}
      <div className="text-[14px] leading-7 break-words text-body [&>p]:my-3">
        <MarkdownBlocks blocks={doc.blocks} highlight={highlight} />
      </div>
    </section>
  )
}
