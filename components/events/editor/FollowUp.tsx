import { useTranslations } from 'next-intl'
import { EditorContent } from '@tiptap/react'
import { EditorToolbar } from '@/components/EditorToolbar'
import { Field, INPUT } from '@/components/articles/fields'
import { Choices, withChosen } from '@/components/events/editor/LinkFields'
import { Section, type SectionProps } from '@/components/events/editor/Section'
import type { EventStatus } from '@/lib/events/model'
import type { MyEventFull } from '@/lib/my-events'

/** For a published event: whether it takes place, and what came of it. */
export function FollowUp({
  id,
  form,
  options,
  event,
}: Omit<SectionProps, 'problem'> & {
  /** As last saved. */
  event: MyEventFull
}) {
  const t = useTranslations('EventEditor')
  const { details, editDetails } = form
  const saved = event.details
  // It takes a new start to reschedule one: see StartChange.
  const moved = saved.status === 'rescheduled' || saved.previous_start !== ''
  const statuses: EventStatus[] = [
    'scheduled',
    ...(moved ? (['rescheduled'] as const) : []),
    'postponed',
    'cancelled',
  ]
  const press = withChosen(options.press, event.linked, [
    ...saved.press,
    ...details.press,
  ])
  return (
    <Section legend={t('followUp')}>
      <Field
        id={`${id}-status`}
        label={t('status')}
        hint={t('statusHint')}
        className="sm:col-span-2"
      >
        {(props) => (
          <select
            {...props}
            value={details.status}
            onChange={(e) =>
              editDetails({ status: e.target.value as EventStatus })
            }
            className={INPUT}
          >
            {statuses.map((status) => (
              <option key={status} value={status}>
                {t(`statuses.${status}`)}
              </option>
            ))}
          </select>
        )}
      </Field>
      {press.length > 0 && (
        <Choices
          legend={t('press')}
          offered={press}
          chosen={details.press}
          onChange={(press) => editDetails({ press })}
        />
      )}
      <Field
        id={`${id}-highlights`}
        label={t('highlights')}
        hint={t('highlightsHint')}
        className="sm:col-span-2"
      >
        {(props) => (
          <input
            {...props}
            type="text"
            value={details.highlights}
            onChange={(e) => editDetails({ highlights: e.target.value })}
            className={INPUT}
          />
        )}
      </Field>
      <div className="min-w-0 sm:col-span-2">
        <span id={`${id}-writeup`} className="mb-1 block text-sm font-medium">
          {t('writeup')}
        </span>
        <EditorToolbar
          editor={form.writeup}
          ariaLabel={`${t('writeup')}: ${t('toolbar')}`}
          variant="article"
        />
        <EditorContent editor={form.writeup} />
        <p className="mt-1 text-xs text-gray-500">{t('writeupHint')}</p>
      </div>
    </Section>
  )
}
