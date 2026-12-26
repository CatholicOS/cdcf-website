import { useTranslations } from 'next-intl'
import { Field, INPUT } from '@/components/articles/fields'
import { Section, type SectionProps } from '@/components/events/editor/Section'

/** `2027-05-03 18:30:00` as the value of a `datetime-local` input. */
const toInput = (wall: string) => wall.slice(0, 16).replace(' ', 'T')
/** And back; '' while the author has not entered all of it. */
const fromInput = (value: string) =>
  value && `${value.replace('T', ' ')}:00`.slice(0, 19)

/** When it takes place, in the time at the venue, never converted. */
export function WhenFields({ id, form, options, problem }: SectionProps) {
  const t = useTranslations('EventEditor')
  const { details, editDetails } = form
  const zones = options.timezones.some((zone) => zone.id === details.timezone)
    ? options.timezones
    : [{ id: details.timezone, title: details.timezone }, ...options.timezones]
  return (
    <Section legend={t('when')}>
      <Field id={`${id}-start`} label={t('start')} problem={problem('start')}>
        {(props) => (
          <input
            {...props}
            type="datetime-local"
            value={toInput(details.start)}
            onChange={(e) => editDetails({ start: fromInput(e.target.value) })}
            className={INPUT}
          />
        )}
      </Field>
      <Field
        id={`${id}-end`}
        label={t('end')}
        hint={t('endHint')}
        problem={problem('end')}
      >
        {(props) => (
          <input
            {...props}
            type="datetime-local"
            value={toInput(details.end)}
            onChange={(e) => editDetails({ end: fromInput(e.target.value) })}
            className={INPUT}
          />
        )}
      </Field>
      <Field
        id={`${id}-timezone`}
        label={t('zone')}
        hint={t('zoneHint')}
        className="sm:col-span-2"
      >
        {(props) => (
          <select
            {...props}
            value={details.timezone}
            onChange={(e) => editDetails({ timezone: e.target.value })}
            className={INPUT}
          >
            {zones.map((zone) => (
              <option key={zone.id} value={zone.id}>
                {zone.title}
              </option>
            ))}
          </select>
        )}
      </Field>
    </Section>
  )
}
