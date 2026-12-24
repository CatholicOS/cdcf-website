// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import {
  buttonByText,
  click,
  renderDom,
  typeInto,
} from '@/components/testing/renderDom'
import { readArticleBackup } from '@/lib/article-backup'
import { toLocalInput, type MyArticleFull } from '@/lib/my-articles'

const reviewFetch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/review-client', async (original) => ({
  ...(await original<typeof import('@/lib/review-client')>()),
  reviewFetch,
}))

import { ArticleEditor } from './ArticleEditor'

const draft: MyArticleFull = {
  id: 5,
  title: 'Old title',
  status: 'draft',
  lang: 'en',
  modified: '2026-12-24T10:00:00+00:00',
  publish_at: '',
  link: '',
  editable: true,
  content: '<p>Text</p>',
  excerpt: '',
  cover: null,
  version: 'v1',
  translate: false,
  can: { publish: true, upload: true },
}
const answer = (change: Partial<MyArticleFull> = {}) => ({
  ok: true,
  data: {
    ...draft,
    version: 'v2',
    ...change,
    queued: [],
    translation_failed: false,
  },
})
const sent = (call = 0) => JSON.parse(reviewFetch.mock.calls[call][1].body)
const settle = () => act(async () => {})

let view: ReturnType<typeof renderDom>
const mount = async (change: Partial<MyArticleFull> = {}) => {
  view = renderDom(<ArticleEditor initial={{ ...draft, ...change }} />)
  await settle()
  return view.container
}
const press = async (root: HTMLElement, text: string) => {
  click(buttonByText(root, text))
  await settle()
}

beforeEach(() => {
  reviewFetch.mockReset()
  localStorage.clear()
})
afterEach(() => {
  view.unmount()
  vi.useRealTimers()
})

