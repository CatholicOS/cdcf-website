import { getTranslations } from 'next-intl/server'
import type { EventView } from '@/lib/events/model'
import { registrationPlatform } from '@/lib/events/registration'
import { isUpcoming } from '@/lib/events/time'

const PLATFORM_NAMES = { luma: 'Luma', eventbrite: 'Eventbrite' } as const

/**
 * The external registration link, named after its platform. Only for an
 * upcoming event that is neither cancelled nor postponed and has an
 * http(s) registration URL.
 */
export default async function RegisterButton({
  event,
  now = new Date(),
}: {
  event: Pick<EventView, 'end' | 'status' | 'registrationUrl'>
  now?: Date
}) {
  const platform = registrationPlatform(event.registrationUrl)
  if (
    !platform ||
    !isUpcoming(event, now) ||
    event.status === 'cancelled' ||
    event.status === 'postponed'
  ) {
    return null
  }
  const t = await getTranslations('events')
  return (
    <a
      href={event.registrationUrl ?? undefined}
      target="_blank"
      rel="noopener"
      className="cdcf-btn-primary"
    >
      {platform === 'other'
        ? t('register')
        : t('registerOn', { platform: PLATFORM_NAMES[platform] })}
    </a>
  )
}
