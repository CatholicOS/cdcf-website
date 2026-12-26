import { parseArticleSave } from '@/lib/my-articles'
import { deleteMyArticle, saveMyArticle } from '@/lib/my-articles-api'
import { deleteRoute, saveRoute } from '@/lib/writing-routes'

export const PATCH = saveRoute(parseArticleSave, saveMyArticle)
export const DELETE = deleteRoute(deleteMyArticle)
