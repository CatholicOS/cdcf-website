/**
 * Post types with a by-id preview route on the website, mapped to the route
 * base their id or slug is appended to (empty for the page catch-all). Mirrors
 * the theme's CDCF_FRONTEND_PREVIEWABLE_TYPES allowlist, which only rewrites
 * preview/View links for these types.
 */
export const PREVIEW_ROUTE_BASE: Record<string, string> = {
  post: '/blog',
  page: '',
  project: '/projects',
  acad_collab: '/academic-collaborations',
  event: '/events',
  event_series: '/events/series',
}
