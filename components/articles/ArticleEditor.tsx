'use client'

import { useId, useRef, useState } from 'react'
import { CoverField } from '@/components/articles/CoverField'
import { EditorFrame } from '@/components/articles/EditorFrame'
import { SummaryField, TitleField } from '@/components/articles/fields'
import { TextField } from '@/components/articles/TextField'
import { useArticleForm } from '@/components/articles/useArticleForm'
import { useEditorSession } from '@/components/articles/useEditorSession'
import type { MyArticleFull } from '@/lib/my-articles'

/**
 * Write one article: title, cover, summary and text; save, preview, publish.
 * Unsaved changes are kept in the browser until they are saved.
 */
export function ArticleEditor({ initial }: { initial: MyArticleFull }) {
  const id = useId()
  const [retranslate, setRetranslate] = useState(false)
  const onEdit = useRef<() => void>(() => {})
  const form = useArticleForm(initial, `${id}-text`, onEdit)
  const session = useEditorSession(initial, form, onEdit, () =>
    setRetranslate(false)
  )
  return (
    <EditorFrame
      session={session}
      retranslate={retranslate}
      onRetranslate={setRetranslate}
    >
      <TitleField id={`${id}-title`} form={form} />
      <CoverField session={session} form={form} />
      <SummaryField id={`${id}-excerpt`} form={form} />
      <TextField session={session} form={form} labelId={`${id}-text`} />
    </EditorFrame>
  )
}
