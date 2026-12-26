import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Field, INPUT } from '@/components/articles/fields'
import { Section, type SectionProps } from '@/components/events/editor/Section'
import { ATTENDANCES } from '@/lib/my-events'

const ATTENDANCE_TEXTS = {
  in_person: 'inPerson',
  online: 'online',
  hybrid: 'hybrid',
} as const
/** In the order of the form, with what the browser may fill in. */
const PLACE = [
  ['venue_name', 'venue'],
  ['street_address', 'street'],
  ['postal_code', 'postalCode'],
  ['city', 'city'],
  ['region', 'region'],
] as const

/** The countries on offer by their names in this language, in its order. */
function useCountries(codes: string[]) {
  const locale = useLocale()
  return useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'region' })
    return codes
      .map((code) => ({ code, name: names.of(code) ?? code }))
      .sort((a, b) => a.name.localeCompare(b.name, locale))
  }, [codes, locale])
}

/** Where it takes place. An online event has no address. */
export function WhereFields({ id, form, options, problem }: SectionProps) {
  const t = useTranslations('EventEditor')
  const { details, editDetails } = form
  const countries = useCountries(options.countries)
  return (
    <Section legend={t('where')}>
      <div
        role="radiogroup"
        aria-label={t('attendance')}
        className="flex flex-wrap gap-x-6 gap-y-2 text-sm sm:col-span-2"
      >
        {ATTENDANCES.map((attendance) => (
          <label key={attendance} className="flex items-center gap-2">
            <input
              type="radio"
              name={`${id}-attendance`}
              checked={details.attendance === attendance}
              onChange={() => editDetails({ attendance })}
            />
            {t(ATTENDANCE_TEXTS[attendance])}
          </label>
        ))}
      </div>
      {details.attendance !== 'online' && (
        <>
          {PLACE.map(([name, text]) => (
            <Field
              key={name}
              id={`${id}-${name}`}
              label={t(text)}
              className={name === 'venue_name' ? 'sm:col-span-2' : undefined}
            >
              {(props) => (
                <input
                  {...props}
                  type="text"
                  value={details[name]}
                  onChange={(e) => editDetails({ [name]: e.target.value })}
                  className={INPUT}
                />
              )}
            </Field>
          ))}
          <Field
            id={`${id}-country`}
            label={t('country')}
            problem={problem('country')}
          >
            {(props) => (
              <select
                {...props}
                value={details.country}
                onChange={(e) => editDetails({ country: e.target.value })}
                className={INPUT}
              >
                <option value="">{t('choose')}</option>
                {countries.map(({ code, name }) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </>
      )}
    </Section>
  )
}
