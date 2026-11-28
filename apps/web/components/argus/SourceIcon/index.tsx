/**
 * 来源图标。
 *
 * 照设计稿 `docs/design/handoff/components/CardV3.dc.html` 与研究页画板的来源
 * 小图标逐项还原：
 *
 * - GitHub：石墨圆角方块 + 白色「G」；Qdrant：玫红方块 + 白色「Q」
 * - 普通网页：浅灰方块 + 地球线框
 * - 文件：带折角的白纸 + 底部类型色带（PDF / DOCX / MD / TXT / HTML）
 *
 * **文件类型色只出现在来源图标和文件图标上**（设计规范 §资料库），纸张与
 * 色带亮暗不变（设计规范：文件图标保持原色）。
 *
 * `ringed`：叠放时每个图标外描一圈 1.5px 分隔色（画板里进度卡来源胶囊那样
 * 后一个压前一个）。
 */

/** 资料类型 → 色带类与标签。后端 `text` 不区分 md / txt，调用方能区分就传 md / txt。 */
const FILE_BAND: Record<string, { band: string; label: string }> = {
  pdf: { band: 'fill-file-pdf', label: 'PDF' },
  docx: { band: 'fill-file-docx', label: 'DOCX' },
  md: { band: 'fill-file-md', label: 'MD' },
  txt: { band: 'fill-file-txt', label: 'TXT' },
  text: { band: 'fill-file-txt', label: 'TXT' },
  html: { band: 'fill-file-html', label: 'HTML' },
}

/** 品牌小方块：底色类与字母。 */
const BRAND: Record<string, { bg: string; letter: string }> = {
  github: { bg: 'bg-source-github', letter: 'G' },
  qdrant: { bg: 'bg-source-qdrant', letter: 'Q' },
}

export interface SourceIconProps {
  /** 资料类型（pdf / docx / md / txt / text / html）。给了它就画纸张图标。 */
  sourceType?: string
  /** 来源站点：github / qdrant / web。没有 sourceType 时按它画。 */
  kind?: 'github' | 'qdrant' | 'web'
  /** 方块边长（px）。纸张图标按画板比例 15:18 跟着缩放。 */
  size?: number
  /** 叠放时外描分隔圈。 */
  ringed?: boolean
}

export function SourceIcon({ sourceType, kind, size = 18, ringed = false }: SourceIconProps) {
  const file = sourceType ? FILE_BAND[sourceType] : undefined
  if (file) return <PaperIcon band={file.band} label={file.label} height={size} />

  const ring = ringed ? 'shadow-[0_0_0_1.5px_var(--source-ring)]' : ''
  const box = { width: size, height: size }
  const brand = kind ? BRAND[kind] : undefined

  if (brand) {
    return (
      <span
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center rounded-[5px] text-[9px] font-semibold text-white ${brand.bg} ${ring}`}
        style={box}
      >
        {brand.letter}
      </span>
    )
  }

  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-[5px] bg-source-web text-body-secondary ${ring}`}
      style={box}
    >
      <svg
        width={Math.round(size * 0.56)}
        height={Math.round(size * 0.56)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </svg>
    </span>
  )
}

/** 带折角的白纸 + 类型色带（画板原样 path，视框 22×26）。 */
function PaperIcon({ band, label, height }: { band: string; label: string; height: number }) {
  return (
    <svg
      width={Math.round((height * 15) / 18)}
      height={height}
      viewBox="0 0 22 26"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M3 .5h11.2L21.5 7.8V23A2.5 2.5 0 0 1 19 25.5H3A2.5 2.5 0 0 1 .5 23V3A2.5 2.5 0 0 1 3 .5z"
        className="fill-paper stroke-paper-edge"
      />
      <path d="M14 .8v5a2 2 0 0 0 2 2h5.2" className="fill-paper-fold stroke-paper-edge" />
      <rect x="2.5" y="13.5" width="17" height="8" rx="2" className={band} />
      <text
        x="11"
        y="19.7"
        textAnchor="middle"
        fontFamily="Instrument Sans, sans-serif"
        fontSize={label.length > 3 ? 5.2 : 6.2}
        fontWeight="700"
        fill="#fff"
      >
        {label}
      </text>
    </svg>
  )
}
