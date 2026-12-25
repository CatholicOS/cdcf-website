'use client'

import { useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { ArticleEditor } from '@/components/articles/ArticleEditor'
import { keepsWholeText } from '@/lib/keeps-whole-text'
import type { MyArticleFull } from '@/lib/my-articles'

const never = () => () => {}

/**
 * The editor, unless the article comes from WordPress and has formatting the
 * editor would lose. That is checked in the browser, where the editor runs.
 */
export function ArticleGate({ initial }: { initial: MyArticleFull }) {
  const t = useTranslations('MyArticles')
  const kept = useSyncExternalStore(
    never,
    () => initial.web_edited || keepsWholeText(initial.content),
    () => initial.web_edited || null
  )
  if (kept) return <ArticleEditor initial={initial} />
  if (kept === null) return null
  return (
    <div className="space-y-3 rounded-md border border-gray-300 bg-gray-50 p-4">
      <p className="font-medium">{initial.title}</p>
      <p>{t('unsupported')}</p>
      <p className="flex flex-wrap gap-4 text-sm">
        {initial.edit_url && (
          <a
            href={initial.edit_url}
            className="text-cdcf-navy underline hover:no-underline"
          >
            {t('openInWordPress')}
          </a>
        )}
        {initial.link && (
          <a
            href={initial.link}
            className="text-cdcf-navy underline hover:no-underline"
          >
            {t('view')}
          </a>
        )}
      </p>
    </div>
  )
}
