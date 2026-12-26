import { fetchMyArticles } from '@/lib/my-articles-api'
import { checkRoute } from '@/lib/writing-routes'

export const GET = checkRoute(fetchMyArticles)
