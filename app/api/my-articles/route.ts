import { createMyArticle } from '@/lib/my-articles-api'
import { createRoute } from '@/lib/writing-routes'

export const POST = createRoute(createMyArticle)
