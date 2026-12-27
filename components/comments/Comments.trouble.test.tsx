// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const signIn = vi.hoisted(() => vi.fn())
vi.mock('next-auth/react', () => ({ signIn }))

import { buttonByText, typeInto } from '@/components/testing/renderDom'
import {
  answers,
  area,
  comment,
  follow,
  held,
  moderator,
  press,
  requests,
  says,
  server,
  settle,
  show,
  status,
  talk,
  write,
} from './commentsHarness'

describe('when the server does not answer', () => {
  afterEach(() => vi.restoreAllMocks())

  /** Requests from now on, each ended by its own deadline. */
  const deadlines = () => {
    const all: AbortController[] = []
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const controller = new AbortController()
      all.push(controller)
      return controller.signal
    })
    return async () => {
      act(() => all.at(-1)?.abort())
      await settle()
    }
  }
  const silent = () =>
    server.mockImplementationOnce(
      (_, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('late'))
          )
        )
    )

  it('gives up on a comment, and does what was asked after it', async () => {
    says(talk([comment({ id: 1, mine: true })]))
    const root = await show()
    const giveUp = deadlines()
    silent()
    await write(root, 'Hello')
    await press(root, 'Delete')
    await press(root, 'Delete')
    expect(requests()).toHaveLength(2)
    answers.length = 0
    says(talk())
    await giveUp()
    expect(requests()[2]?.[0]).toBe('DELETE')
    expect(root.querySelector('#comment-1')).toBeNull()
    expect(area(root)?.value).toBe('Hello')
    expect(area(root)?.readOnly).toBe(false)
  })

  it('gives up on loading, and offers to try again', async () => {
    const giveUp = deadlines()
    silent()
    const root = await show()
    await giveUp()
    says(talk())
    await press(root, 'Try again')
    expect(area(root)).not.toBeNull()
  })

  it('shows what was decided although the name was refused after it', async () => {
    const more = { ...moderator, name_needed: true }
    says(talk([comment({ id: 1, waiting: true })], more))
    const root = await show()
    const decided = held()
    await press(root, 'Approve')
    answers.length = 0
    says({ error: 'invalid_name' }, 400)
    says(talk([comment({ id: 1 })], more))
    typeInto(root.querySelector('input'), 'R')
    await press(root, 'Save name')
    await decided(talk([comment({ id: 1 })], more))
    expect(buttonByText(root, 'Approve')).toBeUndefined()
    expect(root.querySelector('[role="alert"]')).not.toBeNull()
  })

  it('gives up on a name, which can then be sent again', async () => {
    says(talk([], { name_needed: true }))
    const root = await show()
    typeInto(root.querySelector('input'), 'Rita')
    const giveUp = deadlines()
    silent()
    await press(root, 'Save name')
    await giveUp()
    expect(root.querySelector('[role="alert"]')).not.toBeNull()
    await press(root, 'Save name')
    expect(requests().filter(([method]) => method === 'PUT')).toHaveLength(2)
  })

  it.each([
    ['cannot be read', () => new Response('{"comm')],
    ['holds no comments', () => Response.json({ account: 'rita' })],
    ['is an error', () => Response.json({ error: 'odd' }, { status: 502 })],
  ])(
    'shows whether the comment arrived when the answer %s',
    async (_, answer) => {
      says(talk())
      const root = await show()
      server.mockImplementationOnce(async () => answer())
      answers.length = 0
      says(talk([comment({ id: 8, mine: true })]))
      await write(root, 'Hello')
      expect(area(root)?.value).toBe('Hello')
      expect(root.querySelector('[role="alert"]')?.textContent).toContain(
        'We could not confirm that your comment arrived.'
      )
      expect(root.querySelector('#comment-8')).not.toBeNull()
    }
  )
})

