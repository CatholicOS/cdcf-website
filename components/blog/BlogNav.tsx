import { getTranslations } from 'next-intl/server'
import { Link } from '@/src/i18n/navigation'

interface BlogNavProps {
  page: number
  totalPages: number
  /** Years with articles, newest first; linked on page 1. */
  years?: number[]
  /** The Blog page's path in this language; page 2 goes back to it. */
  blogPath?: string
}

const linkClass =
  'font-semibold text-cdcf-navy underline-offset-4 hover:text-cdcf-gold hover:underline'

/**
 * The way on from a page of the blog list: "See more" and the years of the
 * All articles index on the first page, Previous and Next on the others.
 */
export default async function BlogNav({
  page,
  totalPages,
  years = [],
  blogPath = '/blog',
}: BlogNavProps) {
  const t = await getTranslations('blog')

  if (page === 1) {
    return (
      <div className="cdcf-section -mt-16 flex flex-col items-center gap-6 pt-0 text-sm">
        {totalPages > 1 && (
          <Link href="/blog/page/2" className="cdcf-btn-secondary">
            {t('seeMore')}
          </Link>
        )}
        <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-gray-600">
          <Link href="/blog/all" className={linkClass}>
            {t('allArticles')}
          </Link>
          {years.map((year) => (
            <span key={year} className="flex gap-x-2">
              <span aria-hidden="true">&middot;</span>
              <Link href={`/blog/all#${year}`} className={linkClass}>
                {year}
              </Link>
            </span>
          ))}
        </p>
      </div>
    )
  }

  return (
    <nav
      aria-label={t('pagination')}
      className="cdcf-section -mt-16 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 pt-0 text-sm text-gray-600"
    >
      <Link
        href={page === 2 ? blogPath : `/blog/page/${page - 1}`}
        className={linkClass}
      >
        <span aria-hidden="true">&larr; </span>
        {t('previousPage')}
      </Link>
      <span>{t('pageOf', { page, total: totalPages })}</span>
      {page < totalPages && (
        <Link href={`/blog/page/${page + 1}`} className={linkClass}>
          {t('nextPage')}
          <span aria-hidden="true"> &rarr;</span>
        </Link>
      )}
    </nav>
  )
}
