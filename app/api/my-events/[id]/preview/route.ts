import { fetchMyEvent } from '@/lib/my-events-api'
import { previewRoute } from '@/lib/writing-routes'

export const GET = previewRoute('event', fetchMyEvent)
