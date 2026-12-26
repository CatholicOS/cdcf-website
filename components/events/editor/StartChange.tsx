import { useTranslations } from 'next-intl'
import type { SectionProps } from '@/components/events/editor/Section'

const REASONS = ['correction', 'rescheduled'] as const

/** Asked when the start of a published event changes: what it tells visitors. */
export function StartChange({
  id,
  form,
  problem,
}: Pick<SectionProps, 'id' | 'form' | 'problem'>) {
  const t = useTranslations('EventEditor')
  const wrong = problem('change')
  return (
    <fieldset
      aria-describedby={wrong && `${id}-change-problem`}
      className="min-w-0 space-y-2 rounded-md border border-cdcf-navy bg-gray-50 px-4 pb-4 pt-2 text-sm"
    >
      <legend className="px-1 font-medium">{t('startChange')}</legend>
      {REASONS.map((reason, n) => (
        <label key={reason} className="flex items-start gap-2">
          <input
            type="radio"
            id={n === 0 ? `${id}-change` : undefined}
            name={`${id}-change`}
            checked={form.change === reason}
            onChange={() => form.setChange(reason)}
            className="mt-0.5 h-4 w-4"
          />
          {t(`startChanges.${reason}`)}
        </label>
      ))}
      {wrong && (
        <p id={`${id}-change-problem`} className="text-red-700">
          {wrong}
        </p>
      )}
    </fieldset>
  )
}
