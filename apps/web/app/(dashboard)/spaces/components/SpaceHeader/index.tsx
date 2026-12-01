'use client'

import { useState } from 'react'
import { useTranslations } from 'use-intl'

import type { Space, SpacePatch } from '@/lib/research/spaces'

/**
 * 空间详情页头：名称与说明；「编辑」在原位变成输入框。
 */
export interface SpaceHeaderProps {
  space: Space
  onSave: (patch: SpacePatch) => void
}

const FIELD =
  'w-full rounded-lg border-0 bg-subtle px-2.5 py-1.5 text-title shadow-[inset_0_0_0_0.5px_var(--ring)] outline-none focus-visible:ring-2 focus-visible:ring-evidence'
const NS = 'spaces.header'

export function SpaceHeader({ space, onSave }: SpaceHeaderProps) {
  const t = useTranslations(NS)
  const [editing, setEditing] = useState(false)

  if (editing) {
    return (
      <EditForm
        space={space}
        onCancel={() => setEditing(false)}
        onSave={(patch) => {
          onSave(patch)
          setEditing(false)
        }}
      />
    )
  }

  return (
    <header className="mt-1.5">
      <div className="flex items-start gap-3">
        <h1 className="m-0 min-w-0 flex-1 text-[26px] leading-9 font-semibold tracking-[-0.01em] break-words text-title">
          {space.name}
        </h1>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mt-1.5 shrink-0 rounded-pill bg-muted px-3 py-1 text-[12.5px] text-control focus-visible:outline-2 focus-visible:outline-evidence"
        >
          {t('edit')}
        </button>
      </div>
      {space.description ? (
        <p className="mt-1 mb-0 text-[14px] leading-[22px] break-words text-body-secondary">{space.description}</p>
      ) : (
        <p className="mt-1 mb-0 text-[14px] leading-[22px] text-body-tertiary">
          {t('noDescription')}
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="bg-transparent p-0 text-evidence-text focus-visible:outline-2 focus-visible:outline-evidence"
          >
            {t('addDescription')}
          </button>
        </p>
      )}
    </header>
  )
}

function EditForm({
  space,
  onSave,
  onCancel,
}: {
  space: Space
  onSave: (patch: SpacePatch) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(space.name)
  const [description, setDescription] = useState(space.description)
  const trimmed = name.trim()
  const t = useTranslations(NS)

  return (
    <form
      aria-label={t('editLabel')}
      onSubmit={(e) => {
        e.preventDefault()
        if (trimmed) onSave({ name: trimmed, description: description.trim() })
      }}
      className="mt-1.5 flex flex-col gap-2"
    >
      <input
        required
        maxLength={60}
        aria-label={t('name')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`${FIELD} text-[20px] font-semibold`}
      />
      <textarea
        maxLength={500}
        rows={3}
        aria-label={t('description')}
        placeholder={t('descriptionPlaceholder')}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        className={`${FIELD} resize-none text-[14px] leading-[22px]`}
      />
      <div className="flex justify-end gap-1.5">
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
          {t('save')}
        </button>
      </div>
    </form>
  )
}
