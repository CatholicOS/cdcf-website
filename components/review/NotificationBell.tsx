'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { BellIcon } from '@heroicons/react/24/outline'
import { Link, usePathname, useRouter } from '@/src/i18n/navigation'
import { jsonInit, reviewFetch } from '@/lib/review-client'
import {
  INBOX_CHANGED_EVENT,
  inboxHref,
  REVIEW_TARGET_EVENT,
  type ReviewTargetDetail,
} from '@/lib/review-inbox'
import type { InboxCount, InboxItem, InboxPage } from '@/lib/review-types'
import type { NotificationPage } from '@/lib/activity-api'
import { NOTICE_EVENT } from '@/lib/activity-client'
import {
  noticeEntry,
  reviewEntry,
  sortEntries,
  type NoticeEntry,
} from '@/lib/notices'
import { NoticeItem } from '@/components/notifications/NoticeItem'
import { InboxItemSummary } from './InboxItemSummary'
import { PushToggle } from './PushToggle'
import { refreshPushSubscription } from '@/lib/push-client'

// Just under a minute: WordPress caches a verified bearer token for 60 s,
// so a poll inside that window skips the identity provider round-trip.
export const BELL_POLL_MS = 55_000
export const BELL_ITEMS = 10

const isCount = (d: unknown): d is InboxCount =>
  !!d && typeof (d as InboxCount).unread === 'number'
const isPage = (d: unknown): d is InboxPage =>
  isCount(d) && Array.isArray((d as InboxPage).items)
const isNoticePage = (d: unknown): d is NotificationPage =>
  isCount(d) && Array.isArray((d as NotificationPage).items)

/**
 * Header bell: review notices for council and Board members (`review`) and
 * general notices, such as translations, for users who receive them
 * (`notices`), in one count and one list, newest first. Polls the unread
 * counts about once a minute while the tab is visible, and again on
 * navigation (opening a workspace marks its notifications read), when the
 * inbox page marks them read, or when a notice arrives on the activity
 * stream. Every failure keeps the last known state.
 */
