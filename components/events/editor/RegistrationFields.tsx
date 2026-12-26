import { useTranslations } from 'next-intl'
import { Field, INPUT } from '@/components/articles/fields'
import { Section, type SectionProps } from '@/components/events/editor/Section'

/** Where to sign up, elsewhere, and what it costs. */
export function RegistrationFields({
  id,
  form,
  options,
  problem,
}: SectionProps) {
  const t = useTranslations('EventEditor')
  const { details, editDetails } = form
  return (
    <Section legend={t('registration')}>
      <Field
        id={`${id}-link`}
        label={t('link')}
        hint={t('linkHint')}
        problem={problem('link')}
        className="sm:col-span-2"
      >
        {(props) => (
          <input
            {...props}
            type="url"
            value={details.registration_url}
            onChange={(e) => editDetails({ registration_url: e.target.value })}
            className={INPUT}
          />
        )}
      </Field>
      <Field
        id={`${id}-price`}
        label={t('price')}
        hint={t('priceHint')}
        problem={problem('price')}
      >
        {(props) => (
          <input
            {...props}
            type="text"
            inputMode="decimal"
            value={details.price === 0 ? '' : details.price}
            onChange={(e) => editDetails({ price: e.target.value })}
            className={INPUT}
          />
        )}
      </Field>
      <Field id={`${id}-currency`} label={t('currency')}>
        {(props) => (
          <select
            {...props}
            value={details.currency}
            onChange={(e) => editDetails({ currency: e.target.value })}
            className={INPUT}
          >
            {options.currencies.map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </select>
        )}
      </Field>
    </Section>
  )
}
