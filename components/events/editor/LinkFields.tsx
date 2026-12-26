import { useTranslations } from 'next-intl'
import { Field, INPUT } from '@/components/articles/fields'
import { Section, type SectionProps } from '@/components/events/editor/Section'
import type { EventChoice } from '@/lib/my-events'

/** The choices on offer, and those already made that no longer are. */
function withChosen(
  offered: EventChoice[],
  linked: EventChoice[],
  chosen: number[]
): EventChoice[] {
  return [
    ...offered,
    ...[...new Set(chosen)]
      .filter((id) => id > 0 && !offered.some((it) => it.id === id))
      // One restored from the browser may be neither: shown to be taken off.
      .map(
        (id) => linked.find((it) => it.id === id) ?? { id, title: `#${id}` }
      ),
  ]
}

/** The series it belongs to and who organizes it with the Foundation. */
export function LinkFields({
  id,
  form,
  options,
  initial,
  linked,
}: SectionProps & {
  /** The series and organizers as last saved, also when taken off since. */
  initial: { series: number; organizers: number[] }
  linked: EventChoice[]
}) {
  const t = useTranslations('EventEditor')
  const { details, editDetails } = form
  const series = withChosen(options.series, linked, [
    initial.series,
    details.series,
  ])
  const organizers = withChosen(options.organizers, linked, [
    ...initial.organizers,
    ...details.organizers,
  ])
  if (series.length === 0 && organizers.length === 0) return null
  return (
    <Section legend={t('links')}>
      {series.length > 0 && (
        <Field
          id={`${id}-series`}
          label={t('series')}
          className="sm:col-span-2"
        >
          {(props) => (
            <select
              {...props}
              value={details.series}
              onChange={(e) => editDetails({ series: Number(e.target.value) })}
              className={INPUT}
            >
              <option value={0}>{t('none')}</option>
              {series.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.title}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {organizers.length > 0 && (
        <fieldset className="min-w-0 space-y-2 text-sm sm:col-span-2">
          <legend className="font-medium">{t('organizers')}</legend>
          {organizers.map((it) => (
            <label key={it.id} className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={details.organizers.includes(it.id)}
                onChange={(e) =>
                  editDetails({
                    organizers: e.target.checked
                      ? [...details.organizers, it.id]
                      : details.organizers.filter((one) => one !== it.id),
                  })
                }
                className="mt-0.5 h-4 w-4"
              />
              {it.title}
            </label>
          ))}
        </fieldset>
      )}
    </Section>
  )
}
