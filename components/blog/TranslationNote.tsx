import { useTranslations } from 'next-intl'
import { Link } from '@/src/i18n/navigation'
import type { TranslationOrigin } from '@/lib/wordpress/types'

/**
 * Tells readers that an article was translated automatically, and from which
 * language, with a link to the original when it is public.
 */
export default function TranslationNote({
  origin,
}: {
  origin: TranslationOrigin
}) {
  const t = useTranslations('blog')
  return (
    <p className="mt-6 rounded-md border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600">
      {t('translatedFrom', { language: origin.locale })}
      {origin.slug && (
        <>
          {' '}
          <Link
            href={`/blog/${origin.slug}`}
            locale={origin.locale}
            hrefLang={origin.locale}
            className="font-medium text-cdcf-navy underline underline-offset-2 hover:text-cdcf-gold"
          >
            {t('readOriginal')}
          </Link>
        </>
      )}
    </p>
  )
}
