'use client'

import { m } from 'motion/react'
import { FileUp, Link, Upload } from 'lucide-react'

import { enterVariants, staggerContainer } from '@/lib/motion'

/**
 * 资料库空状态。
 *
 * 设计稿 `LibEmpty.dc.html`：整块拖放区、扇形文件图标、标题与说明、
 * 两个动作按钮，下面三张步骤卡（上传资料 / 自动整理 / 研究时引用）。
 *
 * ## 为什么不画那个扇形文件图标
 *
 * 设计稿的扇形是一组**带类型色带**的纸片（PDF / DOCX / MD / HTML / TXT），
 * 用内联 SVG 画的。项目规矩是图标走 lucide-react、不自定义 SVG 路径，
 * 所以这里用 lucide 的文件图标 + 设计 token 的类型色**近似**：五张纸片按
 * 扇形排开，色带取自 `--file-*`。
 *
 * ## 「选择文件」按钮的行为
 *
 * 空状态里的「选择文件」直接把文件交给**上传**，与添加资料弹窗里的拖放区
 * 走同一条路（`uploadSource`）。「从网址导入」则打开添加资料弹窗——
 * 网址导入要一个标题输入框，不适合塞进这个空状态。
 */
export interface LibraryEmptyStateProps {
  /** 选文件上传。 */
  onFilesSelected: (files: File[]) => void
  /** 从网址导入。 */
  onOpenUrlImport: () => void
}

/** 扇形纸片。类型色带取自设计 token 的 `--file-*`。 */
const FAN_PAPERS = [
  { label: 'TXT', color: 'bg-file-txt', rotate: '-rotate-[16deg]', offset: 'translate-x-[18px] translate-y-[8px]', size: 'h-10 w-[34px]' },
  { label: 'DOCX', color: 'bg-file-docx', rotate: '-rotate-[8deg]', offset: 'translate-x-[8px] translate-y-[3px]', size: 'h-[47px] w-[40px]' },
  { label: 'PDF', color: 'bg-file-pdf', rotate: '', offset: '', size: 'h-[61px] w-[52px]' },
  { label: 'MD', color: 'bg-file-md', rotate: 'rotate-[8deg]', offset: '-translate-x-[8px] translate-y-[3px]', size: 'h-[47px] w-[40px]' },
  { label: 'HTML', color: 'bg-file-html', rotate: 'rotate-[16deg]', offset: '-translate-x-[18px] translate-y-[8px]', size: 'h-10 w-[34px]' },
]

export function LibraryEmptyState({ onFilesSelected, onOpenUrlImport }: LibraryEmptyStateProps) {
  return (
    <m.section
      aria-labelledby="library-empty-title"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex h-full flex-col items-center justify-center rounded-[14px] border-[1.5px] border-dashed border-strong bg-subtle px-10 py-8 text-center"
    >
      <m.div
        aria-hidden="true"
        variants={enterVariants}
        className="mb-5 flex h-[66px] items-end"
      >
        {FAN_PAPERS.map((paper) => (
          <span
            key={paper.label}
            className={`relative block ${paper.rotate} ${paper.offset} ${paper.size} overflow-hidden rounded-[3px] border border-hairline bg-surface shadow-[0_6px_10px_rgb(20_22_26/0.1)]`}
          >
            <span
              className={`absolute inset-x-0 bottom-0 block h-[31%] ${paper.color}`}
            />
          </span>
        ))}
      </m.div>

      <m.h1
        id="library-empty-title"
        variants={enterVariants}
        className="m-0 text-[28px] leading-[38px] font-semibold tracking-[-0.016em]"
      >
        把资料交给 Argus
      </m.h1>
      <m.p
        variants={enterVariants}
        className="mt-2 max-w-[480px] text-[15px] leading-6 text-body-secondary"
      >
        把文件拖到这里，或者从网址导入。处理完之后，研究时就能检索并引用它们，报告里每处引用都能点回原文。
      </m.p>

      <m.div variants={enterVariants} className="mt-5 flex items-center gap-2.5">
        <label className="flex h-[38px] cursor-pointer items-center gap-[7px] rounded-pill bg-btn-primary pl-3.5 pr-[18px] text-[14px] font-medium text-btn-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_2px_8px_rgb(20_22_26/0.16)]">
          <Upload size={15} strokeWidth={2.1} />
          选择文件
          <input
            type="file"
            multiple
            className="hidden"
            aria-label="选择要上传的资料"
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
          className="flex h-[38px] items-center gap-[7px] rounded-pill bg-surface py-0 pr-4 pl-[13px] text-[14px] font-medium text-title shadow-[0_0_0_0.5px_rgb(0_0_0/0.16),inset_0_1px_0_#fff,0_1px_2px_rgb(20_22_26/0.05)]"
        >
          <Link size={15} strokeWidth={2.1} />
          从网址导入
        </button>
      </m.div>

      <m.ol
        aria-label="上传之后会发生什么"
        variants={staggerContainer}
        className="mt-10 grid w-full max-w-[900px] grid-cols-3 gap-3.5 p-0 text-left"
      >
        <StepCard number="1" title="上传资料">
          PDF、Word、网页、Markdown、纯文本，单个文件不超过 50MB；也能粘贴网址导入。
        </StepCard>
        <StepCard number="2" title="自动整理">
          Argus 会解析正文、拆成段落、建立检索索引，每一步的进度都看得到。
        </StepCard>
        <StepCard number="3" title="研究时引用" tone="evidence">
          报告里的结论会标出来源，点一下就能看到原文在哪一页。
        </StepCard>
      </m.ol>

      <m.p
        variants={enterVariants}
        className="mt-5 flex items-center gap-1.5 text-[12px] text-body-tertiary"
      >
        <FileUp size={12} strokeWidth={2.2} />
        扫描件 PDF 暂不支持；旧版 .doc 请先另存为 .docx
      </m.p>
    </m.section>
  )
}

/** 三张步骤卡里的一张。 */
function StepCard({
  number,
  title,
  tone,
  children,
}: {
  number: string
  title: string
  tone?: 'evidence'
  children: React.ReactNode
}) {
  return (
    <m.li
      variants={enterVariants}
      className="flex flex-col rounded-[14px] bg-surface p-4 pb-3.5 shadow-[0_0_0_0.5px_rgb(0_0_0/0.09),0_1px_3px_rgb(20_22_26/0.05)]"
    >
      <div className="flex items-center gap-2">
        <span
          className={`flex h-[22px] w-[22px] items-center justify-center rounded-[7px] text-[12px] font-semibold ${
            tone === 'evidence'
              ? 'bg-evidence-tint text-evidence-text'
              : 'bg-muted text-body'
          }`}
        >
          {number}
        </span>
        <span className="text-[14px] font-semibold">{title}</span>
      </div>
      <p className="mt-1.5 text-[13px] leading-5 text-body-secondary">{children}</p>
    </m.li>
  )
}
