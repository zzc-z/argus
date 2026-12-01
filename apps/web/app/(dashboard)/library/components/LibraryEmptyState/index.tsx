'use client'

import { m } from 'motion/react'
import { useState, type DragEvent, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'

import { enterVariants, staggerContainer } from '@/lib/motion'
import { FilePaper, UrlGlobe } from '../LibraryFileIcon'
import { CheckIcon, InfoIcon, LinkIcon, UploadIcon } from '../LibraryIcons'
import { BTN_PRIMARY_SHADOW, BTN_SECONDARY, CARD_SHADOW, FOCUS_RING } from '../../lib/styles'

/**
 * 资料库空状态（设计稿 `LibEmpty.dc.html`）。
 *
 * 整块内容区就是拖放区：虚线框里是扇形文件图标、标题与说明、两个动作按钮，
 * 下面三张步骤卡（上传资料 / 自动整理 / 研究时引用）。
 *
 * 「选择文件」与拖放都直接把文件交给**上传**（与添加资料弹窗同一条路）；
 * 「从网址导入」打开添加资料弹窗——网址导入要标题输入框，不适合塞进这里。
 *
 * 步骤卡里的示例（「内部技术选型纪要.pdf 第 4 页」等）是画板里的插画文案，
 * 不是业务数据，逐字照搬。
 */
export interface LibraryEmptyStateProps {
  /** 选文件 / 拖文件上传。 */
  onFilesSelected: (files: File[]) => void
  /** 从网址导入。 */
  onOpenUrlImport: () => void
}

/** 扇形纸片：从左到右 TXT / DOCX / PDF / MD / HTML，中间的 PDF 最大且在最上层。 */
const FAN_PAPERS = [
  {
    label: 'TXT',
    fill: 'fill-file-txt',
    width: 34,
    cls: '[transform:rotate(-16deg)_translate(18px,8px)]',
  },
  {
    label: 'DOCX',
    fill: 'fill-file-docx',
    width: 40,
    cls: '[transform:rotate(-8deg)_translate(8px,3px)]',
  },
  {
    label: 'PDF',
    fill: 'fill-file-pdf',
    width: 52,
    cls: 'relative z-[2] drop-shadow-[0_6px_10px_rgb(20_22_26/0.10)]',
  },
  {
    label: 'MD',
    fill: 'fill-file-md',
    width: 40,
    cls: '[transform:rotate(8deg)_translate(-8px,3px)]',
  },
  {
    label: 'HTML',
    fill: 'fill-file-html',
    width: 34,
    cls: '[transform:rotate(16deg)_translate(-18px,8px)]',
  },
] as const

/**
 * 步骤卡悬停：上浮 3px，弹簧过渡（停得干脆、不来回晃）。
 * 过渡写在目标里，只作用于悬停，不改入场节奏；系统「减少动态效果」时
 * `MotionConfig reducedMotion="user"` 会跳过位移。
 */
const CARD_HOVER = {
  y: -3,
  transition: { type: 'spring', stiffness: 420, damping: 28 },
} as const

/** 步骤 1 卡片底部那一排缩小的文件图标（只有纸张与色带，没有字）。 */
const MINI_PAPERS = [
  'fill-file-pdf',
  'fill-file-docx',
  'fill-file-html',
  'fill-file-md',
  'fill-file-txt',
] as const

export function LibraryEmptyState({ onFilesSelected, onOpenUrlImport }: LibraryEmptyStateProps) {
  const [dragOver, setDragOver] = useState(false)

  const onDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    setDragOver(true)
  }
  const onDragLeave = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    setDragOver(false)
  }
  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    setDragOver(false)
    const files = [...(e.dataTransfer.files ?? [])]
    if (files.length > 0) onFilesSelected(files)
  }

  const surface = dragOver ? 'border-evidence bg-evidence-tint' : 'border-strong bg-subtle'
  const t = useTranslations('library.empty')

  return (
    <m.section
      aria-labelledby="library-empty-title"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      onDragOver={onDragOver}
      onDragEnter={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`flex h-full flex-col items-center justify-center rounded-card border-[1.5px] border-dashed px-10 py-8 text-center ${surface}`}
    >
      <m.div
        aria-hidden="true"
        variants={enterVariants}
        className="mb-[22px] flex h-[66px] items-end"
      >
        {FAN_PAPERS.map((paper) => (
          <FilePaper
            key={paper.label}
            label={paper.label}
            fillClass={paper.fill}
            width={paper.width}
            className={paper.cls}
          />
        ))}
      </m.div>

      <m.h1
        id="library-empty-title"
        variants={enterVariants}
        className="m-0 text-[28px] leading-[38px] font-semibold tracking-[-0.016em]"
      >
        {t('title')}
      </m.h1>
      <m.p
        variants={enterVariants}
        className="mt-2 mb-0 max-w-[480px] text-[15px] leading-6 text-body-secondary"
      >
        {t('description')}
      </m.p>

      <m.div variants={enterVariants} className="mt-[22px] flex items-center gap-2.5">
        <label
          className={`flex h-[38px] cursor-pointer items-center gap-[7px] rounded-pill bg-btn-primary pr-[18px] pl-3.5 text-[14px] font-medium text-btn-primary-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-evidence ${BTN_PRIMARY_SHADOW}`}
        >
          <UploadIcon size={15} strokeWidth={2.1} />
          {t('chooseFiles')}
          <input
            type="file"
            multiple
            className="sr-only"
            aria-label={t('chooseFilesLabel')}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length > 0) onFilesSelected(files)
            }}
          />
        </label>
        <button
          type="button"
          onClick={onOpenUrlImport}
          className={`flex h-[38px] items-center gap-[7px] rounded-pill pr-4 pl-[13px] text-[14px] font-medium text-title ${BTN_SECONDARY} ${FOCUS_RING}`}
        >
          <LinkIcon size={15} />
          {t('importUrl')}
        </button>
      </m.div>

      <m.ol
        aria-label={t('stepsLabel')}
        variants={staggerContainer}
        className="mt-10 mb-0 grid w-full max-w-[900px] list-none grid-cols-3 gap-3.5 p-0 text-left"
      >
        <StepCard number="1" title={t('step1Title')}>
          <StepText>{t('step1Text')}</StepText>
          <div aria-hidden="true" className="mt-auto flex items-center gap-1.5 pt-3.5">
            {MINI_PAPERS.map((fill) => (
              <FilePaper key={fill} label="" fillClass={fill} width={18} fold={false} />
            ))}
            <UrlGlobe size={20} iconSize={11} />
          </div>
        </StepCard>
        <StepCard number="2" title={t('step2Title')}>
          <StepText>{t('step2Text')}</StepText>
          <StepsDemo />
        </StepCard>
        <StepCard number="3" title={t('step3Title')} tone="evidence">
          <StepText>{t('step3Text')}</StepText>
          <CiteDemo />
        </StepCard>
      </m.ol>

      <m.p
        variants={enterVariants}
        className="mt-[22px] mb-0 flex items-center gap-1.5 text-[12px] text-body-tertiary"
      >
        <InfoIcon size={12} strokeWidth={2.2} />
        {t('scanNotice')}
      </m.p>
    </m.section>
  )
}

