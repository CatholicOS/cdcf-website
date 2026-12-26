import { usePageTexts } from '@/components/articles/EditorKind'
import type { MyArticleFull } from '@/lib/my-articles'

const LINK = 'text-cdcf-navy underline hover:no-underline'

/** In place of the editor: why it cannot be changed here, and where to go. */
export function ReadOnlyNotice({
  item,
  reason,
}: {
  item: MyArticleFull
  reason: string
}) {
  const t = usePageTexts()
  return (
    <div className="space-y-3 rounded-md border border-gray-300 bg-gray-50 p-4">
      <p className="font-medium">{item.title}</p>
      <p>{reason}</p>
      <p className="flex flex-wrap gap-4 text-sm">
        {item.edit_url && (
          <a href={item.edit_url} className={LINK}>
            {t('openInWordPress')}
          </a>
        )}
        {item.link && (
          <a href={item.link} className={LINK}>
            {t('view')}
          </a>
        )}
      </p>
    </div>
  )
}
