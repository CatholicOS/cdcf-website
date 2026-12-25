import type { Ref } from 'react'
import { useTranslations } from 'next-intl'
import { DeleteDraft } from '@/components/articles/DeleteDraft'
import type { MyArticleFull } from '@/lib/my-articles'

/** The buttons under the editor, by the article's status and the author's rights. */
export function ArticleActions({
  article,
  changed,
  saving,
  publishing,
  publishRef,
  onKeep,
  onPreview,
  onWithdraw,
  onPublish,
  onDelete,
}: {
  article: MyArticleFull
  /** Whether there is anything to save. */
  changed: boolean
  saving: boolean
  /** Whether the publish panel is open. */
  publishing: boolean
  publishRef: Ref<HTMLButtonElement>
  onKeep: () => void
  onPreview: () => void
  onWithdraw: () => void
  onPublish: () => void
  onDelete: () => Promise<boolean>
}) {
  const t = useTranslations('ArticleEditor')
  const published = article.status === 'publish'
  const waiting = article.status === 'future' || article.status === 'pending'
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={onKeep}
        disabled={saving || !changed}
        className="cdcf-btn-secondary text-sm disabled:opacity-50"
      >
        {saving
          ? t('saving')
          : published
            ? t('update')
            : waiting
              ? t('save')
              : t('saveDraft')}
      </button>
      {!published && (
        <button
          type="button"
          onClick={onPreview}
          disabled={saving}
          className="cdcf-btn-secondary text-sm disabled:opacity-50"
        >
          {t('preview')}
        </button>
      )}
      {waiting && (
        <button
          type="button"
          onClick={onWithdraw}
          disabled={saving}
          className="cdcf-btn-secondary text-sm disabled:opacity-50"
        >
          {t('backToDraft')}
        </button>
      )}
      {!published && (article.can.publish || !waiting) && (
        <button
          ref={publishRef}
          type="button"
          aria-expanded={publishing}
          onClick={onPublish}
          disabled={saving}
          className="cdcf-btn-primary text-sm disabled:opacity-50"
        >
          {!article.can.publish
            ? t('submit')
            : article.status === 'future'
              ? t('changeTime')
              : t('publish')}
        </button>
      )}
      {article.deletable && (
        <DeleteDraft disabled={saving} onDelete={onDelete} />
      )}
    </div>
  )
}
