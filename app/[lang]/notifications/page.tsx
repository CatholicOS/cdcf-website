import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import type { Session } from 'next-auth'
import { auth } from '@/lib/auth'
import { fetchNotifications } from '@/lib/activity-api'
import { ReviewApiError, fetchInbox, fetchReviewMe } from '@/lib/review-api'
import { inboxHref } from '@/lib/review-inbox'
import {
  loadMergedPage,
  noticeEntry,
  reviewEntry,
  type EntrySource,
  type NoticeEntry,
} from '@/lib/notices'
import { Link } from '@/src/i18n/navigation'
import { InboxItemSummary } from '@/components/review/InboxItemSummary'
import { ReviewNotice } from '@/components/review/ReviewNotice'
import { SignInAgain } from '@/components/review/SignInAgain'
import { NoticeItem } from '@/components/notifications/NoticeItem'
import { RemovableRow } from '@/components/notifications/RemovableRow'
import { MarkAllNoticesRead } from '@/components/notifications/MarkAllNoticesRead'

const PAGE_SIZE = 20
/** Each page reads every earlier one of both lists, so the depth is capped. */
const MAX_PAGE = 50

export const metadata = { robots: { index: false, follow: false } }

/**
 * Every notice of the signed-in user, newest first: general notices
 * (translations) and, for council and Board members, review notices, which
 * keep their own wording and lead to the review workspace.
 */
export default async function NotificationsPage({
  searchParams,
}: {
  params: Promise<{ lang: string }>
  searchParams: Promise<{ page?: string }>
}) {
  const session = await auth()
  if (!session?.user) {
    redirect('/api/auth/signin')
  }
  const t = await getTranslations('Notices')
  const tr = await getTranslations('Review')
  const ts = await getTranslations('NotificationSettings')
  const query = await searchParams
  const page = Math.min(
    MAX_PAGE,
    Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1)
  )

  const loaded = await loadNotices(session, page)
  if (loaded.kind === 'expired') {
    return (
      <ReviewNotice
        title={t('title')}
        message={tr('errors.sessionExpired')}
        action={<SignInAgain />}
      />
    )
  }
  const { entries, hasMore, unread, member } = loaded
  const href = (p: number) =>
    p > 1 ? `/notifications?page=${p}` : '/notifications'
  const now = new Date()

  return (
    <main className="cdcf-section">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <h1 className="cdcf-heading text-3xl">{t('title')}</h1>
          <p className="text-gray-600">{t('intro')}</p>
        </header>
        <div className="flex justify-between gap-3 border-b border-gray-200 pb-2">
          <Link
            href="/notifications/settings"
            className="text-sm text-cdcf-navy hover:underline"
          >
            {ts('title')}
          </Link>
          <MarkAllNoticesRead disabled={unread === 0} review={member} />
        </div>
        {entries.length === 0 ? (
          <p className="text-gray-500">{t('empty')}</p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
            {entries.map((entry) =>
              entry.source === 'notice' ? (
                <RemovableRow
                  key={`n${entry.notice.id}`}
                  source="notice"
                  id={entry.notice.id}
                >
                  <NoticeItem
                    notice={entry.notice}
                    now={now}
                    className="gap-3 px-4 py-3 text-sm hover:bg-gray-50"
                  />
                </RemovableRow>
              ) : (
                <RemovableRow
                  key={`r${entry.item.event_id}`}
                  source="review"
                  id={entry.item.event_id}
                >
                  <Link
                    href={inboxHref(entry.item)}
                    className="flex items-start gap-3 px-4 py-3 text-sm hover:bg-gray-50"
                  >
                    <span
                      className={
                        entry.item.read
                          ? 'mt-1.5 h-2 w-2 shrink-0'
                          : 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-cdcf-navy'
                      }
                    >
                      {!entry.item.read && (
                        <span className="sr-only">{t('unreadMarker')}</span>
                      )}
                    </span>
                    <InboxItemSummary item={entry.item} now={now} />
                  </Link>
                </RemovableRow>
              )
            )}
          </ul>
        )}
        {entries.length > 0 && (
          <p className="text-xs text-gray-500">{t('removeHint')}</p>
        )}
        {(page > 1 || hasMore) && (
          <nav
            className="flex justify-between text-sm"
            aria-label={t('pagination')}
          >
            {page > 1 ? (
              <Link
                href={href(page - 1)}
                className="text-cdcf-navy hover:underline"
              >
                ← {t('newer')}
              </Link>
            ) : (
              <span />
            )}
            {hasMore && page < MAX_PAGE && (
              <Link
                href={href(page + 1)}
                className="text-cdcf-navy hover:underline"
              >
                {t('older')} →
              </Link>
            )}
          </nav>
        )}
      </div>
    </main>
  )
}

type NoticesLoad =
  | {
      kind: 'ok'
      entries: NoticeEntry[]
      hasMore: boolean
      unread: number
      member: boolean
    }
  | { kind: 'expired' }

// Data loading stays outside the component body so no JSX is built inside
// try/catch (react-hooks/error-boundaries).
async function loadNotices(
  session: Session,
  page: number
): Promise<NoticesLoad> {
  try {
    const me = await fetchReviewMe(session)
    // Every page of a list carries its unread total; keep the first's.
    const unread = { notices: 0, review: 0 }
    const notices: EntrySource = async (p) => {
      const r = await fetchNotifications(session, { page: p })
      if (p === 1) unread.notices = r.unread
      return { entries: r.items.map(noticeEntry), hasMore: r.hasMore }
    }
    const review: EntrySource = async (p) => {
      const r = await fetchInbox(session, { page: p })
      if (p === 1) unread.review = r.unread
      return { entries: r.items.map(reviewEntry), hasMore: r.has_more }
    }
    const merged = await loadMergedPage(
      page,
      PAGE_SIZE,
      me.member ? [notices, review] : [notices]
    )
    return {
      kind: 'ok',
      ...merged,
      unread: unread.notices + unread.review,
      member: me.member,
    }
  } catch (err) {
    if (err instanceof ReviewApiError && err.status === 401) {
      return { kind: 'expired' }
    }
    throw err
  }
}
