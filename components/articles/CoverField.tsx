import { useEditorTexts } from '@/components/articles/EditorKind'
import { ImageUpload } from '@/components/articles/ImageUpload'
import type { ArticleForm } from '@/components/articles/useArticleForm'
import type { EditorSession } from '@/components/articles/useEditorSession'

/** The cover image, with the form to add or replace it. */
export function CoverField({
  session: { article, open, setOpen },
  form: { cover, editCover },
  hint,
}: {
  session: EditorSession
  form: ArticleForm
  hint?: string
}) {
  const t = useEditorTexts()
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium">{t('cover')}</span>
      {cover && (
        // eslint-disable-next-line @next/next/no-img-element -- as uploaded, on the CMS
        <img
          src={cover.url}
          alt={cover.alt}
          className="max-h-64 rounded-md border border-gray-200"
        />
      )}
      {open === 'cover' ? (
        <ImageUpload
          articleId={article.id}
          label={t('cover')}
          onCancel={() => setOpen(null)}
          onUploaded={(image) => {
            editCover(image)
            setOpen(null)
          }}
        />
      ) : (
        <div className="flex gap-4 text-sm">
          {article.can.upload && (
            <button
              type="button"
              onClick={() => setOpen('cover')}
              className="text-cdcf-navy hover:underline"
            >
              {cover ? t('coverReplace') : t('coverAdd')}
            </button>
          )}
          {cover && (
            <button
              type="button"
              onClick={() => editCover(null)}
              className="text-red-700 hover:underline"
            >
              {t('coverRemove')}
            </button>
          )}
        </div>
      )}
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  )
}
