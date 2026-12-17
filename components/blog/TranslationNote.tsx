import { useTranslations } from 'next-intl'
import { Link } from '@/src/i18n/navigation'
import type { TranslationOrigin } from '@/lib/wordpress/types'

const LINK =
  'font-medium text-cdcf-navy underline underline-offset-2 hover:text-cdcf-gold'

/**
 * Tells readers that an article was translated automatically, and from which
 * language, with a link to the original when it is public: on Substack if it
 * was published there (`substackUrl`), otherwise on this site.
 */
export default function TranslationNote({
  origin,
  substackUrl,
}: {
  origin: TranslationOrigin
  substackUrl?: string | null
}) {
  const t = useTranslations('blog')
  return (
    <p className="mt-6 rounded-md border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600">
      {t('translatedFrom', { language: origin.locale })}
      {substackUrl ? (
        <>
          {' '}
          <a href={substackUrl} hrefLang={origin.locale} className={LINK}>
            {t('readOriginal')}
          </a>
        </>
      ) : (
        origin.slug && (
          <>
            {' '}
            <Link
              href={`/blog/${origin.slug}`}
              locale={origin.locale}
              hrefLang={origin.locale}
              className={LINK}
            >
              {t('readOriginal')}
            </Link>
          </>
        )
      )}
    </p>
  )
}
