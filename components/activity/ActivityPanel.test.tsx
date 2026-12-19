// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

import { ActivityPanel } from './ActivityPanel'
import { buttonByText, click, renderDom } from '@/components/testing/renderDom'
import type { ActivityLanguage, ActivitySnapshot } from '@/lib/activity'

const NOW = 2_000_000

const language = (over: Partial<ActivityLanguage>): ActivityLanguage => ({
  lang: 'it',
  postId: 1,
  status: 'completed',
  step: 0,
  steps: 0,
  stepAt: NOW - 60,
  attempt: 1,
  error: '',
  ...over,
})

const fixture = (over: Partial<ActivitySnapshot> = {}): ActivitySnapshot => ({
  role: 'admin',
  userId: 1,
  generatedAt: 0,
  items: [
    {
      originalId: 10,
      postType: 'post',
      title: 'Open source for the Church',
      link: 'https://example.org/open-source',
      roundStartedAt: NOW - 600,
      languages: [
        language({ lang: 'it', postId: 11 }),
        language({ lang: 'es', postId: 12 }),
        language({ lang: 'fr', postId: 13 }),
        language({
          lang: 'pt',
          postId: 14,
          status: 'processing',
          step: 4,
          steps: 7,
        }),
        language({ lang: 'de', postId: 15, status: 'enqueued' }),
      ],
    },
    {
      originalId: 20,
      postType: 'post',
      title: 'Liturgy and code',
      link: 'https://example.org/liturgy',
      roundStartedAt: NOW - 600,
      languages: [
        language({
          lang: 'de',
          postId: 21,
          status: 'failed',
          error: 'OpenAI timed out on step 5/9',
          attempt: 3,
        }),
        language({ lang: 'fr', postId: 22, status: 'retrying', attempt: 1 }),
      ],
    },
  ],
  jobs: [
    {
      jobId: 'j1',
      jobType: 'cdcf_review_email',
      status: 'completed',
      createdAt: NOW - 100,
      updatedAt: NOW - 90,
    },
    {
      jobId: 'j2',
      jobType: 'update_disposable_domains',
      status: 'queued',
      createdAt: NOW - 10,
      updatedAt: NOW - 10,
    },
  ],
  ...over,
})

let unmount = () => {}
afterEach(() => unmount())

function mount(snapshot: ActivitySnapshot, retry = vi.fn(async () => {})) {
  const r = renderDom(
    <ActivityPanel snapshot={snapshot} now={NOW} retry={retry} />
  )
  unmount = r.unmount
  return r.container
}

const rowOf = (c: HTMLElement, title: string) =>
  [...c.querySelectorAll('li')].find((li) =>
    li.querySelector('a')?.textContent?.includes(title)
  ) as HTMLElement

