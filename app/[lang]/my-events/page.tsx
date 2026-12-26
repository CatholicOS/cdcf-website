import { redirect as leave } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { auth } from '@/lib/auth'
import type { MyEventList } from '@/lib/my-events'
import { fetchMyEvents } from '@/lib/my-events-api'
import { ReviewApiError } from '@/lib/review-api'
import { redirect } from '@/src/i18n/navigation'
import { EventList } from '@/components/events/editor/EventList'
import { ReviewNotice } from '@/components/review/ReviewNotice'
import { SignInAgain } from '@/components/review/SignInAgain'

export const metadata = { robots: { index: false, follow: false } }

/** The signed-in author's own events; an editor may also see everyone's. */
export default async function MyEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; scope?: string }>
}) {
  const session = await auth()
  if (!session?.user) leave('/api/auth/signin')
  const t = await getTranslations('MyEvents')
  const query = await searchParams
  const scope = query.scope === 'all' ? 'all' : 'mine'
  const raw = query.page ?? '1'
  const page = /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : 1

  let list: MyEventList
  try {
    list = await fetchMyEvents(session, page, scope)
  } catch (err) {
    if (err instanceof ReviewApiError && err.status === 401) {
      return (
        <ReviewNotice
          title={t('title')}
          message={t('expired')}
          action={<SignInAgain />}
        />
      )
    }
    // Not an editor any more, perhaps: their own events are still theirs.
    if (err instanceof ReviewApiError && err.code === 'event_forbidden') {
      redirect({ href: '/my-events', locale: await getLocale() })
    }
    if (err instanceof ReviewApiError && err.status === 403) {
      return <ReviewNotice title={t('title')} message={t('notWriter')} />
    }
    throw err
  }

  return (
    <main className="cdcf-section">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <h1 className="cdcf-heading text-3xl">{t('title')}</h1>
          <p className="text-gray-600">{t('intro')}</p>
        </header>
        <EventList list={list} page={page} scope={scope} />
      </div>
    </main>
  )
}
