import type { RefObject } from 'react'
import { useEditor, type Editor } from '@tiptap/react'
import clsx from 'clsx'
import { articleEditorExtensions } from '@/components/articles/articleEditorExtensions'

/** A formatted text to write; `onEdit` runs on every change of the author. */
export function useTextEditor(
  content: string,
  labelId: string,
  onEdit: RefObject<() => void>,
  height: 'tall' | 'short' = 'tall'
): Editor | null {
  return useEditor({
    extensions: articleEditorExtensions(),
    content,
    immediatelyRender: false,
    onUpdate: () => onEdit.current(),
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        class: clsx(
          'prose max-w-none rounded-b-md border border-t-0 border-gray-300 bg-white px-4 py-3 focus:outline-none focus:ring-2 focus:ring-cdcf-navy',
          height === 'tall' ? 'min-h-[24rem]' : 'min-h-[10rem]'
        ),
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
}

/** What is written in it, as HTML; '' when that is nothing. */
export function textOf(editor: Editor | null): string {
  return !editor || editor.isEmpty ? '' : editor.getHTML()
}
