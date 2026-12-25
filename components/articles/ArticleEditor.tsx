'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { EditorContent, useEditor } from '@tiptap/react'
import { PhotoIcon } from '@heroicons/react/24/outline'
import { EditorToolbar, ToolbarButton } from '@/components/EditorToolbar'
import { CoverField } from '@/components/articles/CoverField'
import { FoundChanges, type Found } from '@/components/articles/FoundChanges'
import { LocalTime } from '@/components/activity/LocalTime'
import { ImageUpload } from '@/components/articles/ImageUpload'
import { PublishPanel } from '@/components/articles/PublishPanel'
import { articleEditorExtensions } from '@/components/articles/articleEditorExtensions'
import { SignInAgain } from '@/components/review/SignInAgain'
import {
  articleErrorKey,
  type ArticleErrorKey,
  type ArticleSave,
  type ArticleSaved,
  type MyArticleFull,
} from '@/lib/my-articles'
import {
  clearArticleBackup,
  readArticleBackup,
  writeArticleBackup,
  type ArticleBackup,
} from '@/lib/article-backup'
import { jsonInit, reviewFetch } from '@/lib/review-client'

type Change = Pick<ArticleSave, 'action' | 'publish_at' | 'translate'>
type Status =
  | { kind: 'idle' | 'saving' }
  | { kind: 'saved'; queued: string[]; translationFailed: boolean }
  | { kind: 'error'; key: ArticleErrorKey }

/** Kept in the browser this long after the last change. */
const BACKUP_DELAY_MS = 1000

/** Whether a click follows a link to another page of the website, in this tab. */
function leavesPage(event: MouseEvent): boolean {
  if (event.button !== 0) return false
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return false
  }
  const link = (event.target as Element | null)?.closest('a')
  // A link in the text being written is not followed.
  if (!link?.href || link.closest('[contenteditable]')) return false
  if (link.target && link.target !== '_self') return false
  return (
    link.origin === window.location.origin &&
    link.pathname + link.search !==
      window.location.pathname + window.location.search
  )
}

const INPUT =
  'mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 shadow-sm focus:border-cdcf-navy focus:outline-none focus:ring-1 focus:ring-cdcf-navy'

/**
 * Write one article: title, cover, summary and text; save, preview, publish.
 * Unsaved changes are kept in the browser until they are saved.
 */
