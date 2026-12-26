import { useState } from 'react'
import { useEditorKind } from '@/components/articles/EditorKind'
import type { ArticleForm } from '@/components/articles/useArticleForm'
import type { UnsavedChanges } from '@/components/articles/useUnsavedChanges'
import {
  articleErrorKey,
  type ArticleErrorKey,
  type ArticleSave,
  type ArticleSaved,
  type MyArticleFull,
} from '@/lib/my-articles'
import { jsonInit, reviewFetch } from '@/lib/review-client'

export type ArticleChange = Pick<
  ArticleSave,
  'action' | 'publish_at' | 'translate'
>
export type SaveState =
  | { kind: 'idle' | 'saving' }
  | { kind: 'saved'; queued: string[]; translationFailed: boolean }
  | { kind: 'error'; key: ArticleErrorKey }

/** Save the form, and optionally publish, schedule or withdraw the article. */
export function useArticleSave<T extends MyArticleFull>(
  article: T,
  form: ArticleForm,
  unsaved: UnsavedChanges,
  onSaved: (article: T) => void
) {
  const { api } = useEditorKind()
  const [status, setStatus] = useState<SaveState>({ kind: 'idle' })
  // Stays true once deleted, until the editor is left.
  const [removing, setRemoving] = useState(false)
  const saving = status.kind === 'saving'

  /** Answers whether it was saved. */
  const save = async (change: ArticleChange): Promise<boolean> => {
    if (!form.editor || saving) return false
    const text = form.read()
    const saved = unsaved.startSave()
    setStatus({ kind: 'saving' })
    const body: ArticleSave = {
      version: article.version,
      title: text.title.trim(),
      content: text.content,
      excerpt: text.excerpt.trim(),
      cover_id: text.cover?.id ?? 0,
      // Otherwise the editor would not have opened it (ArticleGate).
      lossless: true,
      ...form.extra?.(),
      ...change,
    }
    const result = await reviewFetch<ArticleSaved & T>(
      `${api}/${article.id}`,
      jsonInit('PATCH', body)
    )
    if (!result.ok) {
      setStatus({
        kind: 'error',
        key: articleErrorKey(result.status, result.code),
      })
      return false
    }
    onSaved(result.data)
    saved(result.data)
    setStatus({
      kind: 'saved',
      queued: result.data.queued,
      translationFailed: result.data.translation_failed,
    })
    return true
  }

  /** Delete the draft; answers whether it is gone. */
  const remove = async (): Promise<boolean> => {
    if (saving) return false
    setStatus({ kind: 'saving' })
    setRemoving(true)
    const query = new URLSearchParams({ version: article.version })
    const result = await reviewFetch(`${api}/${article.id}?${query}`, {
      method: 'DELETE',
    })
    if (result.ok) {
      unsaved.forget()
    } else {
      setRemoving(false)
      setStatus({
        kind: 'error',
        key: articleErrorKey(result.status, result.code),
      })
    }
    return result.ok
  }

  return {
    status,
    saving,
    removing,
    save,
    remove,
    /** The author writes on: the last outcome no longer applies. */
    clear: () =>
      setStatus((prev) => (prev.kind === 'saving' ? prev : { kind: 'idle' })),
  }
}
