import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { LocalTime } from '@/components/activity/LocalTime'
import type { EditorKind } from '@/components/articles/EditorKind'
import type { MyArticle } from '@/lib/my-articles'
import { Link } from '@/src/i18n/navigation'

/** One page of what somebody wrote, with links to edit it, and to the others. */
export function ItemList<Item extends MyArticle>({
  kind,
  items,
  page,
  hasMore,
  query = {},
  empty,
  note,
}: {
  kind: Pick<EditorKind, 'list' | 'pages'>
  items: Item[]
  page: number
  hasMore: boolean
  /** Kept in the links to other pages. */
  query?: Record<string, string>
  /** Shown when there are none. */
  empty: string
  /** Something more about one, under its title. */
  note?: (item: Item) => ReactNode
}) {
  const t = useTranslations(kind.pages as 'MyArticles')
  const pageHref = (number: number) =>
    `${kind.list}?${new URLSearchParams({ ...query, page: String(number) })}`
  return (
    <>
      {items.length === 0 ? (
        <p className="text-gray-600">{empty}</p>
      ) : (
        <ul className="divide-y divide-gray-200 rounded-md border border-gray-200">
          {items.map((item) => (
            <Row
              key={item.id}
              item={item}
              kind={kind}
              note={note && note(item)}
            />
          ))}
        </ul>
      )}
      {(page > 1 || hasMore) && (
        <nav
          aria-label={t('pagination')}
          className="flex justify-between text-sm"
        >
          {page > 1 ? (
            <Link href={pageHref(page - 1)}>← {t('newer')}</Link>
          ) : (
            <span />
          )}
          {hasMore && <Link href={pageHref(page + 1)}>{t('older')} →</Link>}
        </nav>
      )}
    </>
  )
}

function Row({
  item,
  kind,
  note,
}: {
  item: MyArticle
  kind: Pick<EditorKind, 'list' | 'pages'>
  note: ReactNode
}) {
  const t = useTranslations(kind.pages as 'MyArticles')
  const locale = useLocale()
  const title = item.title || t('untitled')
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
      <div className="min-w-0">
        {item.editable ? (
          <Link
            href={`${kind.list}/${item.id}`}
            className="break-words font-medium text-cdcf-navy hover:underline"
          >
            {title}
          </Link>
        ) : (
          <>
            <span className="break-words font-medium">{title}</span>
            <span className="block text-xs text-gray-500">
              {t(item.substack ? 'onSubstack' : 'locked')}
            </span>
          </>
        )}
        {note && <span className="block text-xs text-gray-500">{note}</span>}
      </div>
      <p className="text-sm text-gray-600">
        {item.lang.toUpperCase()} · {t(`status.${item.status}`)}
        {' · '}
        <LocalTime
          seconds={Date.parse(item.publish_at || item.modified) / 1000}
          locale={locale}
        />
        {item.link && (
          <>
            {' · '}
            <a href={item.link} className="text-cdcf-navy hover:underline">
              {t('view')}
            </a>
          </>
        )}
      </p>
    </li>
  )
}