export function NotificationBell({
  userKey,
  signedInAt,
  review = true,
  notices = false,
}: {
  userKey?: string
  /** When the session was established; see refreshPushSubscription. */
  signedInAt?: number
  review?: boolean
  notices?: boolean
}) {
  const t = useTranslations('Review.inbox')
  const ts = useTranslations('NotificationSettings')
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const [reviewUnread, setReviewUnread] = useState(0)
  const [noticeUnread, setNoticeUnread] = useState(0)
  const unread = (review ? reviewUnread : 0) + (notices ? noticeUnread : 0)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<NoticeEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const request = useRef(0)
  const isOpen = useRef(false)
  // Counts come from the count routes and the lists, never from a read
  // response: after a read the count is asked for again. Only the latest
  // request's counts are kept, so an earlier one answering late is ignored.
  const countRequest = useRef(0)
  const panelId = useId()

  const refreshCount = useCallback(async () => {
    const mine = ++countRequest.current
    await Promise.all([
      review &&
        reviewFetch<InboxCount>('/api/review/inbox/count').then((result) => {
          if (
            mine === countRequest.current &&
            result.ok &&
            isCount(result.data)
          )
            setReviewUnread(result.data.unread)
        }),
      notices &&
        reviewFetch<InboxCount>('/api/notifications/count').then((result) => {
          if (
            mine === countRequest.current &&
            result.ok &&
            isCount(result.data)
          )
            setNoticeUnread(result.data.unread)
        }),
    ])
  }, [review, notices])

  /** Read both lists; an answer to an earlier request is ignored. */
  const load = useCallback(async () => {
    const mine = ++request.current
    const counting = ++countRequest.current
    setFailed(false)
    const [fromReview, fromNotices] = await Promise.all([
      review ? reviewFetch<InboxPage>('/api/review/inbox') : null,
      notices ? reviewFetch<NotificationPage>('/api/notifications') : null,
    ])
    if (mine !== request.current) return
    const counts = counting === countRequest.current
    // Each list that loads is shown; the panel fails only when none does. One
    // that does not keeps the rows it had.
    const entries: NoticeEntry[] = []
    let loaded = false
    const missing: NoticeEntry['source'][] = []
    if (fromReview?.ok && isPage(fromReview.data)) {
      loaded = true
      entries.push(...fromReview.data.items.map(reviewEntry))
      if (counts) setReviewUnread(fromReview.data.unread)
    } else if (fromReview) missing.push('review')
    if (fromNotices?.ok && isNoticePage(fromNotices.data)) {
      loaded = true
      entries.push(...fromNotices.data.items.map(noticeEntry))
      if (counts) setNoticeUnread(fromNotices.data.unread)
    } else if (fromNotices) missing.push('notice')
    if (loaded)
      setItems((shown) => {
        const kept = (shown ?? []).filter((e) => missing.includes(e.source))
        return sortEntries([...entries, ...kept]).slice(0, BELL_ITEMS)
      })
    else setFailed(true)
  }, [review, notices])

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null
    const stop = () => {
      if (timer) clearInterval(timer)
      timer = null
    }
    const sync = () => {
      if (document.visibilityState !== 'visible') return stop()
      if (timer) return
      void refreshCount()
      timer = setInterval(() => void refreshCount(), BELL_POLL_MS)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [refreshCount])

  // Only when the path changes: the polling effect fetched the first count.
  const lastPath = useRef(pathname)
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    void refreshCount()
  }, [pathname, refreshCount])

  // Keep this device's subscription row alive (at most once a day). Push
  // carries review notices and general notices, for every signed-in user.
  useEffect(() => {
    void refreshPushSubscription(locale, userKey, signedInAt)
  }, [locale, userKey, signedInAt])

  useEffect(() => {
    const onChanged = () => void refreshCount()
    // The list too when it is open: it may hold a notification just removed.
    // The count is asked for by itself, last: closing the bell drops the list.
    const onInbox = () => {
      if (isOpen.current) void load()
      void refreshCount()
    }
    window.addEventListener(INBOX_CHANGED_EVENT, onInbox)
    if (notices) window.addEventListener(NOTICE_EVENT, onChanged)
    return () => {
      window.removeEventListener(INBOX_CHANGED_EVENT, onInbox)
      window.removeEventListener(NOTICE_EVENT, onChanged)
    }
  }, [refreshCount, load, notices])

  /** Close the panel; a list request still in flight is then ignored. */
  const close = useCallback((returnFocus = false) => {
    request.current++
    isOpen.current = false
    setOpen(false)
    if (returnFocus) button.current?.focus()
  }, [])

  useEffect(() => {
    if (open) panel.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointer = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true)
    }
    // Tabbing (or clicking) out of the bell and its panel closes it.
    const onFocusOut = (e: FocusEvent) => {
      if (!root.current?.contains(e.relatedTarget as Node | null)) close()
    }
    const el = root.current
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    el?.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
      el?.removeEventListener('focusout', onFocusOut)
    }
  }, [open, close])

  const toggle = async () => {
    if (open) return close()
    isOpen.current = true
    setOpen(true)
    await load()
  }

  const follow = async (item: InboxItem) => {
    close()
    const href = inboxHref(item)
    router.push(href)
    const hashAt = href.indexOf('#')
    if (hashAt !== -1) {
      window.dispatchEvent(
        new CustomEvent<ReviewTargetDetail>(REVIEW_TARGET_EVENT, {
          detail: { projectId: item.project.id, hash: href.slice(hashAt) },
        })
      )
    }
    if (!item.read) {
      await reviewFetch<InboxCount>(
        '/api/review/inbox/read',
        jsonInit('POST', { event_ids: [item.event_id] })
      )
      void refreshCount()
    }
  }

  const markAll = async () => {
    const [fromReview, fromNotices] = await Promise.all([
      review
        ? reviewFetch<InboxCount>(
            '/api/review/inbox/read',
            jsonInit('POST', { all: true })
          )
        : null,
      notices
        ? reviewFetch<InboxCount>(
            '/api/notifications/read',
            jsonInit('POST', { all: true })
          )
        : null,
    ])
    if (!fromReview?.ok && !fromNotices?.ok) return
    // Whatever list is open now, opened before or during the marking, is
    // read again: WordPress says which rows are read, never a guess here.
    // The count is asked for last, on its own: it is then the latest count
    // request, and it lands even if the panel closes before the list does.
    if (isOpen.current) void load()
    void refreshCount()
  }

  /** The notice followed or clicked is read; the count is asked again. */
  const noticeRead = (id: number) => {
    void refreshCount()
    setItems(
      (prev) =>
        prev?.map((e) =>
          e.source === 'notice' && e.notice.id === id
            ? { ...e, notice: { ...e.notice, read: true } }
            : e
        ) ?? prev
    )
  }

  const now = new Date()
  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-controls={open ? panelId : undefined}
        aria-expanded={open}
        aria-label={unread > 0 ? t('bellUnread', { count: unread }) : t('bell')}
        onClick={() => void toggle()}
        className="relative inline-flex items-center rounded-md p-2 text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
      >
        <BellIcon className="h-5 w-5" aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold leading-4 text-white"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        // Below sm the bell sits left of the account and menu buttons, so a
        // panel anchored to it would run off screen: span the viewport
        // under the 4rem header instead.
        <section
          ref={panel}
          id={panelId}
          tabIndex={-1}
          aria-label={t('title')}
          className="fixed inset-x-4 top-16 z-50 mt-1 rounded-md border border-gray-200 bg-white shadow-lg focus:outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:w-80"
        >
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2">
            <span className="text-sm font-semibold text-gray-900">
              {t('title')}
            </span>
            <button
              type="button"
              onClick={() => void markAll()}
              disabled={unread === 0}
              className="text-xs text-cdcf-navy hover:underline disabled:text-gray-400 disabled:no-underline"
            >
              {t('markAllRead')}
            </button>
          </div>
          {failed ? (
            <p className="px-4 py-3 text-sm text-red-700">{t('loadFailed')}</p>
          ) : items === null ? (
            <p className="px-4 py-3 text-sm text-gray-500">{t('loading')}</p>
          ) : items.length === 0 ? (
            <p className="px-4 py-3 text-sm text-gray-500">{t('empty')}</p>
          ) : (
            <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto">
              {items.map((entry) =>
                entry.source === 'notice' ? (
                  <li key={`n${entry.notice.id}`}>
                    <NoticeItem
                      notice={entry.notice}
                      now={now}
                      onFollow={() => close()}
                      onRead={() => noticeRead(entry.notice.id)}
                      className="px-4 py-2 text-sm hover:bg-gray-50"
                    />
                  </li>
                ) : (
                  <li key={`r${entry.item.event_id}`}>
                    <ReviewRow
                      item={entry.item}
                      now={now}
                      unreadMarker={t('unreadMarker')}
                      onFollow={() => void follow(entry.item)}
                    />
                  </li>
                )
              )}
            </ul>
          )}
          <div className="flex justify-between gap-3 border-t border-gray-100 px-4 py-2">
            <Link
              href="/notifications/settings"
              onClick={() => close()}
              className="text-sm text-cdcf-navy hover:underline"
            >
              {ts('settings')}
            </Link>
            <Link
              href={notices ? '/notifications' : '/review/inbox'}
              onClick={() => close()}
              className="text-sm text-cdcf-navy hover:underline"
            >
              {t('viewAll')}
            </Link>
          </div>
          <PushToggle userKey={userKey} />
        </section>
      )}
    </div>
  )
}

function ReviewRow({
  item,
  now,
  unreadMarker,
  onFollow,
}: {
  item: InboxItem
  now: Date
  unreadMarker: string
  onFollow: () => void
}) {
  return (
    <button
      type="button"
      onClick={onFollow}
      className="flex w-full items-start gap-2 px-4 py-2 text-left text-sm hover:bg-gray-50"
    >
      <span
        aria-hidden="true"
        className={
          item.read
            ? 'mt-1.5 h-2 w-2 shrink-0'
            : 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-cdcf-navy'
        }
      />
      {!item.read && <span className="sr-only">{unreadMarker}</span>}
      <InboxItemSummary item={item} now={now} />
    </button>
  )
}
