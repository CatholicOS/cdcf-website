import { useTranslations } from 'next-intl'
import { EditorContent, type Editor } from '@tiptap/react'
import { PhotoIcon } from '@heroicons/react/24/outline'
import { EditorToolbar, ToolbarButton } from '@/components/EditorToolbar'
import { ImageUpload } from '@/components/articles/ImageUpload'

/** The article's text, with its toolbar and the form to insert an image. */
export function TextField({
  articleId,
  editor,
  labelId,
  canUpload,
  open,
  onOpen,
}: {
  articleId: number
  editor: Editor | null
  labelId: string
  canUpload: boolean
  /** Whether the image form is open. */
  open: boolean
  onOpen: (open: boolean) => void
}) {
  const t = useTranslations('ArticleEditor')
  return (
    <div>
      <span id={labelId} className="mb-1 block text-sm font-medium">
        {t('text')}
      </span>
      <EditorToolbar editor={editor} ariaLabel={t('toolbar')} variant="article">
        {canUpload && (
          <ToolbarButton
            label={t('image')}
            isActive={open}
            onClick={() => onOpen(!open)}
          >
            <PhotoIcon className="h-4 w-4" />
          </ToolbarButton>
        )}
      </EditorToolbar>
      {open && (
        <ImageUpload
          articleId={articleId}
          label={t('image')}
          onCancel={() => onOpen(false)}
          onUploaded={(image) => {
            editor
              ?.chain()
              .focus()
              .setImage({ src: image.url, alt: image.alt })
              .run()
            onOpen(false)
          }}
        />
      )}
      <EditorContent editor={editor} />
    </div>
  )
}
