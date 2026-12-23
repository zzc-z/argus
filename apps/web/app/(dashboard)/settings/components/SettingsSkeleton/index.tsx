'use client'

import { useTranslations } from 'use-intl'

import { LoaderFrame, SkeletonBar, SkeletonBlock, SkeletonToolbar } from '@/components/argus'

/**
 * 设置页的加载骨架。
 *
 * **几何照真实页面逐项对齐**（`settings/page.tsx` 与 `ServiceSection` / `SettingsRow`）：
 * 个人资料 178px、服务状态卡 111px、三个服务分区（header 51px + 卡片）、
 * 分区间距 28px。骨架与内容同尺寸，数据到达时页面不跳。
 *
 * 真实版式（实测 2026-11-30）：
 * - 个人资料：76px 头像 + 名字 + 邮箱，整体 178px。
 * - 服务状态卡：标题行 36px + 三格 62px，整体 111px。
 * - 服务分区：header 51.3px（30px 图标 + 标题/说明两行 + 右侧胶囊），下面一张白卡。
 *   model 5 行（每行 84.5px，带说明文字）、retrieval 3 行（84.5 / 60.5 / 74.3px）、
 *   search 4 行（60.5 / 84.5 / 60.5 / 86.5px）。
 * - 表单行：`pt-3.5 pb-3.5`（末行 `pb-4`），标签列 124px，输入框 32px 高；
 *   有说明文字的行更高——说明文字 12.5px/18px 行高，上下各 6px。
 */
const SECTIONS = [
  { key: 'model', rows: [84.5, 84.5, 84.5, 84.5, 84].map((h, i) => ({ id: `m${i}`, h })) },
  { key: 'retrieval', rows: [84.5, 60.5, 74.3].map((h, i) => ({ id: `r${i}`, h })) },
  { key: 'search', rows: [60.5, 84.5, 60.5, 86.5].map((h, i) => ({ id: `s${i}`, h })) },
] as const
const TILES = ['model', 'retrieval', 'search'] as const
const CARD_SHADOW =
  'shadow-[0_0_0_0.5px_var(--ring),0_1px_3px_rgb(20_22_26/0.04)] dark:shadow-[0_0_0_0.5px_var(--ring),0_1px_3px_rgb(0_0_0/0.12)]'

/** 整页：工具栏 + 页面框 + 个人资料与服务配置。给 `loading.tsx` 与 AuthGuard 用。 */
export function SettingsSkeleton() {
  const t = useTranslations('settings')
  return (
    <div className="flex min-h-full flex-col">
      <SkeletonToolbar title={t('title')} />
      <div className="w-full px-12 pt-2 pb-[120px]">
        <div className="mx-auto flex max-w-[760px] flex-col">
          <SettingsServicesSkeleton withProfile />
        </div>
      </div>
    </div>
  )
}

/**
 * 服务状态卡 + 服务分区。页面里个人资料是真的、只有服务配置在加载，不传 `withProfile`。
 * 个人资料位放在同一个 `LoaderFrame` 里，整页时只有一处播报、一起淡入。
 */
export function SettingsServicesSkeleton({ withProfile = false }: { withProfile?: boolean }) {
  const t = useTranslations('settings.skeleton')
  return (
    <LoaderFrame label={withProfile ? t('loadingSettings') : t('loadingServices')}>
      {withProfile ? (
        <>
          <div className="flex h-[178px] flex-col items-center justify-center">
            <SkeletonBlock className="h-[76px] w-[76px] rounded-full" />
            <div className="mt-3.5 flex h-[26px] items-center">
              <SkeletonBar className="h-4 w-28" />
            </div>
            <div className="mt-1 flex h-[18px] items-center">
              <SkeletonBar className="h-2.5 w-40" />
            </div>
          </div>
          {/* 界面偏好：header + 一行（roomy，62px），下面留 28px。 */}
          <div className="mb-7">
            <div className="flex h-[51.3px] items-center gap-3 px-1 pb-2.5">
              <SkeletonBlock className="h-[30px] w-[30px] rounded-[9px]" />
              <div className="flex flex-1 flex-col gap-2">
                <SkeletonBar className="h-3.5 w-20" />
                <SkeletonBar className="h-2.5 w-48" />
              </div>
            </div>
            <div className={`h-[62px] rounded-card bg-surface ${CARD_SHADOW}`} />
          </div>
        </>
      ) : null}

      {/* 服务状态卡：标题行 36px + 三格 62px = 111px。 */}
      <div className="rounded-panel bg-card p-1.5 shadow-card">
        <div className="flex h-9 items-center px-2.5">
          <SkeletonBar className="h-3 w-16" />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {TILES.map((key) => (
            <SkeletonBlock key={key} className="h-[63px] rounded-[11px]" />
          ))}
        </div>
      </div>

      {SECTIONS.map((section) => (
        <div key={section.key} className="mt-7">
          <div className="flex h-[51.3px] items-center gap-3 px-1 pb-2.5">
            <SkeletonBlock className="h-[30px] w-[30px] rounded-[9px]" />
            <div className="flex flex-1 flex-col gap-2">
              <SkeletonBar className="h-3.5 w-20" />
              <SkeletonBar className="h-2.5 w-64" />
            </div>
            <SkeletonBlock className="h-[26px] w-[92px] rounded-pill" />
          </div>
          <div className={`divide-y-[0.5px] divide-divider rounded-card bg-surface ${CARD_SHADOW}`}>
            {section.rows.map((row) => (
              <div
                key={row.id}
                style={{ height: `${row.h}px` }}
                className="grid grid-cols-[124px_minmax(0,1fr)] items-start gap-x-5 px-[18px] pt-3.5 pb-3.5"
              >
                <SkeletonBar className="mt-[7px] h-4 w-16" />
                <div className="min-w-0">
                  <SkeletonBlock className="h-8 w-full" />
                  {/* 说明文字：12.5px/18px 行高，上下各 6px。 */}
                  <SkeletonBar className="mt-1.5 h-[18px] w-[70%]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </LoaderFrame>
  )
}
