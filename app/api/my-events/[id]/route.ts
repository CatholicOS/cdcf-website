import { parseEventSave } from '@/lib/my-events'
import { deleteMyEvent, saveMyEvent } from '@/lib/my-events-api'
import { deleteRoute, saveRoute } from '@/lib/writing-routes'

export const PATCH = saveRoute(parseEventSave, saveMyEvent)
export const DELETE = deleteRoute(deleteMyEvent)
