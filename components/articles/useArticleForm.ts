import { useCallback, useState, type RefObject } from 'react'
import { useEditor } from '@tiptap/react'
import { articleEditorExtensions } from '@/components/articles/articleEditorExtensions'
import type { ArticleBackup } from '@/lib/article-backup'
import type { EventDetails } from '@/lib/my-events'

/** What an author writes. */
export type ArticleText = Pick<
  ArticleBackup,
  'title' | 'content' | 'excerpt' | 'cover' | 'details'
>
export type ArticleForm = ReturnType<typeof useArticleForm> & {
  /** Take what a save changed in fields left as they were `before` it. */
  adopt?: (before: ArticleText, stored: ArticleText) => void
  /** What a save sends besides the texts. */
  extra?: () => { details: EventDetails }
}

/** The fields of an article; `onEdit` runs on every change the author makes. */
export function useArticleForm(
  initial: ArticleText,
  labelId: string,
  onEdit: RefObject<() => void>
) {
  const [title, setTitle] = useState(initial.title)
  const [excerpt, setExcerpt] = useState(initial.excerpt)
  const [cover, setCover] = useState(initial.cover)

  const editor = useEditor({
    extensions: articleEditorExtensions(),
    content: initial.content,
    immediatelyRender: false,
    onUpdate: () => onEdit.current(),
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        class:
          'prose max-w-none min-h-[24rem] rounded-b-md border border-t-0 border-gray-300 bg-white px-4 py-3 focus:outline-none focus:ring-2 focus:ring-cdcf-navy',
      },
      // A click on a link places the cursor; the toolbar opens it.
      handleClick(_view, _pos, event) {
        if ((event.target as HTMLElement | null)?.closest('a')) {
          event.preventDefault()
        }
        return false
      },
    },
  })

  /** Replace every field, without counting it as an edit. */
  const fill = useCallback(
    (from: ArticleText) => {
      setTitle(from.title)
      setExcerpt(from.excerpt)
      setCover(from.cover)
      editor?.commands.setContent(from.content, { emitUpdate: false })
    },
    [editor]
  )

  const edited =
    <T>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      onEdit.current()
    }

  return {
    title,
    excerpt,
    cover,
    editor,
    editTitle: edited(setTitle),
    editExcerpt: edited(setExcerpt),
    editCover: edited(setCover),
    fill,
    /** Show the title and summary as WordPress stored them. */
    settle: (stored: ArticleText) => {
      setTitle(stored.title)
      setExcerpt(stored.excerpt)
    },
    read: (): ArticleText => ({
      title,
      content: !editor || editor.isEmpty ? '' : editor.getHTML(),
      excerpt,
      cover,
    }),
  }
}
