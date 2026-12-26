import { createMyEvent } from '@/lib/my-events-api'
import { createRoute } from '@/lib/writing-routes'

export const POST = createRoute(createMyEvent)
