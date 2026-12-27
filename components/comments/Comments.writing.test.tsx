// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

const signIn = vi.hoisted(() => vi.fn())
vi.mock('next-auth/react', () => ({ signIn }))

import { buttonByText, click, typeInto } from '@/components/testing/renderDom'
import {
  answers,
  area,
  comment,
  pressEscape,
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
  unmount,
  write,
} from './commentsHarness'

describe('writing', () => {
  it.each([
    [true, 'will be public once it has been approved'],
    [false, 'Your comment has been published.'],
  ])('adds the comment (waiting: %s)', async (waiting, message) => {
    says(talk())
    says(talk([comment({ id: 8, mine: true, waiting })], { added: 8 }), 201)
    const root = await show()
    await write(root, 'Hello')
    expect(requests()[1]).toEqual([
      'POST',
      '/api/article-comments/5',
      { text: 'Hello', reply_to: 0 },
    ])
    expect(status(root)).toContain(message)
    expect(document.activeElement?.id).toBe('comment-8')
    expect(root.querySelector('textarea')?.value).toBe('')
    expect(sessionStorage.length).toBe(0)
  })

  it('answers a comment, in a form that Escape closes', async () => {
    says(talk([comment({ id: 1 })]))
    const root = await show()
    await press(root, 'Reply')
    expect(root.querySelectorAll('textarea')).toHaveLength(1)
    expect(document.activeElement).toBe(
      root.querySelector('#comment-1 textarea')
    )
    pressEscape()
    expect(root.querySelector('#comment-1 textarea')).toBeNull()
    expect(document.activeElement).toBe(buttonByText(root, 'Reply'))

    says(
      talk([comment({ id: 1 }), comment({ id: 2, thread: 1 })], { added: 2 })
    )
    answers.shift()
    await press(root, 'Reply')
    await write(root, 'Yes')
    expect(requests()[1][2]).toEqual({ text: 'Yes', reply_to: 1 })
    expect(root.querySelector('#comment-1 textarea')).toBeNull()
  })

  it('sends one request however often it is pressed', async () => {
    says(talk())
    const root = await show()
    typeInto(root.querySelector('textarea'), 'Hello')
    act(() => {
      const form = root.querySelector('form')
      form?.requestSubmit()
      form?.requestSubmit()
    })
    await settle()
    expect(requests().filter(([method]) => method === 'POST')).toHaveLength(1)
  })

  it('keeps the text when the session has ended, also after a reload', async () => {
    says(talk())
    says({ error: 'unauthorized' }, 401)
    let root = await show()
    await write(root, 'Precious')
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'Your session has expired. What you wrote is kept.'
    )
    expect(root.querySelector('textarea')?.value).toBe('Precious')
    unmount()
    answers.length = 0
    says(talk())
    root = await show()
    expect(root.querySelector('textarea')?.value).toBe('Precious')
  })

  it('cannot be changed while it is sent', async () => {
    says(talk())
    const root = await show()
    const late = held()
    await write(root, 'Hello')
    expect(root.querySelector('textarea')?.readOnly).toBe(true)
    await late(talk([comment({ id: 8 })], { added: 8 }))
    expect(root.querySelector('textarea')?.readOnly).toBe(false)
  })

  it('does not hand a text to the next account', async () => {
    says(talk())
    let root = await show()
    typeInto(root.querySelector('textarea'), 'Mine')
    unmount()
    answers.length = 0
    says(talk([], { account: 'ann' }))
    root = await show()
    expect(root.querySelector('textarea')?.value).toBe('')
    unmount()
    answers.length = 0
    says(talk())
    root = await show()
    expect(root.querySelector('textarea')?.value).toBe('Mine')
  })

  it('shows a comment although an older conversation came in between', async () => {
    says(talk())
    const root = await show()
    const late = held()
    await write(root, 'Hello')
    answers.length = 0
    says(talk())
    await follow('#comment-7')
    answers.length = 0
    const both = talk([comment({ id: 8 })])
    says(both)
    await late({ ...both, added: 8 })
    expect(root.querySelector('#comment-8')).not.toBeNull()
    expect(document.activeElement?.id).toBe('comment-8')
  })

  it('shows a comment although an older conversation comes last', async () => {
    says(talk())
    const root = await show()
    const sent = held()
    await write(root, 'Hello')
    const loaded = held()
    await follow('#comment-7')
    const both = talk([comment({ id: 8 })])
    answers.length = 0
    says(both)
    await sent({ ...both, added: 8 })
    await loaded(talk())
    expect(root.querySelector('#comment-8')).not.toBeNull()
  })

  it('works when nothing can be stored', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    })
    says(talk())
    const root = await show()
    typeInto(root.querySelector('textarea'), 'Hello')
    expect(root.querySelector('textarea')?.value).toBe('Hello')
    vi.unstubAllGlobals()
  })

  it.each([
    [429, 'too_many_waiting', 'You already have 3 comments waiting'],
    [429, 'too_fast', 'Wait a few minutes'],
    [500, 'odd', 'That did not work'],
  ])('explains a refusal (%s %s)', async (code, error, message) => {
    says(talk())
    says({ error }, code)
    const root = await show()
    await write(root, 'Hello')
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(message)
    expect(root.querySelector('textarea')?.value).toBe('Hello')
  })

  it('checks the text before sending it', async () => {
    says(talk())
    const root = await show()
    await write(root, '  ')
    expect(root.textContent).toContain('Write something first.')
    typeInto(root.querySelector('textarea'), 'é'.repeat(4500))
    expect(root.textContent).toContain('4500 of 5000 characters')
    await write(root, 'é'.repeat(5001))
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'at most 5000 characters'
    )
    expect(server).toHaveBeenCalledTimes(1)
  })

  it('asks for a public name first', async () => {
    says(talk([], { name_needed: true }))
    const root = await show()
    expect(root.querySelector('textarea')).toBeNull()
    expect(root.textContent).toContain('Everyone can see it.')

    says({ error: 'invalid_name' }, 400)
    answers.shift()
    typeInto(root.querySelector('input'), 'a@b.org')
    await press(root, 'Save name')
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'not an email or web address'
    )

    says({ name: 'Nina' })
    says(talk())
    answers.shift()
    typeInto(root.querySelector('input'), 'Nina')
    await press(root, 'Save name')
    expect(requests().at(-2)).toEqual([
      'PUT',
      '/api/me/public-name',
      { name: 'Nina' },
    ])
    expect(document.activeElement).toBe(root.querySelector('textarea'))
  })
})

