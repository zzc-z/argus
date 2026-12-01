'use client'

import { useState } from 'react'
import { useTranslations } from 'use-intl'

/**
 * 新建空间的表单：在「新建空间」虚线卡原位展开。名称必填。
 */
export interface NewSpaceFormProps {
  onCreate: (input: { name: string; description: string }) => void
  onCancel: () => void
}

const NAME_MAX = 60
const DESCRIPTION_MAX = 500
const FIELD =
  'w-full rounded-lg border-0 bg-subtle px-2.5 py-1.5 text-[13px] text-title shadow-[inset_0_0_0_0.5px_var(--ring)] outline-none placeholder:text-body-tertiary focus-visible:ring-2 focus-visible:ring-evidence'

export function NewSpaceForm({ onCreate, onCancel }: NewSpaceFormProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const trimmed = name.trim()
  const t = useTranslations('spaces.newSpaceForm')

  return (
    <form
      aria-label={t('label')}
      onSubmit={(e) => {
        e.preventDefault()
        if (trimmed) onCreate({ name: trimmed, description: description.trim() })
      }}
      className="flex min-h-[196px] w-full flex-col gap-2.5 rounded-card bg-surface p-4 shadow-[0_0_0_0.5px_var(--ring),var(--shadow-stack-list)]"
    >
      <input
        // 点了「新建空间」才出现的表单，焦点直接落到第一个输入框。
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- 用户主动展开表单，焦点跟过去
        autoFocus
        required
        maxLength={NAME_MAX}
        aria-label={t('name')}
        placeholder={t('name')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={FIELD}
      />
      <textarea
        maxLength={DESCRIPTION_MAX}
        aria-label={t('description')}
        placeholder={t('descriptionPlaceholder')}
        rows={3}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        className={`${FIELD} resize-none leading-5`}
      />
      <div className="mt-auto flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="h-8 rounded-pill bg-muted px-3.5 text-[13px] text-control focus-visible:outline-2 focus-visible:outline-evidence"
        >
          {t('cancel')}
        </button>
        <button
          type="submit"
          disabled={!trimmed}
          className="h-8 rounded-pill bg-btn-primary px-3.5 text-[13px] font-medium text-btn-primary-text shadow-btn-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evidence disabled:opacity-60"
        >
          {t('create')}
        </button>
      </div>
    </form>
  )
}
