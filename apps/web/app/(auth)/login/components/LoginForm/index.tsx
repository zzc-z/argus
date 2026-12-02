'use client'

import { useSearchParams } from 'next/navigation'
import { Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { FOCUS_RING } from '@/components/shell/styles'
import { useUser } from '@/lib/auth'
import { useSetLocale } from '@/lib/i18n/setLocaleContext'
import { useTheme } from '@/lib/theme/themeContext'

/*
 * 登录页右侧表单（screens/login/Login.dc.html 的第一步）。
 *
 * 设计稿还画了 Google 登录、邮箱 + 密码两步登录、「申请开通」「忘记密码」——后端目前只有
 * GitHub OAuth，按用户决定（2026-12-01）这些先不显示，待后端支持后再按稿补上。
 * 右上角的语言 / 主题开关是稿外保留的：未登录的用户只能在这里切换。
 */

/** 入场动画（globals.css 的 animate-login-rise，CSS 实现，水合前就播）的错开延迟。 */
function delay(ms: number) {
  return { animationDelay: `${ms}ms` }
}

function emphasis(chunks: ReactNode) {
  return <span className="text-body-secondary">{chunks}</span>
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path
        clipRule="evenodd"
        fillRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  )
}

/** 右上角：语言与主题。字号、颜色照稿里「还没有账号？」那行，做得很轻。 */
function Preferences() {
  const t = useTranslations('auth.form')
  const tTheme = useTranslations('argus.themeToggle')
  const locale = useLocale()
  const setLocale = useSetLocale()
  const { theme, setTheme } = useTheme()
  const themeLabel = theme === 'dark' ? tTheme('toLight') : tTheme('toDark')

  return (
    <div className="absolute top-[18px] right-6 flex items-center gap-1 text-[13px] text-body-secondary">
      <button
        type="button"
        aria-label={t('switchLanguage')}
        onClick={() => setLocale(locale === 'en' ? 'zh-CN' : 'en')}
        className={`h-8 cursor-pointer rounded-lg px-2.5 transition-colors hover:bg-muted hover:text-title ${FOCUS_RING}`}
      >
        {t('language')}
      </button>
      <button
        type="button"
        aria-label={themeLabel}
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-muted hover:text-title ${FOCUS_RING}`}
      >
        {theme === 'dark' ? (
          <Sun aria-hidden="true" size={15} strokeWidth={1.8} />
        ) : (
          <Moon aria-hidden="true" size={15} strokeWidth={1.8} />
        )}
      </button>
    </div>
  )
}

export function LoginForm() {
  const t = useTranslations('auth.form')
  const { loginWithGithub } = useUser()
  // 被登录守卫踢回来时带着原本要去的页面；没有就由 loginWithGithub 落到新建研究页。
  const next = useSearchParams().get('next')

  return (
    <main className="relative flex flex-1 flex-col items-center justify-center px-6">
      <Preferences />

      <div className="-mt-3 w-full max-w-[384px]">
        <h1
          style={delay(0)} className="animate-login-rise m-0 text-[30px] leading-10 font-semibold tracking-[-0.02em] text-title">
          {t('title')}
        </h1>
        <p
          style={delay(40)} className="animate-login-rise mt-1.5 mb-8 text-[14.5px] leading-[22px] text-body-secondary">
          {t('subtitle')}
        </p>
        <button
          style={delay(80)}
          type="button"
          onClick={() => loginWithGithub(next ?? undefined)}
          className={`animate-login-rise relative h-12 w-full cursor-pointer rounded-xl border-0 bg-surface text-[14.5px] font-medium text-title shadow-[0_0_0_0.5px_rgb(0_0_0/16%),0_1px_2px_rgb(0_0_0/4%)] transition-colors hover:bg-[#F4F5F7] dark:shadow-[0_0_0_0.5px_rgb(255_255_255/19%),0_1px_2px_rgb(0_0_0/4%)] dark:hover:bg-muted ${FOCUS_RING}`}
        >
          <span className="absolute top-3.5 left-4 flex">
            <GitHubMark />
          </span>
          {t('github')}
        </button>
      </div>

      <p className="absolute inset-x-0 bottom-6 m-0 px-6 text-center text-[12.5px] text-body-tertiary">
        {t.rich('legal', { em: emphasis })}
      </p>
    </main>
  )
}
