import { cookies, draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import {
  PREVIEW_COOKIE,
  PREVIEW_MAX_AGE,
  serializePreviewCookie,
} from '@/lib/wordpress/preview'

const PATHS = { post: 'blog', event: 'events' } as const

/**
 * Show an unpublished article or event as readers will see it. The caller has
 * made sure that whoever asks may read it.
 */
export async function startPreview({
  id,
  type,
  lang,
}: {
  id: number
  type: keyof typeof PATHS
  lang: string
}): Promise<never> {
  const draft = await draftMode()
  draft.enable()
  const jar = await cookies()
  jar.set(PREVIEW_COOKIE, serializePreviewCookie({ id, type, slug: '' }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: PREVIEW_MAX_AGE,
  })
  redirect(`${lang && lang !== 'en' ? `/${lang}` : ''}/${PATHS[type]}/${id}`)
}