describe('when another account has signed in meanwhile', () => {
  const changed = 'You are now signed in with another account'
  const asAccount = () =>
    server.mock.calls.map(([, init]) =>
      new Headers(init?.headers).get('X-CDCF-Account')
    )
  const refuses = () => {
    says({ error: 'account_changed' }, 409)
    says(talk([comment({ id: 1 })], { account: 'ann' }))
  }

  it('posts nothing, and keeps the text for its writer', async () => {
    says(talk([comment({ id: 1 })]))
    refuses()
    const root = await show()
    await press(root, 'Reply')
    await write(root, 'Mine')
    expect(asAccount()).toEqual([null, 'rita', null])
    expect(status(root)).toContain(changed)
    expect(area(root)?.value).toBe('')
    expect(Object.values(sessionStorage)).toEqual(['Mine'])
  })

  it.each([
    ['Approve', { waiting: true }, moderator],
    ['Save name', {}, { name_needed: true }],
  ])(
    'no longer shows what the other one saw (%s)',
    async (button, over, more) => {
      says(talk([comment({ id: 1, ...over })], more))
      says({ error: 'account_changed' }, 409)
      says({ error: 'odd' }, 502)
      const root = await show()
      const name = root.querySelector('input')
      if (name) typeInto(name, 'Rita')
      await press(root, button)
      expect(root.querySelector('#comment-1')).toBeNull()
      expect(area(root)).toBeNull()
      expect(status(root)).toContain(changed)
      expect(root.querySelector('[role="alert"]')).not.toBeNull()
    }
  )

  it('is not undone by what was being loaded before', async () => {
    says(talk([comment({ id: 1 })], { name_needed: true }))
    const root = await show()
    const early = held()
    await follow('#comment-7')
    const refused = held()
    typeInto(root.querySelector('input'), 'Rita')
    await press(root, 'Save name')
    const again = held()
    await refused({ error: 'account_changed' }, 409)
    answers.length = 0
    says(talk([comment({ id: 2 })], { account: 'ann' }))
    await early(talk([comment({ id: 1 })]))
    expect(root.querySelector('#comment-1')).toBeNull()
    await again({ error: 'odd' }, 502)
    expect(root.querySelector('#comment-1')).toBeNull()
  })

  it('is not undone by a decision made before', async () => {
    const more = { ...moderator, name_needed: true }
    says(talk([comment({ id: 1, waiting: true }), comment({ id: 2 })], more))
    const root = await show()
    const decided = held()
    await press(root, 'Approve')
    answers.length = 0
    says({ error: 'account_changed' }, 409)
    says({ error: 'odd' }, 502)
    typeInto(root.querySelector('input'), 'Rita')
    await press(root, 'Save name')
    await decided(talk([comment({ id: 1 }), comment({ id: 2 })], more))
    const methods = requests().map(([method]) => method)
    expect(methods.slice(0, 4)).toEqual(['GET', 'POST', 'PUT', 'GET'])
    expect(root.querySelector('#comment-2')).toBeNull()
    expect(status(root)).toContain(changed)
  })

  it('gives nobody the name', async () => {
    says(talk([], { name_needed: true }))
    says({ error: 'account_changed' }, 409)
    says(talk([], { account: 'ann', name_needed: true }))
    const root = await show()
    typeInto(root.querySelector('input'), 'Rita')
    await press(root, 'Save name')
    expect(asAccount()).toEqual([null, 'rita', null])
    expect(status(root)).toContain(changed)
    expect(root.querySelector('input')?.value).toBe('')
  })

  it('deletes and decides nothing', async () => {
    says(talk([comment({ id: 1, waiting: true })], moderator))
    refuses()
    const root = await show()
    await press(root, 'Approve')
    expect(asAccount()).toEqual([null, 'rita', null])
    expect(status(root)).toContain(changed)
    expect(buttonByText(root, 'Approve')).toBeUndefined()

    answers.length = 0
    says(talk([comment({ id: 1, mine: true })], { account: 'ann' }))
    await follow('#comment-3')
    server.mockClear()
    await press(root, 'Delete')
    await press(root, 'Delete')
    expect(asAccount()).toEqual(['ann'])
  })
})
