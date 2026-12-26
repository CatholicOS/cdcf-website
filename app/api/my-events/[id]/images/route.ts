import { uploadEventImage } from '@/lib/my-events-api'
import { imageRoute } from '@/lib/writing-routes'

export const POST = imageRoute(uploadEventImage)
