'use client'

import { useTranslations } from 'next-intl'
import { PREVIEW_ROUTE_BASE } from '@/lib/preview-routes'
import type { PreviewTarget } from '@/lib/wordpress/preview'
import { usePathname } from '@/src/i18n/navigation'

/**
 * Shown on the page a preview session is for: the route of its type, with its
 * id or its slug (as `activePreviewId`). Every other page shows what is
 * published, so it says nothing there. The exit link hits the API route
 * directly (not a localized page), so a plain anchor is correct here.
 */
export default function PreviewBanner({ target }: { target: PreviewTarget }) {
  const t = useTranslations('preview')
  const path = decodeURIComponent(usePathname())
  const previewed = [String(target.id), target.slug]
    .filter(Boolean)
    .map((segment) => `${PREVIEW_ROUTE_BASE[target.type]}/${segment}`)
  if (!previewed.includes(path)) return null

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
