import { getTranslations } from 'next-intl/server'
import type { EventPressItem } from '@/lib/events/model'
import { isHttpUrl } from '@/lib/events/registration'
import { formatShortDate } from '@/lib/events/time'

function languageName(names: Intl.DisplayNames, code: string): string {
  try {
    return names.of(code) || code
  } catch {
    return code
  }
}

function shortDate(date: string, locale: string): string {
  try {
    return formatShortDate(date, locale)
  } catch {
    return ''
  }
}

const SEP = ' · '

/**
 * "Press coverage": outlet · headline · language · date, newest first.
 * Items without an http(s) URL are left out; nothing when none remain.
 */
export default async function PressList({
  items,
  locale,
}: {
  items: EventPressItem[]
  locale: string
}) {
  const linkable = items.filter((item) => isHttpUrl(item.url))
  if (linkable.length === 0) return null
  const t = await getTranslations('events')
  const names = new Intl.DisplayNames(locale, { type: 'language' })
  // ISO dates sort as strings; the data layer keeps editor order.
  const sorted = linkable.sort((a, b) => b.date.localeCompare(a.date))
  return (
    <section>
      <h2 className="cdcf-heading text-2xl">{t('pressCoverage')}</h2>
      <ul className="mt-4 space-y-3">
        {sorted.map((item) => {
          const date = shortDate(item.date, locale)
          return (
            <li key={item.id} className="text-gray-700">
              {item.outlet && (
                <>
                  <span className="font-medium">{item.outlet}</span>
                  {SEP}
                </>
              )}
              <a
                href={item.url}
                hrefLang={item.language || undefined}
                target="_blank"
                rel="noopener"
                className="text-cdcf-navy underline underline-offset-2 hover:text-cdcf-gold"
              >
                {item.headline}
              </a>
              {item.language && (
                <>
                  {SEP}
                  <span>{languageName(names, item.language)}</span>
                </>
              )}
              {date && (
                <>
                  {SEP}
                  <time dateTime={item.date}>{date}</time>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
