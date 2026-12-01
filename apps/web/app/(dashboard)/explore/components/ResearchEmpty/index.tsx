'use client'

import { m } from 'motion/react'
import Link from 'next/link'
import { FolderOpen, Plus } from 'lucide-react'
import { useTranslations } from 'use-intl'

import { enterVariants, staggerContainer } from '@/lib/motion'

import { SendIcon, type GlyphIcon } from '../../icons'
import type { SlashCommand } from '../../constants'
import { SlashCommandPopover } from '../SlashCommandPopover'
import { TemplateCard, type TemplatePreview } from '../TemplateCard'

/**
 * 研究页空状态（还没提问）。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/research/ResearchEmpty.dc.html`：
 * 居中的大输入框（22px 圆角玻璃面板）、副标题、三张模板卡、一条「上次研究已保存」。
 *
 * ## 与底部那条固定输入框的关系
 *
 * 设计稿画的是**一个**输入框（居中那个）。项目里还有一条固定在底部的
 * 输入框（`PromptInput`）——研究进行中时它是唯一的入口。
 *
 * 两者的分工：**没提问时**用居中的这个（视觉重心在这里，用户一眼看到
 * 「在哪儿问」），**提问之后**用底部那条（面板一长，居中的输入框就跑到
 * 视口外了）。所以本页在 idle 时不渲染底部那条。
 *
 * ## 模板
 *
 * 模板卡与「/ 选择模板」是同一套数据（`SLASH_COMMANDS`）——三张卡对应
 * 深度检索 / 对照矩阵 / 结论摘要，与斜杠指令一一对应。选中后把模板文本
 * 填进输入框，**不自动提交**（自动提交等于替用户花一次模型调用）。
 */

export interface ResearchEmptyProps {
  /** 上次研究的问题。有值才显示「上次研究已保存」。 */
  lastQuestion?: string
  /** 上次研究落盘的报告 id。链接直达那份报告。 */
  lastReportId?: number
  /** 三张模板卡。 */
  templates: ResearchTemplate[]
  /** 输入框的值。受控——父级持有它（预填的 `?question=` 要能显示出来）。 */
  value: string
  /** 输入框内容变化。 */
  onChange: (value: string) => void
  /** 提交问题。 */
  onSubmit: (question: string) => void
  /** 打开模板菜单。 */
  onOpenTemplates: () => void
  /** 模板菜单的选项（斜杠指令表）。 */
  slashCommands: SlashCommand[]
  /** 选中一个模板。 */
  onSlashSelect: (cmd: SlashCommand) => void
}

/** 一张模板卡。 */
export interface ResearchTemplate {
  /** 模板名（深度检索 / 对照矩阵 / 结论摘要）。 */
  title: string
  /** 一句话说明（卡片上的文案）。 */
  description: string
  /** 填进输入框的文本。 */
  prompt: string
  /** 图标。画板的内联 SVG（见 `explore/icons.tsx`）。 */
  icon: GlyphIcon
  /** 卡片上的缩略预览画哪种产出（报告 / 对照表 / 结论列表）。 */
  preview: TemplatePreview
}

