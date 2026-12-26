import { fetchMyArticle } from '@/lib/my-articles-api'
import { previewRoute } from '@/lib/writing-routes'

export const GET = previewRoute('post', fetchMyArticle)
