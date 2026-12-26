'use client'

import { useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { CoverField } from '@/components/articles/CoverField'
import { EditorFrame } from '@/components/articles/EditorFrame'
import { SummaryField, TitleField } from '@/components/articles/fields'
import { TextField } from '@/components/articles/TextField'
import { useEditorSession } from '@/components/articles/useEditorSession'
import { LinkFields } from '@/components/events/editor/LinkFields'
import { RegistrationFields } from '@/components/events/editor/RegistrationFields'
import type { SectionProps } from '@/components/events/editor/Section'
import {
  useEventForm,
  type EventForm,
} from '@/components/events/editor/useEventForm'
import { WhenFields } from '@/components/events/editor/WhenFields'
import { WhereFields } from '@/components/events/editor/WhereFields'
import { wallTimeToInstant } from '@/lib/events/time'
import { sameText } from '@/lib/keeps-whole-text'
import {
  eventProblems,
  type EventDraft,
  type EventOptions,
  type EventProblem,
  type MyEventFull,
} from '@/lib/my-events'

/** Whether it is over, by the time at the venue. */
function isPast({ start, end, timezone }: EventDraft): boolean {
  if (!start) return false
  try {
    return wallTimeToInstant(end || start, timezone).getTime() < Date.now()
  } catch {
    return false
  }
}

/** Whether anything that is translated differs from what was last saved. */
function textChanged(event: MyEventFull, form: EventForm): boolean {
  const { venue_name, city } = form.details
  return (
    form.title.trim() !== event.title ||
    form.excerpt.trim() !== event.excerpt ||
    venue_name.trim() !== event.details.venue_name ||
    city.trim() !== event.details.city ||
    !sameText(form.read().content, event.content)
  )
}

/**
 * What is wrong with the form, shown from the first attempt to save or publish
 * until it is saved, and kept up with what the author corrects.
 */
function useProblems(id: string, form: EventForm) {
  const t = useTranslations('EventEditor')
  const [goal, setGoal] = useState<'save' | 'public' | null>(null)
  const find = (toBePublic: boolean) =>
    eventProblems(form.title, form.read().content, form.details, toBePublic)
  const shown = goal ? find(goal === 'public') : []
  return {
    any: shown.length > 0,
    problem: (name: EventProblem) =>
      shown.includes(name) ? t(`problems.${name}`) : undefined,
    /** Whether there is nothing wrong; otherwise go to the first problem. */
    ready: (toBePublic: boolean): boolean => {
      const [first] = find(toBePublic)
      setGoal(toBePublic ? 'public' : 'save')
      if (!first) return true
      if (first === 'text') form.editor?.commands.focus()
      else document.getElementById(`${id}-${first}`)?.focus()
      return false
    },
    reset: () => setGoal(null),
  }
}

/** Write one event: what an article has, and when, where and with whom. */
export function EventEditor({
  initial,
  options,
}: {
  initial: MyEventFull
  options: EventOptions
}) {
  const t = useTranslations('EventEditor')
  const id = useId()
  // Null until the author decides: then ticked when a text changed.
  const [retranslate, setRetranslate] = useState<boolean | null>(null)
  const onEdit = useRef<() => void>(() => {})
  const [zones] = useState(() => options.timezones.map((zone) => zone.id))
  const form = useEventForm(initial, zones, `${id}-text`, onEdit)
  const { any, problem, ready, reset } = useProblems(id, form)
  const session = useEditorSession(initial, form, onEdit, () => {
    setRetranslate(null)
    reset()
  })
  const { article: event, unsaved } = session
  const section: SectionProps = { id, form, options, problem }
  return (
    <EditorFrame
      session={session}
      retranslate={
        event.status === 'publish' &&
        (retranslate ?? (unsaved.dirty && textChanged(event, form)))
      }
      onRetranslate={setRetranslate}
      ready={ready}
      problems={any ? t('fix') : undefined}
      previewNeeds={form.details.start ? undefined : t('previewNeedsStart')}
      publishNote={isPast(form.details) ? t('past') : undefined}
    >
      <TitleField id={`${id}-title`} form={form} problem={problem('title')} />
      <WhenFields {...section} />
      <WhereFields {...section} />
      <RegistrationFields {...section} />
      <LinkFields {...section} initial={event.details} linked={event.linked} />
      <CoverField session={session} form={form} hint={t('coverHint')} />
      <SummaryField id={`${id}-excerpt`} form={form} />
      <TextField
        session={session}
        form={form}
        labelId={`${id}-text`}
        problem={problem('text')}
      />
    </EditorFrame>
  )
}
