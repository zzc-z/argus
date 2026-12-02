'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'use-intl'

/*
 * 登录页左侧说明面板：六份资料汇聚到一张结论卡，只有带原文支持的那条（PDF）连上结论。
 *
 * 面板在两种主题下都是深色插画，内部色值逐字取自 screens/login/Login.dc.html，
 * 暗色差异取自 dark/LoginDark.dc.html（底色走 token `bg-login-panel`，其余用 `dark:` 变体）。
 * 实心绿走 token `evidence`（两种主题同值）；浅绿字 #5BD196、琥珀 #F2A54A 虽与 `evidence-text` /
 * `caution` 的暗色值相同，但那两个 token 在亮色主题下会换成深色字，放在常驻深色的面板上看不清，
 * 所以保留字面量。
 * 只在宽屏（xl）显示：插画按 648px 定宽画，窄屏放不下时只留右侧表单。
 */

/**
 * 入场动画的延迟。动画本身是 globals.css 的 animate-login-rise / -draw / -fade（CSS，水合前就播），
 * 按设计稿逐项错开。
 */
function delay(ms: number) {
  return { animationDelay: `${ms}ms` }
}

type FileKey = 'pdf' | 'docx' | 'md' | 'web' | 'txt'

const FILE_BADGE: Record<FileKey, { label: string; color: string }> = {
  pdf: { label: 'PDF', color: '#D9443B' },
  docx: { label: 'DOCX', color: '#2F63D6' },
  md: { label: 'MD', color: '#9AA3B2' },
  web: { label: 'WEB', color: '#E07B24' },
  txt: { label: 'TXT', color: '#7D848F' },
}

type Tone = 'evidence' | 'neutral' | 'rejected'

const CHIP_TONE: Record<Tone, string> = {
  evidence: 'bg-evidence/18 text-[#E9F7EF] shadow-[0_0_0_0.5px_rgb(91_209_150/50%)]',
  neutral:
    'bg-white/5 text-[#C8CACF] shadow-[0_0_0_0.5px_rgb(255_255_255/12%)] dark:bg-white/8 dark:shadow-[0_0_0_0.5px_rgb(255_255_255/8%)]',
  rejected: 'bg-[rgb(242_165_74/10%)] text-[#F6D7B0] shadow-[0_0_0_0.5px_rgb(242_165_74/45%)]',
}

const CHIPS: readonly {
  key: FileKey | 'search'
  x: number
  y: number
  opacity: number
  tone: Tone
  delay: number
}[] = [
  { key: 'pdf', x: 0, y: 16, opacity: 1, tone: 'evidence', delay: 0 },
  { key: 'docx', x: 30, y: 76, opacity: 0.78, tone: 'neutral', delay: 60 },
  { key: 'md', x: 8, y: 136, opacity: 0.62, tone: 'neutral', delay: 120 },
  { key: 'web', x: 40, y: 196, opacity: 0.78, tone: 'neutral', delay: 180 },
  { key: 'txt', x: 14, y: 256, opacity: 0.62, tone: 'neutral', delay: 240 },
  { key: 'search', x: 34, y: 316, opacity: 1, tone: 'rejected', delay: 300 },
]

/** 汇聚线：PDF 绿色实线进结论，其余灰线，网页搜索那条琥珀色虚线停在「不引用」标签前。 */
const LINES: readonly { d: string; kind: 'evidence' | 'neutral'; delay: number }[] = [
  { d: 'M236 36 C 300 36, 298 196, 372 196', kind: 'evidence', delay: 300 },
  { d: 'M266 96 C 330 96, 298 196, 372 196', kind: 'neutral', delay: 370 },
  { d: 'M244 156 C 308 156, 298 196, 372 196', kind: 'neutral', delay: 440 },
  { d: 'M276 216 C 340 216, 298 196, 372 196', kind: 'neutral', delay: 510 },
  { d: 'M250 276 C 314 276, 298 196, 372 196', kind: 'neutral', delay: 580 },
  { d: 'M372 196 L 404 196', kind: 'evidence', delay: 820 },
]

