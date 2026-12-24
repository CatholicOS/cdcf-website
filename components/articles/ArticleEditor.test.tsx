// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import {
  buttonByText,
  click,
  renderDom,
  typeInto,
} from '@/components/testing/renderDom'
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

beforeEach(() => reviewFetch.mockReset())
afterEach(() => view.unmount())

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
})
