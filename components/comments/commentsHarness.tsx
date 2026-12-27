/** What the tests of the comments share: a server that answers, and a reader. */
import { act } from 'react'
import { afterEach, beforeEach, vi } from 'vitest'
import type { ArticleComment, Conversation } from '@/lib/comments'
import {
  buttonByText,
  click,
  renderDom,
  typeInto,
} from '@/components/testing/renderDom'
import Comments from './Comments'

export const comment = (over: Partial<ArticleComment> = {}): ArticleComment => {
  const id = over.id ?? 1
  return {
    id,
    thread: id,
    name: 'Rita',
    is_author: false,
    mine: false,
    waiting: false,
    deleted: false,
    lang: 'en',
    date: '2026-12-26T10:00:00Z',
    text: `Text ${id}`,
    answers: '',
    ...over,
  }
}
export const talk = (
  comments: ArticleComment[] = [],
  over: Partial<Conversation> = {}
): Conversation => ({
  comments,
  account: 'rita',
  open: true,
  can: { write: true, moderate: false },
  name_needed: false,
  waiting_max: 3,
  ...over,
})
export const moderator = { can: { write: true, moderate: true } }
export const signedOut = { account: '', can: { write: false, moderate: false } }

/** Answers in order; the last one repeats. */
export const answers: { status: number; body: unknown }[] = []
export const server = vi.fn<
  (url: string, init?: RequestInit) => Promise<Response>
>(async () => {
  const next = answers.length > 1 ? answers.shift() : answers[0]
  return Response.json(next?.body, { status: next?.status })
})
export const says = (body: unknown, status = 200) =>
  answers.push({ status, body })

export let unmount = () => {}
export const settle = () =>
  act(async () => void (await new Promise((r) => setTimeout(r))))

export async function show() {
  const view = renderDom(<Comments postId={5} />)
  unmount = view.unmount
  await settle()
  return view.container
}
/** Keep the next request waiting; the function returned answers it. */
export const held = () => {
  let answer: (response: Response) => void = () => {}
  server.mockImplementationOnce(() => new Promise((r) => (answer = r)))
  return async (body: unknown, status = 200) => {
    answer(Response.json(body, { status }))
    await settle()
  }
}
export const press = async (root: ParentNode, text: string) => {
  click(buttonByText(root, text))
  await settle()
}
export const status = (root: ParentNode) =>
  root.querySelector('[role="status"]')?.textContent
export const requests = () =>
  server.mock.calls.map(([url, init]) => [
    init?.method ?? 'GET',
    url,
    init?.body ? JSON.parse(String(init.body)) : undefined,
  ])

/** Go to another address on the page. */
export const follow = async (hash: string) => {
  act(() => {
    window.location.hash = hash
  })
  await settle()
}
export const pressEscape = () =>
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
  })
export const area = (root: ParentNode) => root.querySelector('textarea')
export const write = async (root: ParentNode, text: string) => {
  typeInto(area(root), text)
  await press(root, 'Post')
}

beforeEach(async () => {
  answers.length = 0
  server.mockClear()
  vi.stubGlobal('fetch', server)
  sessionStorage.clear()
  window.location.hash = ''
  // The browser tells of it a little later.
  await settle()
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
})
