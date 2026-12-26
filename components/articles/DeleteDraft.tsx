import { useEditorKind, useEditorTexts } from '@/components/articles/EditorKind'
import { useRouter } from '@/src/i18n/navigation'

/** Delete a draft after asking, and go back to the list. */
export function DeleteDraft({
  disabled,
  onDelete,
}: {
  disabled: boolean
  /** Answers whether it was deleted. */
  onDelete: () => Promise<boolean>
}) {
  const t = useEditorTexts()
  const { list } = useEditorKind()
  const router = useRouter()
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={async () => {
        if (window.confirm(t('deleteConfirm')) && (await onDelete())) {
          // Not `push`: going back would lead to a page that is gone.
          router.replace(list)
        }
      }}
      className="ml-auto text-sm text-red-700 underline disabled:opacity-50"
    >
      {t('delete')}
    </button>
  )
}
