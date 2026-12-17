import { useLocale, useTranslations } from 'next-intl'
import { MAX_QUERY_LENGTH } from '@/lib/blog-search'
import { defaultLocale } from '@/src/i18n/routing'

/**
 * A search box for the blog's articles: a plain form that opens the results
 * page, so it works without JavaScript.
 */
export default function SearchBox({ query = '' }: { query?: string }) {
  const t = useTranslations('blog')
  const locale = useLocale()
  const prefix = locale === defaultLocale ? '' : `/${locale}`

  return (
    <search className="block">
      <form
        action={`${prefix}/blog/search`}
        className="mx-auto flex w-full max-w-md gap-2"
      >
        <input
          type="search"
          name="q"
          defaultValue={query}
          maxLength={MAX_QUERY_LENGTH}
          aria-label={t('searchArticles')}
          placeholder={t('searchArticles')}
          className="block min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-cdcf-navy focus:outline-none focus:ring-1 focus:ring-cdcf-navy"
        />
        <button type="submit" className="cdcf-btn-primary px-4 py-2 text-sm">
          {t('searchButton')}
        </button>
      </form>
    </search>
  )
}
