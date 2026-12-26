import type { ArticleImage } from '@/lib/my-articles'
import { isEventDraft, type EventDraft } from '@/lib/my-events'

/**
 * Unsaved changes to an article or event, kept in this browser until they are saved
 * (or discarded). Kept per signed-in user, who for an article is its author: a
 * browser can be shared, and an editor may open an event of someone else.
 */
export interface ArticleBackup {
  /** The saved version the changes were made to. */
  version: string
  title: string
  content: string
  excerpt: string
  cover: ArticleImage | null
  /** For an event; the price as typed. */
  details?: EventDraft
  /** When it was kept, in milliseconds. */
  at: number
}

/** The article the changes belong to, and who writes it. */
export interface BackupOwner {
  id: number
  author: number
}

const key = ({ id, author }: BackupOwner) => `cdcf-article-${author}-${id}`

function isImage(value: unknown): value is ArticleImage {
  const image = value as Partial<ArticleImage> | null | undefined
  return (
    typeof image?.id === 'number' &&
    typeof image.url === 'string' &&
    typeof image.alt === 'string'
  )
}

/** Null when there is none, or it cannot be read. */
export function readArticleBackup(owner: BackupOwner): ArticleBackup | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key(owner)) ?? 'null')
    const texts = [raw?.version, raw?.title, raw?.content, raw?.excerpt]
    return texts.every((text) => typeof text === 'string') &&
      Number.isFinite(raw.at) &&
      (raw.cover === null || isImage(raw.cover)) &&
      (raw.details === undefined || isEventDraft(raw.details))
      ? raw
      : null
  } catch {
    return null
  }
}

/** Whether it was kept: storage can be full or turned off. */
export function writeArticleBackup(
  owner: BackupOwner,
  backup: ArticleBackup
): boolean {
  try {
    localStorage.setItem(key(owner), JSON.stringify(backup))
    return true
  } catch {
    return false
  }
}

/**
 * Remove the changes kept at `at`; others, kept by another tab, stay. Without
 * `at`, for an article that is gone, whatever is kept.
 */
export function clearArticleBackup(owner: BackupOwner, at?: number): void {
  if (at !== undefined && readArticleBackup(owner)?.at !== at) return
  try {
    localStorage.removeItem(key(owner))
  } catch {
    // Storage is turned off, so nothing was kept either.
  }
}