describe('ActivityPanel', () => {
  it('renders every language state', () => {
    const c = mount(fixture())
    const first = rowOf(c, 'Open source for the Church')
    expect(first.querySelector('a')?.getAttribute('href')).toBe(
      'https://example.org/open-source'
    )
    expect(first.textContent).toContain('3 of 5 languages done')
    expect(first.textContent).toContain('Italian')
    expect(first.textContent).toContain('✓')
    const bar = first.querySelector('[role="progressbar"]')
    expect(bar?.getAttribute('aria-valuenow')).toBe('4')
    expect(bar?.getAttribute('aria-valuemax')).toBe('7')
    expect(first.textContent).toContain('4/7')
    expect(first.textContent).toContain('queued')

    const second = rowOf(c, 'Liturgy and code')
    expect(second.textContent).toContain('✗')
    expect(second.textContent).toContain('OpenAI timed out on step 5/9')
    expect(second.textContent).toContain('failed, retrying')
    expect(c.textContent).toContain('4 running')
  })

  it('lists jobs for administrators', () => {
    const c = mount(fixture())
    expect(c.textContent).toContain('Cdcf review email · finished')
    expect(c.textContent).toContain('Update disposable domains · queued')
  })

  it('links administrators to the job history', () => {
    const c = mount(fixture())
    const link = [...c.querySelectorAll('a')].find(
      (a) => a.textContent === 'See all jobs'
    )
    expect(link?.getAttribute('href')).toBe('/activity')
  })

  it('shows no history link to others', () => {
    const c = mount(fixture({ role: 'editor', jobs: [] }))
    expect(c.textContent).not.toContain('See all jobs')
  })

  it('offers Retry on failed languages to administrators only', () => {
    let c = mount(fixture())
    expect(
      [...c.querySelectorAll('button')].filter((b) => b.textContent === 'Retry')
    ).toHaveLength(1)
    unmount()
    c = mount(fixture({ role: 'owner', jobs: [] }))
    expect(buttonByText(c, 'Retry')).toBeUndefined()
  })

  it('disables Retry while its request is pending', async () => {
    let finish = () => {}
    const retry = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve))
    )
    const c = mount(fixture(), retry)
    const button = buttonByText(c, 'Retry') as HTMLButtonElement
    click(button)
    expect(retry).toHaveBeenCalledWith(21)
    expect(button.disabled).toBe(true)
    await act(async () => finish())
    expect(button.disabled).toBe(false)
  })

  it('says a retry could not be queued', async () => {
    const c = mount(
      fixture(),
      vi.fn(async () => {
        throw new Error('nope')
      })
    )
    click(buttonByText(c, 'Retry'))
    await act(async () => {})
    expect(c.textContent).toContain('Could not queue it again')
  })

  it('says when a step has not moved for more than ten minutes', () => {
    const s = fixture()
    s.items[0].languages[3].stepAt = NOW - 11 * 60
    const c = mount(s)
    expect(c.textContent).toContain('no progress for 11 minutes')
    unmount()
    const fresh = mount(fixture())
    expect(fresh.textContent).not.toContain('no progress')
  })

  it('does not count a language whose translation no longer exists as done', () => {
    const s = fixture()
    s.items[0].languages[0] = language({
      lang: 'it',
      postId: 0,
      status: 'unknown' as ActivityLanguage['status'],
    })
    const c = mount(s)
    const first = rowOf(c, 'Open source for the Church')
    expect(first.textContent).toContain('2 of 5 languages done')
    const chip = [...first.querySelectorAll('li')].find((li) =>
      li.textContent?.includes('Italian')
    )
    expect(chip?.textContent).not.toContain('✓')
  })

  it('still counts a translation made before statuses existed as done', () => {
    const s = fixture()
    s.items[0].languages[0] = language({
      lang: 'it',
      postId: 11,
      status: 'unknown' as ActivityLanguage['status'],
    })
    const c = mount(s)
    expect(rowOf(c, 'Open source for the Church').textContent).toContain(
      '3 of 5 languages done'
    )
  })

  it('clears the retry error once the language moves on', async () => {
    const s = fixture()
    const r = renderDom(
      <ActivityPanel
        snapshot={s}
        now={NOW}
        retry={vi.fn(async () => {
          throw new Error('nope')
        })}
      />
    )
    unmount = r.unmount
    click(buttonByText(r.container, 'Retry'))
    await act(async () => {})
    expect(r.container.textContent).toContain('Could not queue it again')
    // Queued again some other way (another administrator, the import).
    const next = fixture()
    next.items[1].languages[0] = {
      ...next.items[1].languages[0],
      status: 'processing',
      step: 1,
      steps: 9,
    }
    r.rerender(<ActivityPanel snapshot={next} now={NOW} retry={vi.fn()} />)
    expect(r.container.textContent).not.toContain('Could not queue it again')
  })

  it('ignores a Retry rejection that arrives after the language recovered', async () => {
    let fail = () => {}
    const retry = vi.fn(
      () =>
        new Promise<void>((_, reject) => (fail = () => reject(new Error('x'))))
    )
    const r = renderDom(
      <ActivityPanel snapshot={fixture()} now={NOW} retry={retry} />
    )
    unmount = r.unmount
    click(buttonByText(r.container, 'Retry'))
    const next = fixture()
    next.items[1].languages[0] = {
      ...next.items[1].languages[0],
      status: 'processing',
    }
    r.rerender(<ActivityPanel snapshot={next} now={NOW} retry={retry} />)
    await act(async () => fail())
    expect(r.container.textContent).not.toContain('Could not queue it again')
  })

  it('says when nothing is in progress', () => {
    const c = mount(fixture({ items: [], jobs: [] }))
    expect(c.textContent).toContain('Nothing in progress')
  })
})
