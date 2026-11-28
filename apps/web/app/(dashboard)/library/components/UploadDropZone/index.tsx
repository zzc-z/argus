'use client'

import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { FilePaper } from '../LibraryFileIcon'
import { InfoIcon } from '../LibraryIcons'
import { BTN_PRIMARY_SHADOW, FOCUS_RING } from '../../lib/styles'

/**
 * 拖拽上传区（设计稿 `LibAdd.dc.html` 的虚线框）：三张扇形文件图标、
 * 「把文件拖到这里，或 [选择文件]」、支持格式说明、扫描件提示。
 * drag-over 状态由一个 useState 控制（高亮：绿描边 + 浅绿底）。
 * 拖放或点「选择文件」→ 通过 `onFilesSelected` 回调把选中的 File 数组抛出。
 */
export interface UploadDropZoneProps {
  /** Called when the user drops files onto the zone or activates the picker. */
  onFilesSelected: (files: File[]) => void
}

/** 后端 `_EXT_TO_TYPE` 认的扩展名。前端同款校验，让不支持的文件在
 *  上传前就被拦下，而不是等一个 415 白跑一趟。 */
const ACCEPTED = ['.pdf', '.docx', '.html', '.htm', '.txt', '.md', '.markdown']

function rejectedNames(files: File[]): string[] {
  const accepted = new Set(ACCEPTED)
  const bad: string[] = []
  for (const file of files) {
    const lower = file.name.toLowerCase()
    const supported = [...accepted].some((ext) => lower.endsWith(ext))
    if (!supported) bad.push(file.name)
  }
  return bad
}

export function UploadDropZone({ onFilesSelected }: UploadDropZoneProps) {
  const [dragOver, setDragOver] = useState(false)
  const [rejected, setRejected] = useState<string[]>([])
  const inputRef = useRef<HTMLInputElement>(null)

  // 不支持的文件就地丢掉并列出文件名，其余照常上传——为一个 .xlsx
  // 拒绝整个拖放批次，比让用户自己再拖一次更糟。
  const forward = (files: File[]) => {
    if (files.length === 0) return
    const bad = rejectedNames(files)
    const badSet = new Set(bad)
    setRejected(bad)
    // 部分成功：能传的照常传，被拒的列出来。整批拒绝会让用户
    // 为一个 .xlsx 把所有文件重拖一遍。
    const ok = files.filter((f) => !badSet.has(f.name))
    if (ok.length > 0) onFilesSelected(ok)
  }

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(true)
  }

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
    forward([...(e.dataTransfer.files ?? [])])
  }

  const onClick = () => {
    inputRef.current?.click()
  }

  const onPickerChange = (e: ChangeEvent<HTMLInputElement>) => {
    forward([...(e.target.files ?? [])])
    e.target.value = ''
  }

  return (
    <div
      onDragOver={onDragOver}
      onDragEnter={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`flex flex-col items-center rounded-card border-[1.5px] border-dashed px-5 pt-[18px] pb-4 text-center ${
        dragOver ? 'border-evidence bg-evidence-tint' : 'border-strong bg-surface'
      }`}
    >
      <div aria-hidden="true" className="mb-2 flex h-[34px] items-end">
        <FilePaper
          label="DOCX"
          fillClass="fill-file-docx"
          width={22}
          className="[transform:rotate(-8deg)_translateY(2px)]"
        />
        <FilePaper
          label="PDF"
          fillClass="fill-file-pdf"
          width={26}
          className="relative z-[1] mx-[-2px]"
        />
        <FilePaper
          label="MD"
          fillClass="fill-file-md"
          width={22}
          className="[transform:rotate(8deg)_translateY(2px)]"
        />
      </div>

      <div className="flex items-center gap-2.5 text-[15px] font-semibold">
        把文件拖到这里，或
        <button
          type="button"
          onClick={onClick}
          className={`h-8 rounded-pill bg-btn-primary px-3.5 text-[13.5px] font-medium text-btn-primary-text ${BTN_PRIMARY_SHADOW} ${FOCUS_RING}`}
        >
          选择文件
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={onPickerChange}
          data-testid="upload-input"
        />
      </div>
      <p className="mt-2 mb-0 text-[12.5px] leading-[18px] text-body-secondary">
        PDF、Word（.docx）、网页（.html、.htm）、Markdown、纯文本，单个文件不超过 50MB
      </p>
      {/* 「扫描件暂不支持」对应后端 PdfParser——PDF 提不出文字时直接抛 ParseError，
          后端没有 OCR。「.doc」后端 415。 */}
      <p className="mt-1 mb-0 flex items-center gap-[5px] text-[12px] text-body-tertiary">
        <InfoIcon size={12} strokeWidth={2.2} />
        扫描件 PDF 暂不支持；旧版 .doc 请先另存为 .docx
      </p>
      {rejected.length > 0 ? (
        <p className="mt-2 mb-0 text-[12.5px] text-caution" role="alert">
          不支持的文件类型：{rejected.join('、')}。仅支持 PDF / DOCX / Markdown / TXT /
          HTML。（.doc 是 Word 旧版二进制格式，请另存为 .docx 或导出 PDF）
        </p>
      ) : null}
    </div>
  )
}
