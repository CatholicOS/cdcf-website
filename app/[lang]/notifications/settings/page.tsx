import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import type { Session } from 'next-auth'
import { auth } from '@/lib/auth'
import { fetchNotificationSettings } from '@/lib/activity-api'
import { ReviewApiError } from '@/lib/review-api'
import type { NotificationSettings } from '@/lib/notification-settings'
import { Link } from '@/src/i18n/navigation'
import { NotificationSettingsForm } from '@/components/notifications/NotificationSettingsForm'
import { ReviewNotice } from '@/components/review/ReviewNotice'
import { SignInAgain } from '@/components/review/SignInAgain'

export const metadata = { robots: { index: false, follow: false } }

/** Which kinds of notification reach the user's phone and email. */
export default async function NotificationSettingsPage() {
  const session = await auth()
  if (!session?.user) {
    redirect('/api/auth/signin')
  }
  const t = await getTranslations('NotificationSettings')
  const settings = await loadSettings(session)
  if (settings === null) {
    return (
      <ReviewNotice
        title={t('title')}
        message={t('expired')}
        action={<SignInAgain />}
      />
    )
  }
  return (
    <main className="cdcf-section">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <Link
            href="/notifications"
            className="text-sm text-cdcf-navy hover:underline"
          >
            ← {t('back')}
          </Link>
          {/* One long word in German: it must break on a phone. */}
          <h1 className="cdcf-heading hyphens-auto break-words text-2xl sm:text-3xl">
            {t('title')}
          </h1>
          <p className="text-gray-600">{t('intro')}</p>
        </header>
        <NotificationSettingsForm
          initial={settings}
          userKey={session.user.email ?? session.user.name ?? undefined}
        />
      </div>
    </main>
  )
}

/** Null when the session has expired. */
async function loadSettings(
  session: Session
): Promise<NotificationSettings | null> {
  try {
    return await fetchNotificationSettings(session)
  } catch (err) {
    if (err instanceof ReviewApiError && err.status === 401) return null
    throw err
  }
}
