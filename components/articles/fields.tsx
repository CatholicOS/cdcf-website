import type { ReactNode } from 'react'
import { useEditorTexts } from '@/components/articles/EditorKind'
import type { ArticleForm } from '@/components/articles/useArticleForm'

export const INPUT =
  'mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 shadow-sm focus:border-cdcf-navy focus:outline-none focus:ring-1 focus:ring-cdcf-navy aria-invalid:border-red-700'

/** What an input needs to belong to its label, hint and problem. */
export interface FieldProps {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
}

/** A label, its input, a hint, and what is wrong with the value. */
export function Field({
  id,
  label,
  hint,
  problem,
  className,
  children,
}: {
  id: string
  label: string
  hint?: string
  problem?: string
  className?: string
  children: (props: FieldProps) => ReactNode
}) {
  const described = [problem && `${id}-problem`, hint && `${id}-hint`]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={className}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children({
        id,
        ...(described && { 'aria-describedby': described }),
        ...(problem && { 'aria-invalid': true }),
      })}
      {problem && (
        <p id={`${id}-problem`} className="mt-1 text-sm text-red-700">
          {problem}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-gray-500">
          {hint}
        </p>
      )}
    </div>
  )
}

export function TitleField({
  id,
  form,
  problem,
}: {
  id: string
  form: ArticleForm
  problem?: string
}) {
  const t = useEditorTexts()
  return (
    <Field id={id} label={t('title')} problem={problem}>
      {(props) => (
        <input
          {...props}
          type="text"
          value={form.title}
          onChange={(e) => form.editTitle(e.target.value)}
          className={`${INPUT} text-xl font-semibold`}
        />
      )}
    </Field>
  )
}

export function SummaryField({ id, form }: { id: string; form: ArticleForm }) {
  const t = useEditorTexts()
  return (
    <Field id={id} label={t('excerpt')} hint={t('excerptHint')}>
      {(props) => (
        <textarea
          {...props}
          rows={3}
          value={form.excerpt}
          onChange={(e) => form.editExcerpt(e.target.value)}
          className={INPUT}
        />
      )}
    </Field>
  )
}

/** Translate what is already published again with this save. */
export function Retranslate({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const t = useEditorTexts()
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        data-again
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4"
      />
      <span>
        {t('retranslate')}
        <span className="block text-xs text-gray-500">
          {t('retranslateHint')}
        </span>
      </span>
    </label>
  )
}