describe('an answer whose comment is gone', () => {
  const answering = async (root: ParentNode, text: string) => {
    click(
      root.querySelector('[aria-label="Reply to Rita"]') as HTMLButtonElement
    )
    await settle()
    typeInto(area(root) as HTMLTextAreaElement, text)
  }

  it('moves to the main form with its text', async () => {
    says(talk([comment({ id: 1 }), comment({ id: 2, name: 'Me', mine: true })]))
    says(talk([]))
    const root = await show()
    await answering(root, 'My answer')
    await press(root, 'Delete')
    await press(root, 'Delete')
    expect(root.querySelector('#comment-1')).toBeNull()
    expect(area(root)?.value).toBe('My answer')

    await press(root, 'Post')
    expect(requests().at(-1)).toEqual([
      'POST',
      '/api/article-comments/5',
      { text: 'My answer', reply_to: 0 },
    ])
  })

  it('is found again after a reload', async () => {
    says(talk([comment({ id: 1 })]))
    let root = await show()
    await answering(root, 'My answer')
    unmount()
    answers.length = 0
    says(talk([comment({ id: 1, deleted: true })]))
    root = await show()
    expect(area(root)?.value).toBe('My answer')
    expect(sessionStorage.length).toBe(1)
  })

  it('stays with its comment as long as that is there', async () => {
    says(talk([comment({ id: 1 })]))
    let root = await show()
    await answering(root, 'My answer')
    unmount()
    root = await show()
    expect(area(root)?.value).toBe('')
    await press(root, 'Reply')
    expect(area(root)?.value).toBe('My answer')
  })

  it('does so when the answer is refused for that reason', async () => {
    says(talk([comment({ id: 1 })]))
    says({ error: 'comment_not_found' }, 404)
    says(talk([]))
    const root = await show()
    await answering(root, 'My answer')
    await press(root, 'Post')
    expect(status(root)).toBe('The comment is no longer there.')
    expect(area(root)?.value).toBe('My answer')
  })
})