function StepText({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 mb-0 text-[13px] leading-5 text-body-secondary">{children}</p>
}

/** 三张步骤卡里的一张：序号方块 + 标题，下面由调用方放说明与插画。 */
function StepCard({
  number,
  title,
  tone,
  children,
}: {
  number: string
  title: string
  tone?: 'evidence'
  children: ReactNode
}) {
  const badge =
    tone === 'evidence' ? 'bg-evidence-tint text-evidence-text' : 'bg-muted text-control'
  return (
    <m.li
      variants={enterVariants}
      whileHover={CARD_HOVER}
      className={`flex flex-col rounded-card bg-surface px-4 pt-4 pb-3.5 transition-shadow duration-200 hover:shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-hover)] motion-reduce:transition-none ${CARD_SHADOW}`}
    >
      <div className="flex items-center gap-2">
        <span
          className={`flex h-[22px] w-[22px] items-center justify-center rounded-[7px] text-[12px] font-semibold ${badge}`}
        >
          {number}
        </span>
        <span className="text-[14px] font-semibold">{title}</span>
      </div>
      {children}
    </m.li>
  )
}

/** 步骤 2 的插画：解析 → 拆成段落 → 建立检索索引（最后一步是进行中的环）。 */
function StepsDemo() {
  const t = useTranslations('library.empty.stepsDemo')
  return (
    <div
      aria-hidden="true"
      className="mt-auto flex items-center gap-[5px] pt-3.5 text-[12px] text-control"
    >
      <DoneDot />
      {t('parse')}
      <span className="h-[1.5px] w-2.5 bg-evidence-process" />
      <DoneDot />
      {t('chunk')}
      <span className="h-[1.5px] w-2.5 bg-evidence-process" />
      <span className="h-[13px] w-[13px] rounded-full border-2 border-evidence shadow-[0_0_0_2px_var(--green-halo)]" />
      <span className="font-semibold">{t('index')}</span>
    </div>
  )
}

function DoneDot() {
  return (
    <span className="flex h-[13px] w-[13px] items-center justify-center rounded-full bg-evidence-tint">
      <CheckIcon size={7} strokeWidth={4} className="text-evidence" />
    </span>
  )
}

/** 步骤 3 的插画：一句带引用角标的结论 + 来源小卡。 */
function CiteDemo() {
  const t = useTranslations('library.empty.citeDemo')
  return (
    <div aria-hidden="true" className="mt-auto pt-3">
      <div className="text-[12.5px] leading-5 text-body">
        {t('sentence')}
        <span className="ml-[3px] inline-flex h-[15px] w-[15px] items-center justify-center rounded-[4px] bg-evidence align-[1px] text-[12px] font-semibold text-white">
          2
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 rounded-[8px] bg-subtle px-2 py-[5px] text-[12px]">
        <FilePaper label="" fillClass="fill-file-pdf" width={13} fold={false} />
        <span className="font-semibold">{t('fileName')}</span>
        <span className="text-body-secondary">{t('page')}</span>
      </div>
    </div>
  )
}
