'use client'

import { useState } from 'react'
import { useFormatter, useTranslations } from 'use-intl'

import { testCredentials, type ModelCheckV } from '@/lib/api/settings'

import { StatusMark } from '../StatusMark'
import { FieldHint, SettingsRow } from '../SettingsField'

/**
 * 测试连接：用已保存的配置真发几次请求，每个模型一行结果。
 *
 * 结果只对测的那份配置有效：`savedCount` 变了（又保存过）或有未保存的改动，就不再显示。
 */
export interface ConnectionTestProps {
  /** 有未保存的改动。测的是已保存的配置，这时测会张冠李戴。 */
  dirty: boolean
  savedCount: number
}

type Outcome =
  | { kind: 'done'; savedCount: number; checks: ModelCheckV[] }
  | { kind: 'error'; savedCount: number; message: string }

export function ConnectionTest({ dirty, savedCount }: ConnectionTestProps) {
  const t = useTranslations('settings.connection')
  const [running, setRunning] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const current = !dirty && !running && outcome?.savedCount === savedCount ? outcome : null

  const run = async () => {
    if (running || dirty) return
    setRunning(true)
    try {
      const { results } = await testCredentials()
      setOutcome({ kind: 'done', savedCount, checks: results })
    } catch (err) {
      const message = err instanceof Error ? err.message : t('failed')
      setOutcome({ kind: 'error', savedCount, message })
    } finally {
      setRunning(false)
    }
  }

  let status = t('hint')
  if (running) status = t('running')
  else if (dirty) status = t('saveFirst')
  // 结果列表不在播报区里，结论写在这一行，读屏才听得到。
  else if (current?.kind === 'done') {
    const failed = current.checks.filter((check) => !isUsable(check)).length
    status = t('done', { total: current.checks.length, failed })
  }

  return (
    <SettingsRow label={t('label')} roomy>
      <button
        type="button"
        // 不用 disabled：点完就禁用会丢掉键盘焦点。点了没反应的原因写在下面那行。
        aria-disabled={running || dirty}
        aria-describedby="connection-status"
        onClick={run}
        className="rounded-pill bg-muted text-title focus-visible:ring-evidence h-8 px-3.5 text-[13px] font-medium focus-visible:ring-2 aria-disabled:cursor-default aria-disabled:opacity-60"
      >
        {t('button')}
      </button>
      <output id="connection-status" className="block">
        <FieldHint>{status}</FieldHint>
      </output>
      {current?.kind === 'error' ? (
        <p role="alert" className="text-caution mt-2 text-[13px]">
          {current.message}
        </p>
      ) : null}
      {current?.kind === 'done' ? (
        <ul
          aria-label={t('resultLabel')}
          className="divide-divider mt-2 list-none divide-y-[0.5px] p-0"
        >
          {current.checks.map((check) => (
            <CheckRow key={check.model} check={check} />
          ))}
        </ul>
      ) : null}
    </SettingsRow>
  )
}

/** 会不会调用工具只测复杂任务模型，不会就用不了，按有问题算。 */
function isUsable(check: ModelCheckV): boolean {
  return check.ok && check.supports_tools !== false
}

/** 一个模型的结果。 */
function CheckRow({ check }: { check: ModelCheckV }) {
  const t = useTranslations('settings.connection')
  const format = useFormatter()
  const usable = isUsable(check)
  const passed = check.supports_tools ? t('okWithTools') : t('ok')
  const seconds = format.number(check.latency_ms / 1000, { maximumFractionDigits: 1 })
  return (
    <li className="flex gap-2.5 py-2.5 text-[13px]">
      <span className="pt-px">
        <StatusMark state={usable ? 'ok' : 'warn'} size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-title font-code block break-all">{check.model}</span>
        <span className="text-body-secondary block text-[12.5px]">{t(`role.${check.role}`)}</span>
        <span className={`block text-[12.5px] ${usable ? 'text-evidence-text' : 'text-caution'}`}>
          {check.message ?? passed}
        </span>
      </span>
      <span className="text-body-secondary shrink-0 text-[12.5px]">{t('seconds', { seconds })}</span>
    </li>
  )
}
