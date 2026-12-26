import { useLocale, useTranslations } from 'next-intl'
import { useEditorTexts } from '@/components/articles/EditorKind'
import { LocalTime } from '@/components/activity/LocalTime'
import { SignInAgain } from '@/components/review/SignInAgain'
import type { SaveState } from '@/components/articles/useArticleSave'
import type { MyArticleFull } from '@/lib/my-articles'

/** Where the article stands: its status, time, language and public address. */
export function ArticleStatusLine({ article }: { article: MyArticleFull }) {
  const t = useEditorTexts()
  const ts = useTranslations('MyArticles')
  const locale = useLocale()
  return (
    <p className="text-sm text-gray-600">
      <strong>{ts(`status.${article.status}`)}</strong>
      {article.status === 'future' && (
        <>
          {' · '}
          <LocalTime
            seconds={Date.parse(article.publish_at) / 1000}
            locale={locale}
          />
        </>
      )}
      {' · '}
      {article.lang.toUpperCase()}
      {article.link && (
        <>
          {' · '}
          <a href={article.link} className="text-cdcf-navy hover:underline">
            {t('view')}
          </a>
        </>
      )}
    </p>
  )
}

/** What became of the last save, or of what was written since. */
export function SaveOutcome({
  status,
  isDraft,
  kept,
}: {
  status: SaveState
  isDraft: boolean
  /** Whether unsaved changes are kept in the browser. */
  kept: boolean
}) {
  const t = useEditorTexts()
  return (
    <div role="status" className="min-h-5 text-sm">
      {status.kind === 'idle' && kept && (
        <p className="text-gray-500">{t('kept')}</p>
      )}
      {status.kind === 'saved' && (
        <p className="text-green-700">
          {isDraft ? t('draftSaved') : t('saved')}
          {status.queued.length > 0 &&
            ` ${t('queued', { langs: status.queued.join(', ').toUpperCase() })}`}
        </p>
      )}
      {status.kind === 'saved' && status.translationFailed && (
        <p className="text-red-700">{t('translationFailed')}</p>
      )}
      {status.kind === 'error' && (
        <p className="text-red-700">
          {t(`errors.${status.key}`)}{' '}
          {status.key === 'expired' && <SignInAgain />}
        </p>
      )}
    </div>
  )
}
