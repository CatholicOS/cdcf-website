import { useEffect, useRef, useState } from 'react'
import { useEditorTexts } from '@/components/articles/EditorKind'
import type { Found } from '@/components/articles/FoundChanges'
import type {
  ArticleForm,
  ArticleText,
} from '@/components/articles/useArticleForm'
import { useLeaveGuard } from '@/components/articles/useLeaveGuard'
import {
  clearArticleBackup,
  readArticleBackup,
  writeArticleBackup,
} from '@/lib/article-backup'
import type { MyArticleFull } from '@/lib/my-articles'
import { sameDetails } from '@/lib/my-events'

/** Kept in the browser this long after the last change. */
const BACKUP_DELAY_MS = 1000

export type UnsavedChanges = ReturnType<typeof useUnsavedChanges>

/**
 * The changes to an article not saved yet: kept in the browser until they are,
 * and found again on opening it. `article` is the version last saved.
 */
export function useUnsavedChanges(
  initial: MyArticleFull,
  article: MyArticleFull,
  form: ArticleForm
) {
  const t = useEditorTexts()
  const { editor, fill } = form
  const [dirty, setDirty] = useState(false)
  const [kept, setKept] = useState(false)
  const [found, setFound] = useState<Found | null>(null)
  // Counts edits, so that a save does not mark clean what was typed during it.
  const edits = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // What to keep now; answers whether nothing would be lost by leaving.
  const keep = useRef<() => boolean>(() => true)
  // When the changes this editor keeps were kept; another tab may keep its own.
  const keptAt = useRef(0)
  // The article was deleted: nothing of it is kept any more.
  const gone = useRef(false)

  const keepIn = (ms: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => keep.current(), ms)
  }

  useEffect(() => {
    keep.current = () => {
      if (!dirty || gone.current) return true
      // Until the author decides, the changes found are not overwritten.
      if (!editor || found?.kind === 'conflict') return false
      const at = Date.now()
      const ok = writeArticleBackup(article, {
        version: article.version,
        ...form.read(),
        at,
      })
      if (ok) keptAt.current = at
      setKept(ok)
      return ok
    }
  })

  useLeaveGuard(keep, t('leaveUnsaved'))
  useEffect(() => () => clearTimeout(timer.current), [])

  // Once, when the editor is ready.
  useEffect(() => {
    if (!editor) return
    const backup = readArticleBackup(initial)
    if (!backup) return
    const same =
      backup.title === initial.title &&
      backup.content === initial.content &&
      backup.excerpt === initial.excerpt &&
      backup.cover?.id === initial.cover?.id &&
      sameDetails(backup.details, (initial as ArticleText).details)
    if (same) {
      clearArticleBackup(initial, backup.at)
    } else if (backup.version === initial.version) {
      fill(backup)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read from the browser's storage, once
      setDirty(true)
      setKept(true)
      keptAt.current = backup.at
      setFound({ kind: 'restored', backup })
    } else {
      setFound({ kind: 'conflict', backup })
    }
  }, [editor, fill, initial])

  /** The author changed something. */
  const mark = () => {
    edits.current += 1
    setDirty(true)
    setFound((prev) => (prev?.kind === 'restored' ? null : prev))
    keepIn(BACKUP_DELAY_MS)
  }

  return {
    dirty,
    kept,
    found,
    mark,
    /** Put the changes found into the form. */
    use: () => {
      if (!found) return
      fill(found.backup)
      keptAt.current = found.backup.at
      mark()
      setFound(null)
    },
    /** Drop the changes found. */
    discard: () => {
      if (found?.kind === 'restored') {
        clearTimeout(timer.current)
        fill(article)
        setDirty(false)
        // Kept again since, perhaps, when the author switched away.
        clearArticleBackup(article, keptAt.current)
      } else if (found) {
        clearArticleBackup(article, found.backup.at)
        // What was written since opening can be kept now.
        keepIn(0)
      }
      setFound(null)
    },
    /** The article is gone, and what was kept of it goes too. */
    forget: () => {
      gone.current = true
      clearTimeout(timer.current)
      clearArticleBackup(article)
      setDirty(false)
      setFound(null)
    },
    /** Call before a save, and what it returns once the save succeeded. */
    startSave: () => {
      const at = edits.current
      const before = form.read()
      return (stored: MyArticleFull) => {
        // Changes the author has not decided on stay, and stay on offer.
        if (found?.kind !== 'conflict') {
          clearArticleBackup(article, keptAt.current)
          setFound(null)
        }
        if (edits.current === at) {
          clearTimeout(timer.current)
          form.settle(stored)
          setDirty(false)
        } else {
          // Typed during the save: kept as changes to the new version.
          form.adopt?.(before, stored)
          keepIn(0)
        }
      }
    },
  }
}