function FileIcon({ kind }: { kind: FileKey }) {
  const badge = FILE_BADGE[kind]
  return (
    <svg width="20" height="24" viewBox="0 0 22 26" aria-hidden="true" className="flex-none">
      <path d="M2 3a2 2 0 0 1 2-2h10l6 6v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#2E3036" stroke="#4A4D55" />
      <path d="M14 1v4a2 2 0 0 0 2 2h4" fill="none" stroke="#4A4D55" />
      <rect x="2" y="15" width="18" height="7" fill={badge.color} />
      <text x="11" y="20.6" textAnchor="middle" fontSize="5.2" fontWeight="700" fill="#FFFFFF">
        {badge.label}
      </text>
    </svg>
  )
}

function GlobeIcon() {
  return (
    <span
      aria-hidden="true"
      className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full bg-white/10 dark:bg-white/8"
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#C8CACF" strokeWidth="1.8" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" />
      </svg>
    </span>
  )
}

function ConvergenceGraphic() {
  const t = useTranslations('auth.panel')
  return (
    <div aria-hidden="true" className="relative mt-14 h-[392px]">
      <svg width="648" height="392" viewBox="0 0 648 392" aria-hidden="true" className="absolute top-0 left-0 overflow-visible">
        {LINES.map((line) => (
          <path
            key={line.d}
            pathLength={1}
            style={delay(line.delay)}
            d={line.d}
            fill="none"
            strokeWidth={line.kind === 'evidence' ? 1.8 : 1}
            className={`animate-login-draw [stroke-dasharray:1] ${line.kind === 'evidence' ? 'stroke-[#5BD196]' : 'stroke-white/18 dark:stroke-white/8'}`}
          />
        ))}
        {/* 虚线不走描线动画（描线靠 dasharray，会把虚线画成实线），改为淡入。 */}
        <path
          className="animate-login-fade"
          style={delay(650)}
          d="M270 336 C 300 336, 286 328, 300 328"
          fill="none"
          stroke="#F2A54A"
          strokeWidth="1.4"
          strokeDasharray="3 4"
        />
      </svg>

      {CHIPS.map((chip) => (
        <div
          key={chip.key}
          style={{ left: chip.x, top: chip.y, ...delay(chip.delay) }}
          className={`animate-login-rise absolute flex h-10 w-[236px] items-center gap-2.5 rounded-[11px] pr-3 pl-2.5 text-[12.5px] backdrop-blur-[6px] ${CHIP_TONE[chip.tone]}`}
        >
          {/* 透明度放在内层：外层的 opacity 由入场动画占用 */}
          <span className="flex min-w-0 items-center gap-2.5" style={{ opacity: chip.opacity }}>
            {chip.key === 'search' ? <GlobeIcon /> : <FileIcon kind={chip.key} />}
            <span className="truncate">{t(`files.${chip.key}`)}</span>
          </span>
        </div>
      ))}

      <div style={delay(760)} className="animate-login-rise absolute top-[324px] left-[300px] flex h-6 items-center rounded-full bg-[rgb(242_165_74/14%)] px-[9px] text-[12px] font-medium whitespace-nowrap text-[#F2A54A] shadow-[0_0_0_0.5px_rgb(242_165_74/40%)]"
      >
        {t('rejected')}
      </div>

      <span style={delay(780)} className="animate-login-rise absolute top-[189px] left-[365px] h-3.5 w-3.5 rounded-full border-2 border-login-panel bg-evidence shadow-[0_0_0_1px_#5BD196,0_0_0_7px_rgb(8_135_90/22%)]"
      />

      <div style={delay(860)} className="animate-login-rise absolute top-[104px] left-[404px] w-[244px] rounded-2xl bg-[#222329] px-4 pt-4 pb-3.5 shadow-[0_0_0_0.5px_rgb(255_255_255/12%),inset_0_1px_0_rgb(255_255_255/5%),0_24px_50px_rgb(0_0_0/45%)] dark:shadow-[0_0_0_0.5px_rgb(255_255_255/8%),inset_0_1px_0_rgb(255_255_255/6%),0_24px_50px_rgb(0_0_0/45%)]"
      >
        <div className="text-[12px] font-semibold text-[#8E939B]">{t('conclusionLabel')}</div>
        <div className="mt-[7px] text-[14.5px] leading-[26px] text-[#E4E5E8]">
          <span className="rounded-[3px] shadow-[inset_0_-9px_0_#214A36]">{t('conclusion')}</span>
          <span className="ml-[3px] inline-flex h-[17px] w-[17px] items-center justify-center rounded-[5px] bg-evidence align-[2px] text-[10.5px] font-semibold text-white shadow-[0_0_0_3px_#1F4533]">
            1
          </span>
        </div>
        {/* 一行放下：卡片内宽只有 212px，出处过长时截断而不是折成两行 */}
        <div className="mt-3 flex justify-between gap-3 border-t border-white/8 pt-2.5 text-[12px] whitespace-nowrap">
          <span className="flex-none font-medium text-[#5BD196]">{t('supported')}</span>
          <span className="min-w-0 truncate text-[#8E939B]">{t('where')}</span>
        </div>
      </div>
    </div>
  )
}

