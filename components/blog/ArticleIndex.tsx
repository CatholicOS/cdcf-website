import { getTranslations } from 'next-intl/server'
import Byline from './Byline'
import { entryDate, type FeedEntry, type YearGroup } from '@/lib/blog-list'
import { defaultLocale } from '@/src/i18n/routing'
import { Link } from '@/src/i18n/navigation'

const linkClass =
  'font-semibold text-cdcf-navy underline-offset-4 hover:text-cdcf-gold hover:underline'

/** One article: day, title, author and, for Substack, where it is. */
function ArticleRow({
  entry,
  source,
  substackLang,
}: {
  entry: FeedEntry
  /** Labels of a Substack post: "Substack", and its language if it differs. */
  source: string[]
  /** Language of Substack titles, when it is not the page's own. */
  substackLang?: string
}) {
  const date = entryDate(entry)
  const { byline } = entry
  const labels = entry.kind === 'substack' ? source : []
  return (
    <li className="flex gap-4 py-2">
      {date && (
        <time
          dateTime={date.toISOString().slice(0, 10)}
          className="w-6 shrink-0 text-right text-gray-500 tabular-nums"
        >
          {date.getUTCDate()}
        </time>
      )}
      <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:justify-between sm:gap-6">
        {entry.kind === 'wp' ? (
          <Link href={`/blog/${entry.post.slug}`} className={linkClass}>
            {entry.post.title}
          </Link>
        ) : (
          <a href={entry.post.url} lang={substackLang} className={linkClass}>
            {entry.post.title}
            <span aria-hidden="true"> ↗</span>
          </a>
        )}
        {(byline.length > 0 || labels.length > 0) && (
          <p className="text-sm text-gray-500 sm:shrink-0">
            {byline.length > 0 && <Byline people={byline} />}
            {byline.length > 0 && labels.length > 0 && ' · '}
            {labels.join(' · ')}
          </p>
        )}
      </div>
    </li>
  )
}

/** Every article by year and month, with links to each year. */
export default async function ArticleIndex({
  years,
  locale,
}: {
  years: YearGroup[]
  locale: string
}) {
  const t = await getTranslations('blog')

  if (years.length === 0) {
    const tAuthors = await getTranslations('authors')
    return (
      <p className="mt-12 text-center text-gray-500">
        {tAuthors('noArticles')}
      </p>
    )
  }

  const monthName = new Intl.DateTimeFormat(locale, {
    month: 'long',
    timeZone: 'UTC',
  })
  const source = [
    t('substackBadge'),
    ...(locale === defaultLocale ? [] : [t('inEnglish')]),
  ]

  return (
    <div className="mx-auto max-w-3xl">
      <p className="mt-6 flex flex-wrap justify-center gap-x-3 gap-y-1 text-sm text-gray-600">
        <span>{t('jumpTo')}</span>
        {years.map(({ year }) => (
          <a key={year} href={`#${year}`} className={linkClass}>
            {year}
          </a>
        ))}
      </p>

      {years.map(({ year, months }) => (
        <section key={year} className="mt-12">
          {/* The scroll margin keeps headings clear of the sticky header. */}
          <h2
            id={String(year)}
            className="cdcf-heading scroll-mt-24 border-b border-gray-200 pb-2 text-2xl"
          >
            {year}
          </h2>
          {months.map(({ month, entries }) => (
            <div key={month} className="mt-6">
              <h3
                id={`${year}-${String(month).padStart(2, '0')}`}
                className="cdcf-heading scroll-mt-24 text-lg first-letter:uppercase"
              >
                {monthName.format(new Date(Date.UTC(year, month - 1)))}
              </h3>
              <ul className="mt-2 divide-y divide-gray-100">
                {entries.map((entry) => (
                  <ArticleRow
                    key={entry.kind === 'wp' ? entry.post.slug : entry.post.url}
                    entry={entry}
                    source={source}
                    substackLang={locale === defaultLocale ? undefined : 'en'}
                  />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
