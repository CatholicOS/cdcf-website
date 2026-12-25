import { useTranslations } from 'next-intl'
import { ImageUpload } from '@/components/articles/ImageUpload'
import type { ArticleImage } from '@/lib/my-articles'

/** The cover image, with the form to add or replace it. */
export function CoverField({
  articleId,
  cover,
  canUpload,
  open,
  onOpen,
  onChange,
}: {
  articleId: number
  cover: ArticleImage | null
  canUpload: boolean
  open: boolean
  onOpen: (open: boolean) => void
  onChange: (cover: ArticleImage | null) => void
}) {
  const t = useTranslations('ArticleEditor')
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
      {open ? (
        <ImageUpload
          articleId={articleId}
          label={t('cover')}
          onCancel={() => onOpen(false)}
          onUploaded={(image) => {
            onChange(image)
            onOpen(false)
          }}
        />
      ) : (
        <div className="flex gap-4 text-sm">
          {canUpload && (
            <button
              type="button"
              onClick={() => onOpen(true)}
              className="text-cdcf-navy hover:underline"
            >
              {cover ? t('coverReplace') : t('coverAdd')}
            </button>
          )}
          {cover && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="text-red-700 hover:underline"
            >
              {t('coverRemove')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