describe('ArticleEditor', () => {
  it('saves what changed, on the version it was read at', async () => {
    const root = await mount()
    expect(buttonByText(root, 'Save draft')?.disabled).toBe(true)
    reviewFetch.mockResolvedValue(answer({ title: 'New' }))
    typeInto(root.querySelector('input[type=text]'), ' New ')
    await press(root, 'Save draft')
    expect(sent()).toEqual({
      version: 'v1',
      title: 'New',
      content: '<p>Text</p>',
      excerpt: '',
      cover_id: 0,
      action: 'save',
      publish_at: '',
      translate: false,
    })
    expect(root.textContent).toContain('Draft saved.')
    expect(buttonByText(root, 'Save draft')?.disabled).toBe(true)
  })

  it('keeps the text and says so when it was changed elsewhere', async () => {
    const root = await mount()
    reviewFetch.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'article_changed',
    })
    typeInto(root.querySelector('input[type=text]'), 'Mine')
    await press(root, 'Save draft')
    expect(root.textContent).toContain('changed elsewhere')
    expect(root.querySelector<HTMLInputElement>('input')?.value).toBe('Mine')
    expect(buttonByText(root, 'Save draft')?.disabled).toBe(false)
  })

  it('publishes only after the confirmation', async () => {
    const root = await mount()
    await press(root, 'Publish…')
    expect(reviewFetch).not.toHaveBeenCalled()
    reviewFetch.mockResolvedValue(
      answer({ status: 'publish', link: 'https://example.org/a' })
    )
    click(
      [...root.querySelectorAll('fieldset button')].find(
        (b) => b.textContent === 'Publish now'
      )
    )
    await settle()
    expect(sent()).toMatchObject({ action: 'publish', translate: true })
    expect(buttonByText(root, 'Publish…')).toBeUndefined()
    expect(buttonByText(root, 'Save changes')).toBeDefined()
  })

  it('schedules in the author’s time zone, never in the past', async () => {
    const root = await mount()
    await press(root, 'Publish…')
    click(root.querySelectorAll('input[type=radio]')[1])
    const when = root.querySelector('input[type=datetime-local]')
    typeInto(when, toLocalInput(new Date(Date.now() - 60_000)))
    await press(root, 'Schedule')
    expect(reviewFetch).not.toHaveBeenCalled()
    expect(root.querySelector('[role=alert]')).not.toBeNull()

    const at = new Date(Date.now() + 86_400_000)
    at.setSeconds(0, 0)
    reviewFetch.mockResolvedValue(
      answer({ status: 'future', publish_at: at.toISOString() })
    )
    typeInto(when, toLocalInput(at))
    await press(root, 'Schedule')
    expect(sent()).toMatchObject({
      action: 'schedule',
      publish_at: at.toISOString(),
    })
    expect(buttonByText(root, 'Back to draft')).toBeDefined()
  })

  it('keeps the translation choice of a scheduled article on a save', async () => {
    const root = await mount({
      status: 'future',
      publish_at: '2099-01-01T09:00:00Z',
      translate: true,
    })
    reviewFetch.mockResolvedValue(answer())
    typeInto(root.querySelector('input[type=text]'), 'x')
    await press(root, 'Save')
    expect(sent()).toMatchObject({ action: 'save', translate: true })
  })

  it('lets a contributor submit, not publish or upload', async () => {
    const root = await mount({ can: { publish: false, upload: false } })
    expect(buttonByText(root, 'Publish…')).toBeUndefined()
    expect(buttonByText(root, 'Add a cover image')).toBeUndefined()
    await press(root, 'Submit for review…')
    expect(root.querySelector('input[type=radio]')).toBeNull()
  })

  describe('unsaved changes', () => {
    const titleOf = (root: HTMLElement) =>
      root.querySelector<HTMLInputElement>('input[type=text]')
    const reopen = async (change: Partial<MyArticleFull> = {}) => {
      view.unmount()
      return mount(change)
    }

    it('are kept while writing', async () => {
      const root = await mount()
      vi.useFakeTimers()
      typeInto(titleOf(root), 'Mine')
      expect(readArticleBackup(5)).toBeNull()
      act(() => void vi.advanceTimersByTime(1000))
      expect(readArticleBackup(5)).toMatchObject({
        version: 'v1',
        title: 'Mine',
        content: '<p>Text</p>',
      })
      expect(root.textContent).toContain('kept in this browser')
    })

    it('come back after leaving at once, and can be discarded', async () => {
      typeInto(titleOf(await mount()), 'Mine')
      let root = await reopen()
      expect(titleOf(root)?.value).toBe('Mine')
      expect(root.textContent).toContain('were restored')
      expect(buttonByText(root, 'Save draft')?.disabled).toBe(false)

      await press(root, 'Discard the unsaved changes')
      expect(titleOf(root)?.value).toBe('Old title')
      root = await reopen()
      expect(titleOf(root)?.value).toBe('Old title')
    })

    it('are cleared by a save, and not by a failed one', async () => {
      const root = await mount()
      typeInto(titleOf(root), 'Mine')
      window.dispatchEvent(new Event('beforeunload'))
      reviewFetch.mockResolvedValueOnce({ ok: false, status: 500 })
      await press(root, 'Save draft')
      expect(readArticleBackup(5)?.title).toBe('Mine')
      reviewFetch.mockResolvedValueOnce(answer({ title: 'Mine' }))
      await press(root, 'Save draft')
      expect(readArticleBackup(5)).toBeNull()
    })

    it('typed during a save are kept for the version it made', async () => {
      const root = await mount()
      typeInto(titleOf(root), 'One')
      let finish: (value: unknown) => void = () => {}
      reviewFetch.mockReturnValue(new Promise((r) => (finish = r)))
      await press(root, 'Save draft')
      typeInto(titleOf(root), 'Two')
      await act(async () => finish(answer({ title: 'One' })))
      view.unmount()
      expect(readArticleBackup(5)).toMatchObject({
        version: 'v2',
        title: 'Two',
      })
    })

    it('are offered, not applied, when the article was saved since', async () => {
      typeInto(titleOf(await mount()), 'Mine')
      const root = await reopen({ version: 'v9', title: 'Theirs' })
      expect(titleOf(root)?.value).toBe('Theirs')
      expect(root.textContent).toContain('has been saved since')

      // Writing on does not overwrite them before the author decides.
      typeInto(titleOf(root), 'Theirs, too')
      const leaving = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(leaving)
      expect(leaving.defaultPrevented).toBe(true)
      expect(readArticleBackup(5)?.title).toBe('Mine')

      // Nor does saving the other text drop them.
      reviewFetch.mockResolvedValue(answer({ version: 'v10' }))
      await press(root, 'Save draft')
      expect(readArticleBackup(5)?.title).toBe('Mine')

      await press(root, 'Use the unsaved changes')
      expect(titleOf(root)?.value).toBe('Mine')
      reviewFetch.mockResolvedValue(answer())
      await press(root, 'Save draft')
      expect(sent(1)).toMatchObject({ version: 'v10', title: 'Mine' })
      expect(readArticleBackup(5)).toBeNull()
    })

    it('bring the browser warning only when they cannot be kept', async () => {
      const root = await mount()
      const leave = () => {
        const event = new Event('beforeunload', { cancelable: true })
        act(() => void window.dispatchEvent(event))
        return event.defaultPrevented
      }
      expect(leave()).toBe(false)
      typeInto(titleOf(root), 'Mine')
      expect(leave()).toBe(false)
      vi.stubGlobal('localStorage', {
        setItem: () => {
          throw new Error('full')
        },
      })
      expect(leave()).toBe(true)
      vi.unstubAllGlobals()
    })
  })
})
