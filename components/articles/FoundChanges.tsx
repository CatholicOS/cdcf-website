import { useLocale } from 'next-intl'
import { LocalTime } from '@/components/activity/LocalTime'
import { useEditorTexts } from '@/components/articles/EditorKind'
import type { ArticleBackup } from '@/lib/article-backup'

/**
 * Unsaved changes found on opening an article: `restored` into the form, or,
 * when the article was saved since, a `conflict` the author has to decide.
 */
export interface Found {
  kind: 'restored' | 'conflict'
  backup: ArticleBackup
}

export function FoundChanges({
  found,
  busy,
  onUse,
  onDiscard,
}: {
  found: Found
  /** During a save, whose answer would not match the form any more. */
  busy: boolean
  onUse: () => void
  onDiscard: () => void
}) {
  const t = useEditorTexts()
  const locale = useLocale()
  return (
    <div
      role="status"
      className="space-y-2 rounded-md border border-cdcf-gold bg-gray-50 p-4 text-sm"
    >
      <p>
        {t.rich(found.kind, {
          when: () => (
            <LocalTime seconds={found.backup.at / 1000} locale={locale} />
          ),
        })}
      </p>
      <div className="flex flex-wrap gap-4">
        {found.kind === 'conflict' && (
          <button
            type="button"
            onClick={onUse}
            disabled={busy}
            className="text-cdcf-navy hover:underline disabled:opacity-50"
          >
            {t('useUnsaved')}
          </button>
        )}
        <button
          type="button"
          onClick={onDiscard}
          disabled={busy}
          className="text-red-700 hover:underline disabled:opacity-50"
        >
          {t('discard')}
        </button>
      </div>
    </div>
  )
}
