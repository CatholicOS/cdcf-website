'use client'

import { useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { ForEvents } from '@/components/articles/EditorKind'
import { ReadOnlyNotice } from '@/components/articles/ReadOnlyNotice'
import { EventEditor } from '@/components/events/editor/EventEditor'
import { keepsWholeText } from '@/lib/keeps-whole-text'
import type { EventOptions, MyEventFull } from '@/lib/my-events'

const never = () => () => {}

/**
 * The editor, unless a version belongs to somebody else or a text has
 * formatting the editor would lose. In the browser only: the form starts in
 * its time zone and names the countries.
 */
export function EventGate({
  initial,
  options,
}: {
  initial: MyEventFull
  options: EventOptions
}) {
  const t = useTranslations('MyEvents')
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false
  )
  if (!inBrowser) return null
  const kept =
    (initial.web_edited || keepsWholeText(initial.content)) &&
    (initial.writeup_web_edited || keepsWholeText(initial.details.writeup))
  const reason = initial.locked
    ? t('versionLocked')
    : kept
      ? null
      : t('unsupported')
  return (
    <ForEvents>
      {reason ? (
        <ReadOnlyNotice item={initial} reason={reason} />
      ) : (
        <EventEditor initial={initial} options={options} />
      )}
    </ForEvents>
  )
}
