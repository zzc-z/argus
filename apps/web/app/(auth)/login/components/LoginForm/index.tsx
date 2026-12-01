'use client'

import * as React from 'react'
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'use-intl'
import { OAuthButton } from '../OAuthButton'
import { EmailInput } from '../EmailInput'
import { SsoPanel } from '../SsoPanel'
import { Separator } from '@/components/ui'
import { useUser } from '@/lib/auth'
import styles from './index.module.css'

/**
 * OAuth 回调失败时后端带的 error 参数 → 用户能看懂的一句话。
 *
 * 键名来自后端 `_bounce_to_login`（只放行字母数字下划线），
 * 但前端不直接展示原值——未知键统一落到「登录未完成」，
 * 避免后端将来加新错误码时前端显示 undefined。
 */
const ERROR_KEYS: Partial<
  Record<string, 'errors.accessDenied' | 'errors.providerUnavailable' | 'errors.providerRejected'>
> = {
  access_denied: 'errors.accessDenied',
  provider_unavailable: 'errors.providerUnavailable',
  provider_rejected: 'errors.providerRejected',
}

/**
 * 提示条。单独拆出来是因为它用了 useSearchParams——
 * Next 16 要求任何读 URL 的 Client Component 都必须在 <Suspense> 边界内，
 * 否则整条路由无法静态预渲染，构建时报 blocking-prerender。
 */
function LoginErrorBanner() {
  const t = useTranslations('auth.form')
  const params = useSearchParams()
  const code = params.get('error')
  if (!code) return null
  const key = ERROR_KEYS[code]

  return (
    <p
      role="alert"
      className="w-full rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px] leading-relaxed text-red-300"
    >
      {key ? t(key) : t('errors.unknown')}
    </p>
  )
}

/**
 * OAuth 按钮。单独拆出来是因为它要读 `?next=`（useSearchParams）——
 * Next 16 要求任何读 URL 的 Client Component 都在 <Suspense> 边界内。
 *
 * `next` 透传给后端：用户在「因为登录态被清空而被踢到 /login」的情况下
 * 点 GitHub，登录完仍回到原来那页；没有原页面时由 `loginWithGithub` 落到新建研究页。
 */
function GithubOAuthButton() {
  const t = useTranslations('auth.form')
  const { loginWithGithub } = useUser()
  const next = useSearchParams().get('next')

  return (
    <OAuthButton
      provider="github"
      label={t('github')}
      shortcut="⌘G"
      tone="dark"
      onClick={() => loginWithGithub(next ?? undefined)}
    />
  )
}

export function LoginForm() {
  const t = useTranslations('auth.form')
  return (
    <div className={styles.root}>
      <Suspense fallback={null}>
        <LoginErrorBanner />
      </Suspense>

      <div className={styles.welcome}>
        <h1 className={`${styles.title} font-headline-lg font-semibold tracking-tight`}>
          {t('title')}
        </h1>
        <p className={`${styles.subtitle} font-body-sm text-secondary leading-relaxed`}>
          {t('subtitle')}
        </p>
      </div>

      <div className={styles.oauth}>
        <Suspense fallback={null}>
          <GithubOAuthButton />
        </Suspense>
        <OAuthButton
          provider="google"
          label={t('google')}
          shortcut="⌘W"
          tone="light"
        />
      </div>

      <div className={styles.divider}>
        <Separator className={styles.dividerLine} />
        <span className={`${styles.dividerLabel} font-label-sm uppercase tracking-wider`}>
          {t('divider')}
        </span>
      </div>

      <form className={styles.form} onSubmit={(e) => e.preventDefault()}>
        <EmailInput id="work-email" label={t('emailLabel')} placeholder="name@company.com" />
        <SsoPanel />
      </form>
    </div>
  )
}
