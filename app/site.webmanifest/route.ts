import { buildWebManifest } from '@/lib/web-manifest'

/**
 * The web app manifest, at the path existing installs already use. Built
 * from NEXT_PUBLIC_SITE_URL, which each deploy sets, so staging and
 * production name their apps differently.
 */
export function GET() {
  return Response.json(buildWebManifest(process.env.NEXT_PUBLIC_SITE_URL), {
    headers: { 'Content-Type': 'application/manifest+json' },
  })
}