export function ResearchEmpty({
  lastQuestion,
  lastReportId,
  templates,
  value,
  onChange,
  onSubmit,
  onOpenTemplates,
  slashCommands,
  onSlashSelect,
}: ResearchEmptyProps) {
  const t = useTranslations('research.empty')
  const submit = () => {
    const trimmed = value.trim()
    if (!trimmed) return
    onSubmit(trimmed)
  }

  return (
    <m.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      // h-full + mt-auto：脚注才能贴到面板底部（画板里它是 absolute 定位在
      // 窗口底部的）。内容不足一屏时靠 mt-auto 顶下去。
      className="mx-auto flex h-full w-full max-w-[760px] flex-col items-center px-12 pb-10"
    >
      <m.h1
        variants={enterVariants}
        className="m-0 text-[30px] leading-10 font-semibold tracking-[-0.018em] text-title"
      >
        {t('heading')}
      </m.h1>
      <m.p
        variants={enterVariants}
        className="mt-2 mb-0 text-[15px] leading-[23px] text-body-secondary"
      >
        {t('subtitle')}
      </m.p>

      {/* 大输入框 */}
      <m.form
        variants={enterVariants}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="relative mt-7 w-full rounded-composer bg-glass p-[18px] pb-3 pl-[22px] pr-3.5 shadow-glass"
      >
        {/*
          模板菜单（画板 ResearchEmpty.dc.html 的「选择模板」浮层，画在大输入框
          **上方**）。

          「/ 选择模板」按钮把输入框填成 `/`，页面据此把 `slashVisible` 置真
          ——所以这里判的就是同一个状态。**之前这个按钮点了什么也不弹**：
          浮层只挂在底部的 PromptInput 上，而空状态不渲染那个组件。
        */}
        <SlashCommandPopover
          visible={value === '/'}
          commands={slashCommands}
          activeIndex={-1}
          onSelect={onSlashSelect}
        />
        <label htmlFor="new-ask" className="sr-only">
          {t('questionLabel')}
        </label>
        <textarea
          id="new-ask"
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t('placeholder')}
          className="h-[72px] w-full resize-none border-0 bg-transparent p-0 text-[16px] leading-6 text-title outline-none placeholder:text-body-tertiary"
        />
        <div className="mt-1.5 ml-[-6px] flex items-center gap-2">
          {/* 添加资料：去资料库页的添加弹窗。 */}
          <Link
            href="/library"
            aria-label={t('addDocument')}
            className="flex h-8 w-8 items-center justify-center rounded-pill bg-transparent text-body-secondary transition-colors hover:bg-muted"
          >
            <Plus aria-hidden="true" size={19} strokeWidth={1.8} />
          </Link>
          {/*
            检索范围：**静态说明**，不是可点的下拉。

            后端 `AskRequest`（apps/api/app/schemas/research.py:13）只有
            question 与 replace_run_id，没有 scope 字段——没有可切换的范围。
            画板上它画成下拉是因为设计稿画的是完整形态；这里不能给它挂一个
            「点了什么也不发生」的按钮，那比不做更糟。
          */}
          <span className="flex h-[30px] items-center gap-[7px] rounded-pill bg-transparent px-[11px] text-[13px] text-body shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--text-title)_16%,transparent)]">
            <FolderOpen aria-hidden="true" size={14} strokeWidth={1.9} className="text-body-secondary" />
            {t('scope')}
          </span>
          <button
            type="button"
            onClick={onOpenTemplates}
            className="flex h-[30px] items-center gap-1.5 rounded-pill bg-transparent px-2 text-[13px] text-body-secondary transition-colors hover:bg-muted"
          >
            <kbd className="rounded-[5px] bg-black/[0.06] px-[6px] py-px text-[11px] leading-[18px] text-body">
              /
            </kbd>
            {t('chooseTemplate')}
          </button>
          <span className="flex-1" />
          <button
            type="submit"
            aria-label={t('start')}
            disabled={value.trim() === ''}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-btn-primary text-btn-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.18)] transition-opacity disabled:opacity-30"
          >
            <SendIcon size={16} strokeWidth={2.3} />
          </button>
        </div>
      </m.form>

      {/* 上次研究已保存 */}
      {lastQuestion ? (
        <m.a
          variants={enterVariants}
          href={lastReportId != null ? `/report/${lastReportId}` : '/reports'}
          className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] text-body-secondary no-underline hover:text-title"
        >
          {t('lastSaved')}
          <span className="font-medium text-title">{lastQuestion}</span>
        </m.a>
      ) : null}

      {/* 模板卡 */}
      <m.div variants={enterVariants} className="mt-[34px] w-full">
        <div className="px-1 pb-2.5 text-[12.5px] text-body-tertiary">{t('fromTemplate')}</div>
        <div className="grid grid-cols-3 gap-4">
          {templates.map((tpl) => (
            <TemplateCard key={tpl.title} template={tpl} onPick={() => onChange(tpl.prompt)} />
          ))}
        </div>
      </m.div>

      {/* 画板底部的免责说明（ResearchEmpty.dc.html）。非空状态的那一份在
          ResearchView 里，贴着底部输入框。 */}
      <m.p variants={enterVariants} className="mt-auto text-center text-[12px] text-body-tertiary">
        {t('disclaimer')}
      </m.p>
    </m.div>
  )
}
