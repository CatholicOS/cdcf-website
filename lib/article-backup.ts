import type { ArticleImage } from '@/lib/my-articles'

/**
 * Unsaved changes to an article, kept in this browser until they are saved
 * (or discarded). Only the author can open the article they belong to.
 */
export interface ArticleBackup {
  /** The saved version the changes were made to. */
  version: string
  title: string
  content: string
  excerpt: string
  cover: ArticleImage | null
  /** When it was kept, in milliseconds. */
  at: number
}

const key = (id: number) => `cdcf-article-${id}`

function isImage(value: unknown): value is ArticleImage {
  const image = value as Partial<ArticleImage> | null | undefined
  return (
    typeof image?.id === 'number' &&
    typeof image.url === 'string' &&
    typeof image.alt === 'string'
  )
}

/** Null when there is none, or it cannot be read. */
export function readArticleBackup(id: number): ArticleBackup | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key(id)) ?? 'null')
    const texts = [raw?.version, raw?.title, raw?.content, raw?.excerpt]
    return texts.every((text) => typeof text === 'string') &&
      Number.isFinite(raw.at) &&
      (raw.cover === null || isImage(raw.cover))
      ? raw
      : null
  } catch {
    return null
  }
}

/** Whether it was kept: storage can be full or turned off. */
export function writeArticleBackup(id: number, backup: ArticleBackup): boolean {
  try {
    localStorage.setItem(key(id), JSON.stringify(backup))
    return true
  } catch {
    return false
  }
}

export function clearArticleBackup(id: number): void {
  try {
    localStorage.removeItem(key(id))
  } catch {
    // Storage is turned off, so nothing was kept either.
  }
}
