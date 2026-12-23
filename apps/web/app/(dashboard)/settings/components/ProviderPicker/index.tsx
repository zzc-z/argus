'use client'

import { useTranslations } from 'use-intl'

import { PROVIDERS, type Provider, type ProviderId } from '../../providers'
import { FieldHint } from '../SettingsField'

/**
 * 服务商按钮：点一家就填好它的地址。设计稿没有这一块，样子按用户 2026-12-22 点头的草图。
 *
 * 用原生单选框而不是按钮：「几个里选一个」的方向键切换和读屏播报都由浏览器管。
 */
export interface ProviderPickerProps {
  selected: ProviderId
  onPick: (provider: Provider) => void
}

const CHIP =
  'rounded-pill text-control bg-muted peer-checked:bg-btn-primary peer-checked:text-btn-primary-text peer-focus-visible:ring-evidence block cursor-pointer px-2.5 py-[5px] text-[13px] peer-focus-visible:ring-2'

export function ProviderPicker({ selected, onPick }: ProviderPickerProps) {
  const t = useTranslations('settings.model')
  return (
    <fieldset className="grid min-w-0 grid-cols-[124px_minmax(0,1fr)] gap-x-5 px-[18px] py-3.5">
      <legend className="sr-only">{t('provider')}</legend>
      <span aria-hidden="true" className="text-title pt-[5px] text-[13.5px] font-medium">
        {t('provider')}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap gap-1.5">
          {PROVIDERS.map((provider) => (
            <label key={provider.id} className="relative">
              <input
                type="radio"
                name="model-provider"
                value={provider.id}
                checked={provider.id === selected}
                onChange={() => onPick(provider)}
                className="peer sr-only"
              />
              <span className={CHIP}>{t(`providers.${provider.id}`)}</span>
            </label>
          ))}
        </div>
        <FieldHint>{t(selected === 'custom' ? 'customHint' : 'providerHint')}</FieldHint>
      </div>
    </fieldset>
  )
}
