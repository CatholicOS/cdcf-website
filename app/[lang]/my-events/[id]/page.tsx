import { notFound, redirect } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { auth } from '@/lib/auth'
import type { EventOptions, MyEventFull } from '@/lib/my-events'
import { fetchEventOptions, fetchMyEvent } from '@/lib/my-events-api'
import { ReviewApiError } from '@/lib/review-api'
import { parseId } from '@/lib/review-route'
import { Link } from '@/src/i18n/navigation'
import { EventGate } from '@/components/events/editor/EventGate'
import { ReviewNotice } from '@/components/review/ReviewNotice'
import { SignInAgain } from '@/components/review/SignInAgain'

export const metadata = { robots: { index: false, follow: false } }

/** Write an event of the signed-in author, or, for an editor, of anyone. */
export default async function MyEventPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const id = parseId((await params).id)
  if (id === null) notFound()
  const session = await auth()
  if (!session?.user) redirect('/api/auth/signin')
  const t = await getTranslations('MyEvents')

  let event: MyEventFull
  let options: EventOptions
  try {
    ;[event, options] = await Promise.all([
      fetchMyEvent(session, id),
      fetchEventOptions(session, await getLocale()),
    ])
  } catch (err) {
    if (!(err instanceof ReviewApiError)) throw err
    if (err.status === 404) notFound()
    if (err.status === 401) {
      return (
        <ReviewNotice
          title={t('title')}
          message={t('expired')}
          action={<SignInAgain />}
        />
      )
    }
    if (err.status === 403 || err.code === 'not_the_original') {
      return (
        <ReviewNotice
          title={t('title')}
          message={err.status === 403 ? t('notWriter') : t('notOriginal')}
        />
      )
    }
    throw err
  }

  return (
    <main className="cdcf-section">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <Link
            href="/my-events"
            className="text-sm text-cdcf-navy hover:underline"
          >
            ← {t('title')}
          </Link>
          <h1 className="cdcf-heading text-2xl">{t('edit')}</h1>
        </header>
        <EventGate key={event.id} initial={event} options={options} />
      </div>
    </main>
  )
}
