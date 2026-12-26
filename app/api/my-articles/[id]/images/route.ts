import { uploadArticleImage } from '@/lib/my-articles-api'
import { imageRoute } from '@/lib/writing-routes'

export const POST = imageRoute(uploadArticleImage)
