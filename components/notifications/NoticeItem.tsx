'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import clsx from 'clsx'
import type { Notification } from '@/lib/activity-api'
import { languageName, noticeCount, noticeHref } from '@/lib/notices'
import { relativeTime } from '@/lib/review-inbox'
import { parseWpGmt } from '@/lib/review-ui'

const isCount = (d: unknown): d is { unread: number } =>
  !!d && typeof (d as { unread?: unknown }).unread === 'number'

/** The notice's sentence in the page's language. */
export function useNoticeText(): (notice: Notification) => string {
  const t = useTranslations('Notices')
  const locale = useLocale()
  return (notice) => {
    const data = notice.data ?? {}
    const title =
      typeof data.title === 'string' && data.title !== ''
        ? data.title
        : t('untitled')
    if (notice.kind === 'new_article') return t('newArticle', { title })
    const name =
      typeof data.name === 'string' && data.name !== ''
        ? data.name
        : t('someone')
    if (notice.kind === 'comment_waiting')
      return t('commentWaiting', { name, title })
    if (notice.kind === 'comment_posted')
      return t('commentPosted', { name, title })
    if (notice.kind === 'comment_reply')
      return t('commentReply', { name, title })
    if (notice.kind === 'comment_approved')
      return t('commentApproved', { title })
    if (notice.kind === 'translation_complete') {
      return t('complete', { title, count: noticeCount(data) })
    }
    if (notice.kind === 'translation_failed') {
      const lang = typeof data.lang === 'string' ? data.lang : ''
      return t('failed', { title, language: languageName(lang, locale) })
    }
    return title
  }
}

/**
 * One general notice (about a translation, a new article or a comment): its
 * sentence and age, linking to the item on the site. Following it marks it
 * read; the request outlives the navigation (`keepalive`) and its failure
 * is not shown. A notice without a web address renders without a link.
 */
export function NoticeItem({
  notice,
  now,
  className,
  onFollow,
  onRead,
}: {
  notice: Notification
  now: Date
  className?: string
  /** Called on click, before the mark-read request. */
  onFollow?: () => void
  /** The unread count WordPress reports once the notice is marked read. */
  onRead?: (unread: number) => void
}) {
  const t = useTranslations('Notices')
  const locale = useLocale()
  const text = useNoticeText()
  const href = noticeHref(notice.data?.link)
  const created = parseWpGmt(notice.createdAt)
  // Marked read here, for a page that does not re-render it as read.
  const [readHere, setReadHere] = useState(false)
  const read = notice.read || readHere

  const markRead = () => {
    onFollow?.()
    if (read) return
    fetch('/api/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [notice.id] }),
      cache: 'no-store',
      keepalive: true,
    })
      .then((res) => {
        if (!res.ok) return null
        setReadHere(true)
        return res.json()
      })
      .then((body: unknown) => {
        if (isCount(body)) onRead?.(body.unread)
      })
      .catch(() => {
        /* not surfaced: the notice stays unread */
      })
  }

  const content = (
    <>
      <span
        aria-hidden="true"
        className={clsx(
          'mt-1.5 h-2 w-2 shrink-0',
          !read && 'rounded-full bg-cdcf-navy'
        )}
      />
      {!read && <span className="sr-only">{t('unreadMarker')}</span>}
      <span className="flex flex-col gap-0.5">
        <span className={read ? 'text-gray-600' : 'font-medium text-gray-900'}>
          {text(notice)}
        </span>
        {!Number.isNaN(created.getTime()) && (
          <time
            dateTime={created.toISOString()}
            className="text-xs text-gray-500"
          >
            {relativeTime(created, now, locale)}
          </time>
        )}
      </span>
    </>
  )

  const classes = clsx('flex w-full items-start gap-2 text-left', className)
  return href ? (
    <a href={href} onClick={markRead} className={classes}>
      {content}
    </a>
  ) : (
    <button type="button" onClick={markRead} className={classes}>
      {content}
    </button>
  )
}
