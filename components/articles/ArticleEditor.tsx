'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArticleActions } from '@/components/articles/ArticleActions'
import {
  ArticleStatusLine,
  SaveOutcome,
} from '@/components/articles/ArticleStatusLine'
import { CoverField } from '@/components/articles/CoverField'
import { FoundChanges } from '@/components/articles/FoundChanges'
import { PublishPanel } from '@/components/articles/PublishPanel'
import { TextField } from '@/components/articles/TextField'
import { useArticleForm } from '@/components/articles/useArticleForm'
import { useArticleSave } from '@/components/articles/useArticleSave'
import { useUnsavedChanges } from '@/components/articles/useUnsavedChanges'
import type { MyArticleFull } from '@/lib/my-articles'

const INPUT =
  'mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 shadow-sm focus:border-cdcf-navy focus:outline-none focus:ring-1 focus:ring-cdcf-navy'

/** Translate a published article again with this save. */
function Retranslate({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const t = useTranslations('ArticleEditor')
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4"
      />
      <span>
        {t('retranslate')}
        <span className="block text-xs text-gray-500">
          {t('retranslateHint')}
        </span>
      </span>
    </label>
  )
}

/**
 * Write one article: title, cover, summary and text; save, preview, publish.
 * Unsaved changes are kept in the browser until they are saved.
 */
export function ArticleEditor({ initial }: { initial: MyArticleFull }) {
  const t = useTranslations('ArticleEditor')
  const id = useId()
  const [article, setArticle] = useState(initial)
  const [retranslate, setRetranslate] = useState(false)
  const [open, setOpen] = useState<'cover' | 'image' | 'publish' | null>(null)
  const publishButton = useRef<HTMLButtonElement>(null)
  const onEdit = useRef<() => void>(() => {})
  const form = useArticleForm(initial, `${id}-text`, onEdit)
  const unsaved = useUnsavedChanges(initial, article, form)
  const { status, saving, removing, save, remove, clear } = useArticleSave(
    article,
    form,
    unsaved,
    (saved) => {
      setArticle(saved)
      setRetranslate(false)
      setOpen(null)
    }
  )
  useEffect(() => {
    onEdit.current = () => {
      unsaved.mark()
      clear()
    }
  })

  const waiting = article.status === 'future' || article.status === 'pending'

  /** Save as it is: a scheduled article keeps its time and translation choice. */
  const keep = () =>
    save({
      action: 'save',
      publish_at: '',
      translate: article.status === 'publish' ? retranslate : article.translate,
    })

  const preview = async () => {
    // Opened before the save, or the browser blocks it as a pop-up.
    const tab = window.open('about:blank', '_blank')
    if (!unsaved.dirty || (await keep())) {
      const url = `/api/my-articles/${article.id}/preview`
      if (tab) tab.location.href = url
      else window.open(url, '_self')
    } else {
      tab?.close()
    }
  }

  return (
    // Nothing can be written that the deletion under way would take with it.
    <div className="space-y-6" inert={removing}>
      {unsaved.found && (
        <FoundChanges
          found={unsaved.found}
          busy={saving}
          onUse={() => {
            unsaved.use()
            clear()
          }}
          onDiscard={unsaved.discard}
        />
      )}
      <ArticleStatusLine article={article} />

      <div>
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          {t('title')}
        </label>
        <input
          id={`${id}-title`}
          type="text"
          value={form.title}
          onChange={(e) => form.editTitle(e.target.value)}
          className={`${INPUT} text-xl font-semibold`}
        />
      </div>

      <CoverField
        articleId={article.id}
        cover={form.cover}
        canUpload={article.can.upload}
        open={open === 'cover'}
        onOpen={(show) => setOpen(show ? 'cover' : null)}
        onChange={form.editCover}
      />

      <div>
        <label htmlFor={`${id}-excerpt`} className="text-sm font-medium">
          {t('excerpt')}
        </label>
        <textarea
          id={`${id}-excerpt`}
          rows={3}
          value={form.excerpt}
          onChange={(e) => form.editExcerpt(e.target.value)}
          aria-describedby={`${id}-excerpt-hint`}
          className={INPUT}
        />
        <p id={`${id}-excerpt-hint`} className="mt-1 text-xs text-gray-500">
          {t('excerptHint')}
        </p>
      </div>

      <TextField
        articleId={article.id}
        editor={form.editor}
        labelId={`${id}-text`}
        canUpload={article.can.upload}
        open={open === 'image'}
        onOpen={(show) => setOpen(show ? 'image' : null)}
      />

      {article.status === 'publish' && (
        <Retranslate checked={retranslate} onChange={setRetranslate} />
      )}

      {open === 'publish' && (
        <PublishPanel
          canPublish={article.can.publish}
          scheduledAt={article.publish_at}
          translate={waiting ? article.translate : true}
          busy={saving}
          onConfirm={(choice) => void save(choice)}
          onCancel={() => {
            setOpen(null)
            publishButton.current?.focus()
          }}
        />
      )}

      <SaveOutcome
        status={status}
        isDraft={article.status === 'draft'}
        kept={unsaved.dirty && unsaved.kept}
      />

      <ArticleActions
        article={article}
        changed={unsaved.dirty || retranslate}
        saving={saving}
        publishing={open === 'publish'}
        publishRef={publishButton}
        onKeep={() => void keep()}
        onPreview={() => void preview()}
        onWithdraw={() =>
          void save({ action: 'draft', publish_at: '', translate: false })
        }
        onPublish={() => setOpen(open === 'publish' ? null : 'publish')}
        onDelete={remove}
      />
    </div>
  )
}
