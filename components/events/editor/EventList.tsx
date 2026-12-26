import { useLocale, useTranslations } from 'next-intl'
import { ForEvents } from '@/components/articles/EditorKind'
import { ItemList } from '@/components/articles/ItemList'
import { NewArticle } from '@/components/articles/NewArticle'
import { formatShortDate } from '@/lib/events/time'
import type { MyEventList } from '@/lib/my-events'
import { Link } from '@/src/i18n/navigation'

const KIND = { list: '/my-events', pages: 'MyEvents' } as const

/** The caller's events or everyone's, and a way to start one. */
export function EventList({
  list,
  page,
  scope,
}: {
  list: MyEventList
  page: number
  scope: 'mine' | 'all'
}) {
  const t = useTranslations('MyEvents')
  const locale = useLocale()
  const all = scope === 'all'
  return (
    <>
      <ForEvents>
        <NewArticle />
      </ForEvents>
      {list.can.all && (
        <nav aria-label={t('scope')} className="flex gap-4 text-sm">
          {(['mine', 'all'] as const).map((one) => (
            <Link
              key={one}
              href={one === 'all' ? '/my-events?scope=all' : '/my-events'}
              aria-current={one === scope ? 'page' : undefined}
              className="text-cdcf-navy hover:underline aria-[current=page]:font-semibold aria-[current=page]:underline"
            >
              {t(one === 'all' ? 'everyones' : 'mine')}
            </Link>
          ))}
        </nav>
      )}
      <ItemList
        kind={KIND}
        items={list.events}
        page={page}
        hasMore={list.has_more}
        query={all ? { scope } : {}}
        empty={t(all ? 'emptyAll' : 'empty')}
        note={(event) =>
          [
            event.start && formatShortDate(event.start.slice(0, 10), locale),
            all && event.author_name,
          ]
            .filter(Boolean)
            .join(' · ')
        }
      />
    </>
  )
}
