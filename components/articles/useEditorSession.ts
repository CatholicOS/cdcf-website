import { useEffect, useRef, useState, type RefObject } from 'react'
import { useEditorKind } from '@/components/articles/EditorKind'
import type { ArticleForm } from '@/components/articles/useArticleForm'
import { useArticleSave } from '@/components/articles/useArticleSave'
import { useUnsavedChanges } from '@/components/articles/useUnsavedChanges'
import type { MyArticleFull } from '@/lib/my-articles'

export type EditorSession<T extends MyArticleFull = MyArticleFull> = ReturnType<
  typeof useEditorSession<T>
>

/**
 * An article or event being written: as it was last saved, the changes since,
 * and what can be done with them. `onEditRef` is the form's.
 */
export function useEditorSession<T extends MyArticleFull>(
  initial: T,
  form: ArticleForm,
  onEditRef: RefObject<() => void>,
  onSaved: () => void
) {
  const { api } = useEditorKind()
  const [article, setArticle] = useState(initial)
  const [open, setOpen] = useState<'cover' | 'image' | 'publish' | null>(null)
  const unsaved = useUnsavedChanges(initial, article, form)
  const saving = useArticleSave<T>(article, form, unsaved, (saved) => {
    setArticle(saved)
    setOpen(null)
    onSaved()
  })
  // Opens the publish panel, and gets the focus back when it closes.
  const publishButton = useRef<HTMLButtonElement>(null)
  const { save, clear } = saving
  useEffect(() => {
    onEditRef.current = () => {
      unsaved.mark()
      clear()
    }
  })

  /** Save as it is: what is scheduled keeps its time and translation choice. */
  const keep = (retranslate: boolean) =>
    save({
      action: 'save',
      publish_at: '',
      translate: article.status === 'publish' ? retranslate : article.translate,
    })

  const preview = async () => {
    // Opened before the save, or the browser blocks it as a pop-up.
    const tab = window.open('about:blank', '_blank')
    if (!unsaved.dirty || (await keep(false))) {
      const url = `${api}/${article.id}/preview`
      if (tab) tab.location.href = url
      else window.open(url, '_self')
    } else {
      tab?.close()
    }
  }

  return {
    ...saving,
    article,
    open,
    setOpen,
    unsaved,
    publishButton,
    keep,
    preview,
  }
}
