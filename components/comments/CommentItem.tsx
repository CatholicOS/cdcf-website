'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { type ArticleComment, commentParts } from '@/lib/comments'
import { localeLabels } from '@/src/i18n/locale-labels'

/** One comment; `children` are its buttons, errors and answer form. */
export function CommentItem({
  comment,
  children,
}: {
  comment: ArticleComment
  children?: ReactNode
}) {
  const t = useTranslations('Comments')
  const locale = useLocale()
  const id = `comment-${comment.id}`

  if (comment.deleted) {
    return (
      <div
        id={id}
        tabIndex={-1}
        className="scroll-mt-28 rounded text-gray-500 italic outline-offset-4"
      >
        {t('deletedComment')}
      </div>
    )
  }

  const language =
    comment.lang !== locale
      ? localeLabels[comment.lang as keyof typeof localeLabels]
      : undefined
  return (
    <div
      id={id}
      tabIndex={-1}
      className="scroll-mt-28 rounded outline-offset-4"
    >
      <div className="flex flex-wrap items-center gap-x-2 text-sm text-gray-600">
        <span className="font-medium text-gray-900">
          {comment.name || t('formerMember')}
        </span>
        {comment.is_author && (
          <span className="rounded bg-cdcf-navy px-1.5 text-xs text-white">
            {t('author')}
          </span>
        )}
        <time dateTime={comment.date}>
          {new Date(comment.date).toLocaleDateString(locale, {
            dateStyle: 'long',
          })}
        </time>
        {language && <span>{language}</span>}
        {comment.answers && (
          <span>{t('answering', { name: comment.answers })}</span>
        )}
      </div>
      {comment.waiting && (
        <span className="text-sm font-medium text-amber-800">
          {t('waiting')}
        </span>
      )}
      <p
        lang={comment.lang || undefined}
        className="mt-1 break-words whitespace-pre-wrap"
      >
        {commentParts(comment.text).map((part) =>
          part.href ? (
            <a
              key={part.at}
              href={part.href}
              rel="ugc nofollow noopener"
              className="text-cdcf-navy underline"
            >
              {part.text}
            </a>
          ) : (
            part.text
          )
        )}
      </p>
      {children}
    </div>
  )
}
