'use client'

import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'

/**
 * Shown on the page a preview session is for, which ends in the post's id or
 * its slug (`previewMatchesSlug`). Every other page shows what is published,
 * so it says nothing there. The exit link hits the API route directly (not a
 * localized page), so a plain anchor is correct here.
 */
export default function PreviewBanner({
  id,
  slug,
}: {
  id: number
  slug: string
}) {
  const t = useTranslations('preview')
  const shown = decodeURIComponent(usePathname().split('/').pop() ?? '')
  if (shown !== String(id) && (slug === '' || shown !== slug)) return null

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-cdcf-gold px-4 py-2 text-center text-sm font-medium text-cdcf-navy">
      <span>{t('banner')}</span>
      {/* Full navigation to a route handler (clears draft mode), not a page —
          next/link would try to RSC-prefetch it. A plain anchor is correct. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/api/preview/exit" className="underline hover:no-underline">
        {t('exit')}
      </a>
    </div>
  )
}