describe('while a comment is sent', () => {
  it('keeps its form open, and no other', async () => {
    says(talk([comment({ id: 1 }), comment({ id: 2, name: 'Ann' })]))
    const root = await show()
    await press(root, 'Reply')
    const sent = held()
    await write(root, 'First')
    act(() => area(root)?.focus())
    pressEscape()
    await press(root, 'Cancel')
    click(root.querySelector('[aria-label="Reply to Ann"]'))
    expect(root.querySelector('#comment-1 textarea')).not.toBeNull()
    await sent(talk([comment({ id: 1 })], { added: 1 }))
    expect(root.querySelector('#comment-1 textarea')).toBeNull()
    expect(sessionStorage.length).toBe(0)
  })

  it('does not offer its text again when the comment answered goes', async () => {
    says(talk([comment({ id: 1 })]))
    const root = await show()
    await press(root, 'Reply')
    const sent = held()
    await write(root, 'First')
    answers.length = 0
    says(talk())
    await follow('#comment-7')
    expect(root.querySelector('#comment-1')).toBeNull()
    await sent(talk([comment({ id: 8 })], { added: 8 }))
    expect(area(root)?.value).toBe('')
    expect(sessionStorage.length).toBe(0)
  })

  it('forgets that loading failed when it has been made good', async () => {
    says(talk())
    const root = await show()
    const sent = held()
    await write(root, 'Hello')
    const loaded = held()
    await follow('#comment-7')
    const both = talk([comment({ id: 8 })])
    answers.length = 0
    says(both)
    await sent({ ...both, added: 8 })
    await loaded({ error: 'x' }, 502)
    expect(root.querySelector('#comment-8')).not.toBeNull()
    expect(root.querySelector('[role="alert"]')).toBeNull()
  })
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

describe('when the browser has little room left', () => {
  /** Room for `chars` characters more; keys count too, as in browsers. */
  const leave = (chars: number) => {
    const real = sessionStorage
    const used = () => Object.entries(real).flat().join('').length
    const limit = used() + chars
    const setItem = (key: string, value: string) => {
      const old = real.getItem(key)
      const more = value.length - (old === null ? -key.length : old.length)
      if (used() + more > limit) throw new Error('full')
      real.setItem(key, value)
    }
    const limited = new Proxy(real, {
      get: (_, name) => {
        if (name === 'setItem') return setItem
        const found = Reflect.get(real, name)
        return typeof found === 'function' ? found.bind(real) : found
      },
    })
    vi.stubGlobal('sessionStorage', limited)
  }

  it.each([
    ['none', 0],
    ['even less', -1000],
  ])('loses no answer whose comment is gone (%s)', async (_what, room) => {
    says(talk([comment({ id: 1 })]))
    let root = await show()
    typeInto(area(root), 'New one')
    await press(root, 'Reply')
    typeInto(area(root), 'My answer')
    unmount()
    leave(room)
    answers.length = 0
    says(talk())
    root = await show()
    expect(area(root)?.value).toBe('New one\n\nMy answer')
    unmount()
    root = await show()
    expect(area(root)?.value).toBe('New one\n\nMy answer')
  })
  it('forgets such an answer once it has been posted', async () => {
    says(talk([comment({ id: 1 }), comment({ id: 2, name: 'Ann' })]))
    let root = await show()
    typeInto(area(root), 'New one')
    await press(root, 'Reply')
    typeInto(area(root), 'My answer')
    click(root.querySelector('[aria-label="Reply to Ann"]'))
    typeInto(area(root), 'one')
    unmount()
    leave(0)
    const now = [comment({ id: 2, name: 'Ann' })]
    answers.length = 0
    says(talk(now))
    root = await show()
    await press(root, 'Post')
    expect(requests().at(-1)?.[2].text).toBe('New one\n\nMy answer')
    unmount()
    root = await show()
    expect(area(root)?.value).toBe('')
    // The answer to a comment that is still there was not part of it.
    await press(root, 'Reply')
    expect(area(root)?.value).toBe('one')
  })
})
