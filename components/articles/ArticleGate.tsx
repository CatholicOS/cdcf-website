'use client'

import { useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { ArticleEditor } from '@/components/articles/ArticleEditor'
import { ReadOnlyNotice } from '@/components/articles/ReadOnlyNotice'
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
  return <ReadOnlyNotice item={initial} reason={t('unsupported')} />
}