function highlight(chunks: ReactNode) {
  return <span className="rounded-[6px] shadow-[inset_0_-16px_0_rgb(8_135_90/55%)]">{chunks}</span>
}

export function LoginPanel() {
  const t = useTranslations('auth.panel')
  return (
    <aside className="relative my-2 ml-2 hidden w-[760px] flex-none flex-col overflow-hidden rounded-[20px] bg-login-panel bg-[radial-gradient(rgb(255_255_255/7%)_1px,transparent_1.2px)] bg-[length:22px_22px] px-14 pt-[60px] pb-[52px] text-[#D7D8DC] shadow-[inset_0_0_0_0.5px_rgb(255_255_255/7%)] xl:flex">
      <div className="flex items-center gap-2.5">
        {/* 纯装饰：品牌名就在旁边的文字里 */}
        <span
          aria-hidden="true"
          className="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-[9px] bg-[#F2F2F4] shadow-[inset_0_1px_0_rgb(255_255_255/16%),0_6px_16px_rgb(20_22_26/12%)] dark:shadow-[inset_0_1px_0_rgb(255_255_255/6%),0_6px_16px_rgb(0_0_0/36%)]"
        >
          <span className="h-2 w-2 rounded-full bg-[#17181B]" />
        </span>
        <span className="text-[16px] font-semibold tracking-[-0.01em] text-[#F2F2F4]">Argus</span>
      </div>

      <ConvergenceGraphic />

      <div className="mt-auto">
        <h2 style={delay(120)} className="animate-login-rise m-0 text-[50px] leading-[60px] tracking-[-0.03em]">
          <span className="font-normal text-[#8E939B]">{t('headlineLead')}</span>
          <br />
          <span className="font-semibold text-[#F7F7F8]">{t.rich('headlineMain', { mark: highlight })}</span>
          <span
            aria-hidden="true"
            className="ml-1.5 inline-flex h-[22px] w-[22px] items-center justify-center rounded-md bg-evidence align-[26px] text-[12px] font-semibold tracking-normal text-white shadow-[0_0_0_4px_rgb(8_135_90/28%)]"
          >
            1
          </span>
        </h2>
        <p style={delay(180)} className="animate-login-rise mt-4 mb-0 max-w-[500px] text-[15px] leading-[26px] text-[#A2A6AD]">
          {t('description')}
        </p>
      </div>
    </aside>
  )
}