export function ArticleEditor({ initial }: { initial: MyArticleFull }) {
  const t = useTranslations('ArticleEditor')
  const ts = useTranslations('MyArticles')
  const locale = useLocale()
  const id = useId()
  const [article, setArticle] = useState(initial)
  const [title, setTitle] = useState(initial.title)
  const [excerpt, setExcerpt] = useState(initial.excerpt)
  const [cover, setCover] = useState(initial.cover)
  const [retranslate, setRetranslate] = useState(false)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [dirty, setDirty] = useState(false)
  const [open, setOpen] = useState<'cover' | 'image' | 'publish' | null>(null)
  // Counts edits, so that a save does not mark clean what was typed during it.
  const edits = useRef(0)
  // Unsaved changes found on opening: `restored` into the form, or, when the
  // article was saved since, a `conflict` the author has to decide.
  const [found, setFound] = useState<Found | null>(null)
  const [kept, setKept] = useState(false)
  const backupTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // What to keep now; answers whether nothing would be lost by leaving.
  const backUp = useRef<() => boolean>(() => true)
  // When the changes this editor keeps were kept; another tab may keep its own.
  const keptAt = useRef(0)
  // The author chose to leave, so the browser need not ask again.
  const leaving = useRef(false)
  const publishButton = useRef<HTMLButtonElement>(null)

  const published = article.status === 'publish'
  const waiting = article.status === 'future' || article.status === 'pending'
  const saving = status.kind === 'saving'

  const markDirty = useCallback(() => {
    edits.current += 1
    setDirty(true)
    setFound((prev) => (prev?.kind === 'restored' ? null : prev))
    clearTimeout(backupTimer.current)
    backupTimer.current = setTimeout(() => backUp.current(), BACKUP_DELAY_MS)
    setStatus((prev) => (prev.kind === 'saving' ? prev : { kind: 'idle' }))
  }, [])

  const editor = useEditor({
    extensions: articleEditorExtensions(),
    content: initial.content,
    immediatelyRender: false,
    onUpdate: markDirty,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': `${id}-text`,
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

  const text = () => (!editor || editor.isEmpty ? '' : editor.getHTML())

  useEffect(() => {
    backUp.current = () => {
      if (!dirty) return true
      // Until the author decides, the changes found are not overwritten.
      if (!editor || found?.kind === 'conflict') return false
      const at = Date.now()
      const ok = writeArticleBackup(article, {
        version: article.version,
        title,
        content: text(),
        excerpt,
        cover,
        at,
      })
      if (ok) keptAt.current = at
      setKept(ok)
      return ok
    }
  })

  // Leaving within the delay: closing, switching app or following a link.
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (!backUp.current() && !leaving.current) event.preventDefault()
      leaving.current = false
    }
    const hide = () => {
      if (document.visibilityState === 'hidden') backUp.current()
    }
    window.addEventListener('beforeunload', leave)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('beforeunload', leave)
      document.removeEventListener('visibilitychange', hide)
      clearTimeout(backupTimer.current)
      backUp.current()
    }
  }, [])

  // A link followed inside the website brings no `beforeunload`.
  useEffect(() => {
    const follow = (event: MouseEvent) => {
      if (!leavesPage(event) || backUp.current()) return
      if (window.confirm(t('leaveUnsaved'))) {
        leaving.current = true
      } else {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    // Before the link's own handler.
    document.addEventListener('click', follow, true)
    return () => document.removeEventListener('click', follow, true)
  }, [t])

  const fill = useCallback(
    (from: Pick<ArticleBackup, 'title' | 'content' | 'excerpt' | 'cover'>) => {
      setTitle(from.title)
      setExcerpt(from.excerpt)
      setCover(from.cover)
      editor?.commands.setContent(from.content, { emitUpdate: false })
    },
    [editor]
  )

  // Once, when the editor is ready.
  useEffect(() => {
    if (!editor) return
    const backup = readArticleBackup(initial)
    if (!backup) return
    const same =
      backup.title === initial.title &&
      backup.content === initial.content &&
      backup.excerpt === initial.excerpt &&
      backup.cover?.id === initial.cover?.id
    if (same) {
      clearArticleBackup(initial, backup.at)
    } else if (backup.version === initial.version) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read from the browser's storage, once
      fill(backup)
      setDirty(true)
      setKept(true)
      keptAt.current = backup.at
      setFound({ kind: 'restored', backup })
    } else {
      setFound({ kind: 'conflict', backup })
    }
  }, [editor, fill, initial])

  const applyBackup = (backup: ArticleBackup) => {
    fill(backup)
    keptAt.current = backup.at
    markDirty()
    setFound(null)
  }

  const discardBackup = ({ kind, backup }: Found) => {
    if (kind === 'restored') {
      clearTimeout(backupTimer.current)
      fill(article)
      setDirty(false)
      // Kept again since, perhaps, when the author switched away.
      clearArticleBackup(article, keptAt.current)
    } else {
      clearArticleBackup(article, backup.at)
      // What was written since opening can be kept now.
      backupTimer.current = setTimeout(() => backUp.current(), 0)
    }
    setFound(null)
  }

  const save = async (change: Change): Promise<boolean> => {
    if (!editor || saving) return false
    const at = edits.current
    setStatus({ kind: 'saving' })
    const body: ArticleSave = {
      version: article.version,
      title: title.trim(),
      content: text(),
      excerpt: excerpt.trim(),
      cover_id: cover?.id ?? 0,
      ...change,
    }
    const result = await reviewFetch<ArticleSaved>(
      `/api/my-articles/${article.id}`,
      jsonInit('PATCH', body)
    )
    if (!result.ok) {
      setStatus({
        kind: 'error',
        key: articleErrorKey(result.status, result.code),
      })
      return false
    }
    setArticle(result.data)
    // Changes the author has not decided on stay, and stay on offer. What was
    // typed during the save is kept again, as changes to the new version.
    if (found?.kind !== 'conflict') {
      clearArticleBackup(article, keptAt.current)
      setFound(null)
    }
    if (edits.current === at) {
      clearTimeout(backupTimer.current)
      setDirty(false)
    } else {
      backupTimer.current = setTimeout(() => backUp.current(), 0)
    }
    setRetranslate(false)
    setOpen(null)
    setStatus({
      kind: 'saved',
      queued: result.data.queued,
      translationFailed: result.data.translation_failed,
    })
    return true
  }

  /** Save as it is: a scheduled article keeps its time and translation choice. */
  const keep = () =>
    save({
      action: 'save',
      publish_at: '',
      translate: published ? retranslate : article.translate,
    })

  const preview = async () => {
    // Opened before the save, or the browser blocks it as a pop-up.
    const tab = window.open('about:blank', '_blank')
    if (!dirty || (await keep())) {
      const url = `/api/my-articles/${article.id}/preview`
      if (tab) tab.location.href = url
      else window.open(url, '_self')
    } else {
      tab?.close()
    }
  }

  return (
    <div className="space-y-6">
      {found && (
        <FoundChanges
          found={found}
          busy={saving}
          onUse={() => applyBackup(found.backup)}
          onDiscard={() => discardBackup(found)}
        />
      )}
      <p className="text-sm text-gray-600">
        <strong>{ts(`status.${article.status}`)}</strong>
        {article.status === 'future' && (
          <>
            {' · '}
            <LocalTime
              seconds={Date.parse(article.publish_at) / 1000}
              locale={locale}
            />
          </>
        )}
        {' · '}
        {article.lang.toUpperCase()}
        {article.link && (
          <>
            {' · '}
            <a href={article.link} className="text-cdcf-navy hover:underline">
              {t('view')}
            </a>
          </>
        )}
      </p>

      <div>
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          {t('title')}
        </label>
        <input
          id={`${id}-title`}
          type="text"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value)
            markDirty()
          }}
          className={`${INPUT} text-xl font-semibold`}
        />
      </div>

      <CoverField
        articleId={article.id}
        cover={cover}
        canUpload={article.can.upload}
        open={open === 'cover'}
        onOpen={(show) => setOpen(show ? 'cover' : null)}
        onChange={(image) => {
          setCover(image)
          markDirty()
        }}
      />

      <div>
        <label htmlFor={`${id}-excerpt`} className="text-sm font-medium">
          {t('excerpt')}
        </label>
        <textarea
          id={`${id}-excerpt`}
          rows={3}
          value={excerpt}
          onChange={(e) => {
            setExcerpt(e.target.value)
            markDirty()
          }}
          aria-describedby={`${id}-excerpt-hint`}
          className={INPUT}
        />
        <p id={`${id}-excerpt-hint`} className="mt-1 text-xs text-gray-500">
          {t('excerptHint')}
        </p>
      </div>

      <div>
        <span id={`${id}-text`} className="mb-1 block text-sm font-medium">
          {t('text')}
        </span>
        <EditorToolbar
          editor={editor}
          ariaLabel={t('toolbar')}
          variant="article"
        >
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
      </div>

      {published && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={retranslate}
            onChange={(e) => setRetranslate(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            {t('retranslate')}
            <span className="block text-xs text-gray-500">
              {t('retranslateHint')}
            </span>
          </span>
        </label>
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

      <div role="status" className="min-h-5 text-sm">
        {status.kind === 'idle' && dirty && kept && (
          <p className="text-gray-500">{t('kept')}</p>
        )}
        {status.kind === 'saved' && (
          <p className="text-green-700">
            {article.status === 'draft' ? t('draftSaved') : t('saved')}
            {status.queued.length > 0 &&
              ` ${t('queued', { langs: status.queued.join(', ').toUpperCase() })}`}
          </p>
        )}
        {status.kind === 'saved' && status.translationFailed && (
          <p className="text-red-700">{t('translationFailed')}</p>
        )}
        {status.kind === 'error' && (
          <p className="text-red-700">
            {t(`errors.${status.key}`)}{' '}
            {status.key === 'expired' && <SignInAgain />}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void keep()}
          disabled={saving || (!dirty && !retranslate)}
          className="cdcf-btn-secondary text-sm disabled:opacity-50"
        >
          {saving
            ? t('saving')
            : published
              ? t('update')
              : waiting
                ? t('save')
                : t('saveDraft')}
        </button>
        {!published && (
          <button
            type="button"
            onClick={() => void preview()}
            disabled={saving}
            className="cdcf-btn-secondary text-sm disabled:opacity-50"
          >
            {t('preview')}
          </button>
        )}
        {waiting && (
          <button
            type="button"
            onClick={() =>
              void save({ action: 'draft', publish_at: '', translate: false })
            }
            disabled={saving}
            className="cdcf-btn-secondary text-sm disabled:opacity-50"
          >
            {t('backToDraft')}
          </button>
        )}
        {!published && (article.can.publish || !waiting) && (
          <button
            ref={publishButton}
            type="button"
            aria-expanded={open === 'publish'}
            onClick={() => setOpen(open === 'publish' ? null : 'publish')}
            disabled={saving}
            className="cdcf-btn-primary text-sm disabled:opacity-50"
          >
            {!article.can.publish
              ? t('submit')
              : article.status === 'future'
                ? t('changeTime')
                : t('publish')}
          </button>
        )}
      </div>
    </div>
  )
}
