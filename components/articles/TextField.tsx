import { useEffect } from 'react'
import { EditorContent } from '@tiptap/react'
import { PhotoIcon } from '@heroicons/react/24/outline'
import { EditorToolbar, ToolbarButton } from '@/components/EditorToolbar'
import { useEditorTexts } from '@/components/articles/EditorKind'
import { ImageUpload } from '@/components/articles/ImageUpload'
import type { ArticleForm } from '@/components/articles/useArticleForm'
import type { EditorSession } from '@/components/articles/useEditorSession'

/** The article's text, with its toolbar and the form to insert an image. */
export function TextField({
  session: { article, open, setOpen },
  form: { editor },
  labelId,
  problem,
}: {
  session: EditorSession
  form: ArticleForm
  labelId: string
  problem?: string
}) {
  const t = useEditorTexts()
  const problemId = problem && `${labelId}-problem`
  // The textbox is the editor's own element, not one drawn here.
  useEffect(() => {
    if (!editor || !problemId) return
    const { dom } = editor.view
    dom.setAttribute('aria-invalid', 'true')
    dom.setAttribute('aria-describedby', problemId)
    return () => {
      dom.removeAttribute('aria-invalid')
      dom.removeAttribute('aria-describedby')
    }
  }, [editor, problemId])
  return (
    <div>
      <span id={labelId} className="mb-1 block text-sm font-medium">
        {t('text')}
      </span>
      <EditorToolbar editor={editor} ariaLabel={t('toolbar')} variant="article">
        {article.can.upload && (
          <ToolbarButton
            label={t('image')}
            isActive={open === 'image'}
            onClick={() => setOpen(open === 'image' ? null : 'image')}
          >
            <PhotoIcon className="h-4 w-4" />
          </ToolbarButton>
        )}
      </EditorToolbar>
      {open === 'image' && (
        <ImageUpload
          articleId={article.id}
          label={t('image')}
          onCancel={() => setOpen(null)}
          onUploaded={(image) => {
            editor
              ?.chain()
              .focus()
              .setImage({ src: image.url, alt: image.alt })
              .run()
            setOpen(null)
          }}
        />
      )}
      <EditorContent editor={editor} />
      {problem && (
        <p id={problemId} className="mt-1 text-sm text-red-700">
          {problem}
        </p>
      )}
    </div>
  )
}
