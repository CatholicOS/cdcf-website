// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-router-link="">
      {children}
    </a>
  ),
}))

import { JobHistory } from './JobHistory'
import { renderDom } from '@/components/testing/renderDom'
import type {
  HistoryEntry,
  JobHistoryPage,
  JobHistoryQuery,
} from '@/lib/activity'

const lang = (l: string, over = {}) => ({
  lang: l,
  postId: 1,
  status: 'completed',
  finishedAt: 1_800_000_100,
  error: '',
  ...over,
})

const batch = (over: Partial<HistoryEntry> = {}): HistoryEntry =>
  ({
    kind: 'translation',
    originalId: 10,
    postType: 'post',
    title: 'Open source for the Church',
    link: 'https://example.org/open-source',
    exists: true,
    status: 'completed',
    queuedAt: 1_800_000_000,
    finishedAt: 1_800_000_125,
    languages: ['it', 'es', 'fr', 'pt', 'de'].map((l) => lang(l)),
    ...over,
  }) as HistoryEntry

const page = (over: Partial<JobHistoryPage> = {}): JobHistoryPage => ({
  entries: [batch()],
  page: 1,
  hasMore: false,
  types: ['post', 'page'],
  ...over,
})

const show = (history: JobHistoryPage, query: JobHistoryQuery = {}) =>
  renderDom(<JobHistory history={history} query={query} locale="en" />)
    .container

describe('JobHistory', () => {
  it('lists a batch as one row with each language', () => {
    const c = show(page())
    expect(c.querySelectorAll('li')).toHaveLength(1)
    const a = c.querySelector('a[href="https://example.org/open-source"]')
    expect(a?.textContent).toBe('Open source for the Church')
    // An absolute CMS address, never routed or given a locale prefix.
    expect(a?.getAttribute('href')).toBe('https://example.org/open-source')
    expect(a?.hasAttribute('data-router-link')).toBe(false)
    for (const l of ['it', 'es', 'fr', 'pt', 'de']) {
      expect(c.textContent).toContain(l)
    }
    expect(c.textContent).toContain('Article')
    expect(c.textContent).toContain('2m 5s')
  })

  it('names a deleted original without a link', () => {
    const c = show(page({ entries: [batch({ exists: false })] }))
    expect(c.querySelector('a[href="https://example.org/open-source"]')).toBe(
      null
    )
    expect(c.textContent).toContain('Deleted content')
  })

  it('shows a failed language with its error', () => {
    const c = show(
      page({
        entries: [
          batch({
            status: 'failed',
            languages: [
              lang('it'),
              lang('de', { status: 'failed', error: 'Quota exceeded' }),
            ],
          }),
        ],
      })
    )
    expect(c.textContent).toContain('Quota exceeded')
    expect(c.textContent).toContain('✗')
  })

  it('shows a review email by its label and never a payload', () => {
    const c = show(
      page({
        entries: [
          {
            kind: 'job',
            jobId: 'j1',
            jobType: 'cdcf_review_email',
            status: 'completed',
            attempts: 1,
            queuedAt: 1_800_000_000,
            finishedAt: 1_800_000_003,
            error: '',
          },
        ],
      })
    )
    expect(c.textContent).toContain('Review email')
    expect(c.textContent).not.toContain('payload')
  })

  it('keeps the filters in the older link', () => {
    const c = show(page({ hasMore: true }), { status: 'failed' })
    const hrefs = [...c.querySelectorAll('a')].map((a) =>
      a.getAttribute('href')
    )
    const older = hrefs.find((h) => h?.includes('page=2'))
    expect(older).toContain('status=failed')
  })

  it('shows the empty state past the last page', () => {
    const c = show(page({ entries: [], page: 3 }), { page: 3 })
    expect(c.textContent).toContain('No finished jobs match.')
    const hrefs = [...c.querySelectorAll('a')].map((a) =>
      a.getAttribute('href')
    )
    expect(hrefs.some((h) => h?.includes('page=2'))).toBe(true)
    expect(hrefs.some((h) => h?.includes('page=4'))).toBe(false)
  })
})
