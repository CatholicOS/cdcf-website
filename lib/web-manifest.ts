import type { MetadataRoute } from 'next'

/** Whether a site URL is the staging frontend (`staging.` host). */
function isStaging(siteUrl: string | undefined): boolean {
  try {
    return new URL(siteUrl ?? '').hostname.startsWith('staging.')
  } catch {
    return false
  }
}

/**
 * The installable app's manifest. `id`, `start_url` and `scope` are pinned
 * to the site root so every install is the same app, opening on Home,
 * whatever page it was installed from. The staging app is named apart, so
 * it cannot be mistaken for the real one on a home screen.
 */
export function buildWebManifest(
  siteUrl: string | undefined
): MetadataRoute.Manifest {
  const staging = isStaging(siteUrl)
  return {
    id: '/',
    name: `Catholic Digital Commons Foundation${staging ? ' (Staging)' : ''}`,
    short_name: staging ? 'CDCF Staging' : 'CDCF',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#213463',
    background_color: '#ffffff',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
