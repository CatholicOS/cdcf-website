import { useTranslations } from 'next-intl'
import { Field, INPUT } from '@/components/articles/fields'
import { Section, type SectionProps } from '@/components/events/editor/Section'
import type { EventChoice } from '@/lib/my-events'

/** The choices on offer, and those already made that no longer are. */
export function withChosen(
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

/** Choices of which any number can be made. */
export function Choices({
  legend,
  offered,
  chosen,
  onChange,
}: {
  legend: string
  offered: EventChoice[]
  chosen: number[]
  onChange: (chosen: number[]) => void
}) {
  return (
    <fieldset className="min-w-0 space-y-2 text-sm sm:col-span-2">
      <legend className="font-medium">{legend}</legend>
      {offered.map(({ id, title }) => (
        <label key={id} className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={chosen.includes(id)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...chosen, id]
                  : chosen.filter((one) => one !== id)
              )
            }
            className="mt-0.5 h-4 w-4"
          />
          {title}
        </label>
      ))}
    </fieldset>
  )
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
        <Choices
          legend={t('organizers')}
          offered={organizers}
          chosen={details.organizers}
          onChange={(organizers) => editDetails({ organizers })}
        />
      )}
    </Section>
  )
}
