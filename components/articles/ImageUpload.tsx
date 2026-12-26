'use client'

import { useId, useState } from 'react'
import { useEditorKind, useEditorTexts } from '@/components/articles/EditorKind'
import {
  ARTICLE_IMAGE_MAX_BYTES,
  ARTICLE_IMAGE_TYPES,
  articleErrorKey,
  type ArticleErrorKey,
  type ArticleImage,
} from '@/lib/my-articles'
import { reviewFetch } from '@/lib/review-client'

/**
 * Choose an image, describe it and upload it to the article. A group, not a
 * <form>: it sits inside the editor, and must not submit anything else.
 */
export function ImageUpload({
  articleId,
  label,
  onUploaded,
  onCancel,
}: {
  articleId: number
  label: string
  onUploaded: (image: ArticleImage) => void
  onCancel: () => void
}) {
  const t = useEditorTexts()
  const { api } = useEditorKind()
  const id = useId()
  const [file, setFile] = useState<File | null>(null)
  const [alt, setAlt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ArticleErrorKey | null>(null)

  const choose = (chosen: File | null) => {
    const problem = !chosen
      ? null
      : !ARTICLE_IMAGE_TYPES.includes(chosen.type)
        ? 'imageType'
        : chosen.size > ARTICLE_IMAGE_MAX_BYTES
          ? 'tooLarge'
          : null
    setError(problem)
    setFile(problem ? null : chosen)
  }

  const upload = async () => {
    if (!file) return
    setBusy(true)
    setError(null)
    const form = new FormData()
    form.append('file', file, file.name)
    form.append('alt', alt.trim())
    const result = await reviewFetch<ArticleImage>(
      `${api}/${articleId}/images`,
      { method: 'POST', body: form }
    )
    setBusy(false)
    if (result.ok) onUploaded(result.data)
    else setError(articleErrorKey(result.status, result.code))
  }

  return (
    <fieldset
      aria-label={label}
      className="min-w-0 space-y-3 rounded-md border border-gray-300 bg-gray-50 p-4 text-sm"
    >
      <div>
        <label htmlFor={`${id}-file`} className="block font-medium">
          {t('imageFile')}
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept={ARTICLE_IMAGE_TYPES.join(',')}
          disabled={busy}
          onChange={(e) => choose(e.target.files?.[0] ?? null)}
          className="mt-1 block w-full"
        />
      </div>
      <div>
        <label htmlFor={`${id}-alt`} className="block font-medium">
          {t('imageAlt')}
        </label>
        <input
          id={`${id}-alt`}
          type="text"
          value={alt}
          disabled={busy}
          onChange={(e) => setAlt(e.target.value)}
          aria-describedby={`${id}-hint`}
          className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2"
        />
        <p id={`${id}-hint`} className="mt-1 text-xs text-gray-500">
          {t('imageAltHint')}
        </p>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {t(`errors.${error}`)}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => void upload()}
          disabled={!file || busy}
          className="cdcf-btn-primary text-sm disabled:opacity-50"
        >
          {busy ? t('uploading') : t('upload')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-3 py-2 text-gray-700 hover:underline"
        >
          {t('cancel')}
        </button>
      </div>
    </fieldset>
  )
}
