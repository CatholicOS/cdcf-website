import 'server-only'
import type { Session } from 'next-auth'
import { wpRequest } from '@/lib/review-api'
import type {
  ArticleImage,
  ArticleSave,
  ArticleSaved,
  MyArticleFull,
  MyArticleList,
} from '@/lib/my-articles'

const BASE = '/cdcf/v1/my-articles'

export function fetchMyArticles(
  session: Session | null,
  page = 1
): Promise<MyArticleList> {
  return wpRequest(session, `${BASE}?page=${page}`)
}

export function createMyArticle(
  session: Session | null,
  lang: string
): Promise<{ id: number }> {
  return wpRequest(session, BASE, { method: 'POST', json: { lang } })
}

export function fetchMyArticle(
  session: Session | null,
  id: number
): Promise<MyArticleFull> {
  return wpRequest(session, `${BASE}/${id}`)
}

export function saveMyArticle(
  session: Session | null,
  id: number,
  save: ArticleSave
): Promise<ArticleSaved> {
  return wpRequest(session, `${BASE}/${id}`, { method: 'PATCH', json: save })
}

export function deleteMyArticle(
  session: Session | null,
  id: number,
  version: string
): Promise<{ deleted: boolean }> {
  const query = new URLSearchParams({ version })
  return wpRequest(session, `${BASE}/${id}?${query}`, { method: 'DELETE' })
}

export function uploadArticleImage(
  session: Session | null,
  id: number,
  form: FormData
): Promise<ArticleImage> {
  return wpRequest(session, `${BASE}/${id}/images`, {
    method: 'POST',
    body: form,
  })
}
