'use client'

import { useState } from 'react'
import { Braces, FileText, Wrench, X, type LucideIcon } from 'lucide-react'

import { SourcePreview } from '@/components/argus/SourcePreview'

import type { ToolCall } from '../../constants'
import type { InspectorPayload, SourceTextState } from '../../inspector'
import { previewTargetOf, type PreviewTarget } from '../../sources'

type InspectorTab = 'State' | 'Tools'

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
      aria-label="详情"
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
          aria-label="关闭详情"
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

const TABS: Array<{ id: InspectorTab; label: string; icon: LucideIcon }> = [
  { id: 'State', label: '出处（JSON）', icon: Braces },
  { id: 'Tools', label: '工具调用记录', icon: Wrench },
]

function TabStrip({ tab, onTabChange }: { tab: InspectorTab; onTabChange: (tab: InspectorTab) => void }) {
  return (
    <div role="tablist" className="flex w-12 shrink-0 flex-col items-center gap-2 border-r border-divider py-3">
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          aria-label={t.label}
          onClick={() => onTabChange(t.id)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-body-secondary transition-colors hover:bg-muted aria-selected:bg-sidebar-active aria-selected:text-title"
        >
          <t.icon aria-hidden="true" size={16} />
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
  const label = TABS.find((t) => t.id === tab)?.label ?? ''

  return (
    <div className="min-w-0 flex-1 overflow-y-auto p-4">
      <div className="mb-3 flex items-center justify-between text-[12px] text-body-tertiary">
        <span>{label}</span>
        {tab === 'State' ? <span>{payload.jsonText.length} 字符</span> : null}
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
const SKIP_NOTE: Record<string, string> = {
  retrieval_no_match: '你的私有资料与本次问题不相关，已被跳过，未作为证据使用。',
  retrieval_not_evaluated: '本次未能评估私有资料的相关性（索引未就绪或语义检索未启用），未使用私有资料。',
}

function skipNoteOf(errorCode: string): string {
  return SKIP_NOTE[errorCode] ?? `本次未使用私有资料（${errorCode}）。`
}

function ToolList({ toolCalls }: { toolCalls: ToolCall[] }) {
  return (
    <div>
      <div className="mb-2 text-[13px] font-semibold text-title">已执行工具调用（{toolCalls.length}）</div>
      {toolCalls.length === 0 ? <p className="m-0 text-[13px] text-body-secondary">本轮尚未调用任何工具</p> : null}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {toolCalls.map((tc) => (
          <li key={tc.id} className="rounded-row bg-subtle px-3 py-2.5 text-[12.5px]">
            <div className="flex items-center gap-2">
              <span className="font-medium text-title">{tc.name}</span>
              {tc.ok === false ? (
                <span className="rounded-pill bg-caution-bg px-1.5 text-[12px] text-caution">失败</span>
              ) : null}
              {tc.ok !== false && tc.errorCode ? (
                <span className="rounded-pill bg-muted px-1.5 text-[12px] text-body-secondary">资料被跳过</span>
              ) : null}
              <span className="ml-auto text-body-tertiary">{tc.duration}</span>
            </div>
            <div className="mt-1 break-all text-body-secondary">参数：{tc.args}</div>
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
  return (
    <div className="mb-4 rounded-row bg-subtle p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px]">
        <FileText aria-hidden="true" size={13} className="text-body-secondary" />
        <span className="font-semibold text-title">引用原文</span>
        {state.kind === 'ready' ? <span className="ml-auto text-body-tertiary">{state.title}</span> : null}
      </div>

      {state.kind === 'loading' ? <p className="m-0 text-[13px] text-body-secondary">正在拉取原文…</p> : null}
      {state.kind === 'error' ? (
        <p className="m-0 text-[13px] text-caution" role="alert">
          原文拉取失败：{state.message}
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
          查看全文
        </button>
      ) : null}
    </div>
  )
}
