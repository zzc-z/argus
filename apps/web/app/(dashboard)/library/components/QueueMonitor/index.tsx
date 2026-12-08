'use client'

import { m } from 'motion/react'
import { useTranslations } from 'use-intl'

import { enterVariants, staggerContainer } from '@/lib/motion'
import { LibraryFileIcon } from '../LibraryFileIcon'
import { CheckIcon, WarnIcon } from '../LibraryIcons'
import { QUEUE_STEPS, type QueueRowItem, type StepState } from '../../lib/queueTypes'
import { BTN_SECONDARY_SHADOW, FOCUS_RING } from '../../lib/styles'

const NS = 'library.queue'

/**
 * 处理队列（设计稿 `LibAdd.dc.html` 的队列块）。
 *
 * 一行一份资料，四种状态：
 * - 进行中（解析中 / 建立检索索引中）：行尾绿环 + 阶段名，下面是四步阶段条
 * - 完成：绿勾「可引用了」+ 「在资料库中查看」
 * - 失败：琥珀「没能处理」+ 原因框（文件上传失败时带「重新选择文件」）
 *
 * ## 显示什么、不显示什么
 *
 * 后端没有百分比、没有耗时、没有取消端点、不告诉失败发生在哪一步，所以只画
 * 真有的：阶段、失败原因（详见 `lib/queueTypes.ts`）。
 */
export interface QueueMonitorProps {
  items: QueueRowItem[]
  /** 失败的文件重新选择后走与拖放区同一条上传路径。 */
  onFilesSelected: (files: File[]) => void
  /** 点「在资料库中查看」：关闭弹窗，露出下面的列表。 */
  onViewInLibrary: () => void
}

export function QueueMonitor({ items, onFilesSelected, onViewInLibrary }: QueueMonitorProps) {
  const t = useTranslations(NS)
  return (
    <section aria-label={t('title')}>
      <div className="flex items-baseline gap-2.5 px-0.5 pt-0.5 pb-2">
        <h3 className="m-0 text-[13px] font-semibold">{t('title')}</h3>
        <span className="text-[12.5px] text-body-secondary">{t('count', { count: items.length })}</span>
        <span className="flex-1" />
        <span className="text-[12px] text-body-tertiary">{t('keepsRunning')}</span>
      </div>

      {items.length === 0 ? (
        <p className="m-0 rounded-[12px] bg-surface px-3 py-4 text-center text-[12.5px] text-body-secondary shadow-[0_0_0_0.5px_var(--ring)]">
          {t('empty')}
        </p>
      ) : (
        <m.ul
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="m-0 list-none rounded-[12px] bg-surface p-1 shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_10%,transparent),var(--shadow-stack-card)]"
        >
          {items.map((item) => (
            <QueueRow
              key={item.id}
              item={item}
              onFilesSelected={onFilesSelected}
              onViewInLibrary={onViewInLibrary}
            />
          ))}
        </m.ul>
      )}
    </section>
  )
}

function QueueRow({
  item,
  onFilesSelected,
  onViewInLibrary,
}: {
  item: QueueRowItem
  onFilesSelected: (files: File[]) => void
  onViewInLibrary: () => void
}) {
  const t = useTranslations(NS)
  return (
    <m.li
      variants={enterVariants}
      className="border-t-[0.5px] border-divider px-2.5 pt-[9px] pb-2.5 first:border-t-0"
    >
      <div className="flex items-center gap-2.5">
        <span className="mx-px flex shrink-0 items-center">
          <LibraryFileIcon source={item.source} globeIconSize={13} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 truncate text-[13.5px] font-semibold">{item.name}</span>
            {item.isUrl ? (
              <span className="shrink-0 text-[12px] text-body-tertiary">{t('fromUrl')}</span>
            ) : null}
          </div>
          {item.done ? (
            <div className="mt-0.5 flex items-center gap-2 text-[12px] text-body-secondary">
              {t('willBeRetrieved')}
              <button
                type="button"
                onClick={onViewInLibrary}
                className={`bg-transparent p-0 text-[12px] font-medium text-title ${FOCUS_RING}`}
              >
                {t('viewInLibrary')}
              </button>
            </div>
          ) : null}
        </div>
        <RowOutcome item={item} />
      </div>

      {item.steps.length > 0 ? <StageList steps={item.steps} /> : null}

      {item.failed ? (
        <FailureBox item={item} onFilesSelected={onFilesSelected} />
      ) : null}
    </m.li>
  )
}

