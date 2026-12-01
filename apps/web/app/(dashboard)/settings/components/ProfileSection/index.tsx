'use client'

import { useTranslations } from 'use-intl'

import type { CurrentUser } from '@/lib/auth'

/**
 * 个人资料（设置页最上面）。
 *
 * 视觉规格来自设计稿 `docs/design/handoff/screens/settings/SettingsPage.dc.html`：
 * 76px 头像 + 名字居中，只读，下面一行说明。
 *
 * ## 为什么是只读
 *
 * 设计稿的原话：「头像和名字暂时不能在这里修改，开放后点头像或名字
 * 即可编辑」。后端其实已经有 `PATCH /api/v1/me`（接受 `display_name` +
 * `avatar_url`，前端镜像在 `lib/auth/UserContext.tsx` 的 `updateProfile`），
 * 但**这一版按设计稿做只读**——设计是定稿的，编辑交互（点头像弹层、
 * 头像上传 vs 头像 URL 输入）没有画出来，擅自补一套交互会与后续设计
 * 稿打架。
 *
 * 已备好的编辑能力记在交付说明里，等设计稿补上交互再做。
 */
export interface ProfileSectionProps {
  /** 当前用户。null = 还没加载出来。 */
  user: CurrentUser | null
}

export function ProfileSection({ user }: ProfileSectionProps) {
  const t = useTranslations('settings.profile')
  const name = displayNameOf(user) ?? t('unnamed')

  return (
    <section
      aria-label={t('ariaLabel')}
      className="flex flex-col items-center px-0 pb-[26px] pt-3.5 text-center"
    >
      <span
        aria-hidden="true"
        className="bg-sidebar-avatar flex h-[76px] w-[76px] items-center justify-center overflow-hidden rounded-full text-[30px] font-semibold text-white shadow-avatar"
      >
        {isHttpUrl(user?.avatar_url) ? (
          // 头像来自 GitHub 等外部地址，不走 next/image 的优化（同侧边栏 UserMenu）。
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user?.avatar_url ?? ''} alt="" className="h-full w-full object-cover" />
        ) : (
          initialOf(name)
        )}
      </span>
      <span className="text-title mt-3.5 text-[19px] font-semibold leading-[26px] tracking-[-0.01em]">
        {name}
      </span>
      <span className="text-toolbar-search-text mt-1 text-[12.5px] leading-[18px]">
        {t('readonlyNote')}
      </span>
    </section>
  )
}

/** 展示名。都没有时用邮箱，再没有就写「未命名用户」。 */
function displayNameOf(user: CurrentUser | null): string | null {
  const displayName = user?.display_name?.trim() ?? ''
  if (displayName.length > 0) return displayName
  const email = user?.email?.trim() ?? ''
  if (email.length > 0) return email
  return null
}

/** 头像地址只认 http/https——`javascript:` 之类的协议不能进 `<img src>`。 */
function isHttpUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && /^https?:\/\//i.test(url)
}

/** 头像取不到图时的占位：展示名字首字母。 */
function initialOf(name: string): string {
  return [...name][0]?.toUpperCase() ?? '?'
}
