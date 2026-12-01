'use client'

import { useState } from 'react'
import { Braces, FileText, Wrench, X, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'use-intl'

import { SourcePreview } from '@/components/argus/SourcePreview'

import type { ToolCall } from '../../constants'
import type { InspectorPayload, SourceTextState } from '../../inspector'
import { previewTargetOf, type PreviewTarget } from '../../sources'

type InspectorTab = 'State' | 'Tools'

const NAMESPACE = 'research.inspector'

export interface InspectorDrawerProps {
  open: boolean
  payload: InspectorPayload
  /** 本轮已发出的工具调用。与 payload 分开传：引用快照与实时轨迹是两个源。 */
  toolCalls: ToolCall[]
  /** 必填——「不显示」由 `SourceTextState` 的 `{kind:'none'}` 表达，
   *  再叠一层 undefined 等于同一语义两种写法，且新调用方忘传就静默不显示。 */
  sourceText: SourceTextState
  onClose: () => void
}

/**
 * 「查看详情」抽屉：点开的引用的出处 JSON + 原文 + 本轮工具调用轨迹。
 *
 * 设计稿没有画这个抽屉（它是改版前就有的排查入口），这里只把它换成设计
 * token 的外观：视口右侧的浮层，与外壳面板一样离窗口 8px、同样的圆角，
 * 盖在内容上方——不挤占正文的 760px 阅读宽度。
 *
 * 只有两个 tab：后端不下发输入载荷与系统提示词，那两栏画出来只能靠编。
 */
export function InspectorDrawer({
  open,
  payload,
  toolCalls,
  sourceText,
  onClose,
}: InspectorDrawerProps) {
  const t = useTranslations(NAMESPACE)
  const [tab, setTab] = useState<InspectorTab>('State')
  // 资料预览抽屉叠在本抽屉之上。本抽屉自己没有 Esc 监听，Esc 只会关最上层的预览；
  // `target` 在关闭后保留，退场动画期间预览内容不闪。
  const [preview, setPreview] = useState<{ target: PreviewTarget | null; open: boolean }>({
    target: null,
    open: false,
  })
  const readyCitation = sourceText.kind === 'ready' ? sourceText.citation : undefined

  // aside 的 inert：关闭时把整块内容移出可交互树。
  //
  // 只用 aria-hidden 不够——它只影响读屏，键盘 Tab 仍能聚焦到抽屉里的
  // 按钮，于是键盘用户会 Tab 到一个看不见的控件上（WCAG 2.4.3 / 4.1.2）。
  // inert 一次性解决：不可聚焦、不可点击、不可被读屏访问。
  return (
    <>
    <aside
      aria-label={t('drawerLabel')}
      aria-hidden={!open}
      inert={!open}
      className={`fixed top-2 right-2 bottom-2 z-30 flex w-[380px] flex-col overflow-hidden rounded-panel bg-panel shadow-popover transition-[transform,opacity] duration-200 ${
        open ? 'translate-x-0 opacity-100' : 'pointer-events-none translate-x-4 opacity-0'
      }`}
    >
      <div className="flex h-toolbar shrink-0 items-center gap-2 border-b border-divider pr-2.5 pl-4">
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full ${payload.dotState === 'active' ? 'bg-evidence' : 'bg-strong'}`}
        />
        <h3 className="m-0 min-w-0 flex-1 truncate text-[14px] font-semibold text-title">{payload.title}</h3>
        {payload.meta ? (
          <span className="shrink-0 text-[12px] text-body-secondary">{payload.meta}</span>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-body-secondary transition-colors hover:bg-muted"
        >
          <X aria-hidden="true" size={15} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1">
        <TabStrip tab={tab} onTabChange={setTab} />
        <ContentArea
          tab={tab}
          payload={payload}
          toolCalls={toolCalls}
          sourceText={sourceText}
          onPreview={
            readyCitation
              ? () => setPreview({ target: previewTargetOf(readyCitation), open: true })
              : undefined
          }
        />
      </div>
    </aside>
    <SourcePreview
      sourceId={preview.target?.sourceId ?? null}
      open={preview.open}
      onClose={() => setPreview((prev) => ({ ...prev, open: false }))}
      {...(preview.target
        ? {
            highlightChunkId: preview.target.highlightChunkId,
            ...(preview.target.webSummary ? { webSummary: preview.target.webSummary } : {}),
          }
        : {})}
    />
    </>
  )
}

/* ───────── Tab strip ───────── */

// label 是字典 research.inspector.tabs.* 的 key。
const TABS: Array<{ id: InspectorTab; label: 'state' | 'tools'; icon: LucideIcon }> = [
  { id: 'State', label: 'state', icon: Braces },
  { id: 'Tools', label: 'tools', icon: Wrench },
]

function TabStrip({ tab, onTabChange }: { tab: InspectorTab; onTabChange: (tab: InspectorTab) => void }) {
  const t = useTranslations('research.inspector.tabs')
  return (
    <div role="tablist" className="flex w-12 shrink-0 flex-col items-center gap-2 border-r border-divider py-3">
      {TABS.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={tab === item.id}
          aria-label={t(item.label)}
          onClick={() => onTabChange(item.id)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-body-secondary transition-colors hover:bg-muted aria-selected:bg-sidebar-active aria-selected:text-title"
        >
          <item.icon aria-hidden="true" size={16} />
        </button>
      ))}
    </div>
  )
}

/* ───────── Content area ───────── */

interface ContentAreaProps {
  tab: InspectorTab
  payload: InspectorPayload
  toolCalls: ToolCall[]
  sourceText: SourceTextState
  onPreview: (() => void) | undefined
}

function ContentArea({ tab, payload, toolCalls, sourceText, onPreview }: ContentAreaProps) {
  const t = useTranslations(NAMESPACE)
  const labelKey = TABS.find((item) => item.id === tab)?.label
  const label = labelKey ? t(`tabs.${labelKey}`) : ''

  return (
    <div className="min-w-0 flex-1 overflow-y-auto p-4">
      <div className="mb-3 flex items-center justify-between text-[12px] text-body-tertiary">
        <span>{label}</span>
        {tab === 'State' ? <span>{t('chars', { count: payload.jsonText.length })}</span> : null}
      </div>

      {/* 原文区。只在点开角标后出现——它是引用溯源的一部分，不是常驻控件。 */}
      {sourceText.kind === 'none' ? null : <SourceTextBlock state={sourceText} onPreview={onPreview} />}

      {tab === 'Tools' ? (
        <ToolList toolCalls={toolCalls} />
      ) : (
        <pre className="m-0 rounded-row bg-subtle p-3 font-code text-[12px] leading-[18px] break-words whitespace-pre-wrap text-body">
          {payload.jsonText}
        </pre>
      )}
    </div>
  )
}

/**
 * 「资料被跳过」的说明。按错误码查表，查不到的原样带出错误码——
 * 不能吞掉：那是用户有权知道的「私有资料没被用上」。
 */
function ToolList({ toolCalls }: { toolCalls: ToolCall[] }) {
  const t = useTranslations(NAMESPACE)
  const skipNoteOf = (errorCode: string): string => {
    if (errorCode === 'retrieval_no_match') return t('skipNote.retrieval_no_match')
    if (errorCode === 'retrieval_not_evaluated') return t('skipNote.retrieval_not_evaluated')
    return t('skipNote.other', { code: errorCode })
  }
  return (
    <div>
      <div className="mb-2 text-[13px] font-semibold text-title">{t('toolCallsTitle', { count: toolCalls.length })}</div>
      {toolCalls.length === 0 ? <p className="m-0 text-[13px] text-body-secondary">{t('noToolCalls')}</p> : null}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {toolCalls.map((tc) => (
          <li key={tc.id} className="rounded-row bg-subtle px-3 py-2.5 text-[12.5px]">
            <div className="flex items-center gap-2">
              <span className="font-medium text-title">{tc.name}</span>
              {tc.ok === false ? (
                <span className="rounded-pill bg-caution-bg px-1.5 text-[12px] text-caution">{t('failed')}</span>
              ) : null}
              {tc.ok !== false && tc.errorCode ? (
                <span className="rounded-pill bg-muted px-1.5 text-[12px] text-body-secondary">{t('skipped')}</span>
              ) : null}
              <span className="ml-auto text-body-tertiary">{tc.duration || t('executing')}</span>
            </div>
            <div className="mt-1 break-all text-body-secondary">{t('args', { args: tc.args })}</div>
            {tc.ok === false && tc.preview ? <div className="mt-1 text-caution">{tc.preview}</div> : null}
            {tc.ok !== false && tc.errorCode ? (
              <div className="mt-1 text-body-secondary">{skipNoteOf(tc.errorCode)}</div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/* ───────── Source text (citation drill-down) ───────── */

/**
 * 角标点开后显示的原文切片。
 *
 * 位置放在 JSON 之上：它回答的是「这条引用到底引了什么」，比 JSON 溯源更靠前
 * ——用户点角标的第一反应是看原文，不是看字段。
 */
function SourceTextBlock({
  state,
  onPreview,
}: {
  state: SourceTextState
  onPreview: (() => void) | undefined
}) {
  const t = useTranslations(NAMESPACE)
  return (
    <div className="mb-4 rounded-row bg-subtle p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px]">
        <FileText aria-hidden="true" size={13} className="text-body-secondary" />
        <span className="font-semibold text-title">{t('sourceText')}</span>
        {state.kind === 'ready' ? <span className="ml-auto text-body-tertiary">{state.title}</span> : null}
      </div>

      {state.kind === 'loading' ? <p className="m-0 text-[13px] text-body-secondary">{t('sourceLoading')}</p> : null}
      {state.kind === 'error' ? (
        <p className="m-0 text-[13px] text-caution" role="alert">
          {t('sourceFailed', { message: state.message })}
        </p>
      ) : null}
      {state.kind === 'ready' ? (
        <p className="m-0 border-l-2 border-evidence pl-2.5 text-[13px] leading-5 whitespace-pre-wrap text-body">
          {state.body}
        </p>
      ) : null}
      {state.kind === 'ready' && onPreview ? (
        <button
          type="button"
          onClick={onPreview}
          className="mt-2 cursor-pointer rounded-[3px] border-0 bg-transparent p-0 text-[12.5px] text-evidence-text hover:underline focus-visible:outline-2 focus-visible:outline-evidence"
        >
          {t('viewFull')}
        </button>
      ) : null}
    </div>
  )
}