/** 行尾：进行中的绿环 + 阶段名 / 完成的绿勾 / 失败的琥珀胶囊。 */
function RowOutcome({ item }: { item: QueueRowItem }) {
  const t = useTranslations(NS)
  const stageText = t(`stage.${item.stage}`)
  if (item.done) {
    return (
      <span className="flex items-center gap-1.5 text-[13px] font-medium text-evidence-text">
        <span
          aria-hidden="true"
          className="flex h-4 w-4 items-center justify-center rounded-full bg-evidence"
        >
          <CheckIcon size={9} strokeWidth={3.6} className="text-white" />
        </span>
        {stageText}
      </span>
    )
  }

  if (item.failed) {
    return (
      <span className="inline-flex items-center gap-[5px] rounded-pill bg-caution-bg py-0.5 pr-[9px] pl-[7px] text-[12.5px] font-medium text-caution">
        <WarnIcon size={12} strokeWidth={2.4} />
        {stageText}
      </span>
    )
  }

  return (
    <span className="flex items-center gap-1.5 text-[12.5px] text-control" aria-live="polite">
      <span
        aria-hidden="true"
        className="h-3 w-3 rounded-full border-2 border-evidence shadow-[0_0_0_2px_var(--green-halo)]"
      />
      {stageText}
    </span>
  )
}

/** 阶段圆点：已完成 = 浅绿底绿勾；进行中 = 粗绿环；未开始 = 灰环。 */
function StepDot({ state }: { state: StepState }) {
  if (state === 'done') {
    return (
      <span
        aria-hidden="true"
        className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-evidence-tint"
      >
        <CheckIcon size={8} strokeWidth={3.6} className="text-evidence" />
      </span>
    )
  }
  if (state === 'active') {
    return (
      <span
        aria-hidden="true"
        className="h-3.5 w-3.5 rounded-full border-2 border-evidence bg-surface shadow-[0_0_0_2.5px_var(--green-halo)]"
      />
    )
  }
  return (
    <span aria-hidden="true" className="h-3.5 w-3.5 rounded-full border-[1.5px] border-strong" />
  )
}

/** 阶段文字的颜色 / 字重，按状态查表。 */
const STEP_TEXT: Record<StepState, string> = {
  done: 'text-control',
  active: 'font-semibold text-title',
  todo: 'text-body-tertiary',
}

/** 四步阶段条：排队 → 解析正文 → 拆成段落 → 建立检索索引。 */
function StageList({ steps }: { steps: StepState[] }) {
  const t = useTranslations(NS)
  return (
    <ol aria-label={t('stagesLabel')} className="m-0 mt-2 ml-[34px] flex list-none items-center gap-1.5 p-0 text-[12px]">
      {QUEUE_STEPS.map((name, index) => {
        const state = steps[index] ?? 'todo'
        const previous = steps[index - 1]
        // 连接线：前一步已完成就是浅绿，否则灰。
        const line = previous === 'done' ? 'bg-evidence-process' : 'bg-strong/55'
        return (
          <li key={name} className="contents">
            {index > 0 ? (
              <span aria-hidden="true" className={`h-[1.5px] w-4 rounded-[1px] ${line}`} />
            ) : null}
            <span className={`flex items-center gap-[5px] ${STEP_TEXT[state]}`}>
              <StepDot state={state} />
              {/* 读屏前缀：状态不只靠颜色。 */}
              <span className="sr-only">{t(`stepState.${state}`)}</span>
              {t(`steps.${name}`)}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** 失败原因框。上传的文件失败时给「重新选择文件」（网址导入失败没有这个按钮）。 */
function FailureBox({
  item,
  onFilesSelected,
}: {
  item: QueueRowItem
  onFilesSelected: (files: File[]) => void
}) {
  const t = useTranslations(NS)
  return (
    <div
      role="alert"
      className="mt-[9px] ml-[34px] flex items-center gap-3 rounded-row bg-caution-bg px-3 py-2.5 shadow-[inset_0_0_0_0.5px_rgb(154_77_0/0.2)]"
    >
      <div className="min-w-0 flex-1 text-[12.5px] leading-[19px] font-semibold text-caution">
        {item.error ?? t('ingestFailed')}
      </div>
      {item.isUrl ? null : (
        // `relative`：sr-only 的 input 是绝对定位，没有定位祖先时会逃出队列的滚动区、
        // 撑高弹窗，聚焦它时弹窗整体上滚（e2e/library.spec.ts）。
        <label
          className={`relative flex h-7 shrink-0 cursor-pointer items-center rounded-[8px] bg-surface px-[11px] text-[12.5px] font-medium text-title has-focus-visible:outline-2 has-focus-visible:outline-evidence ${BTN_SECONDARY_SHADOW}`}
        >
          {t('reselectFile')}
          <input
            type="file"
            multiple
            className="sr-only"
            aria-label={t('reselectFile')}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length > 0) onFilesSelected(files)
            }}
          />
        </label>
      )}
    </div>
  )
}
