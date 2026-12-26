// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArticleComment, Conversation } from '@/lib/comments'

const signIn = vi.hoisted(() => vi.fn())
vi.mock('next-auth/react', () => ({ signIn }))

import Comments from './Comments'
import {
  buttonByText,
  click,
  renderDom,
  typeInto,
} from '@/components/testing/renderDom'

const comment = (over: Partial<ArticleComment> = {}): ArticleComment => {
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
const talk = (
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
const moderator = { can: { write: true, moderate: true } }
const signedOut = { account: '', can: { write: false, moderate: false } }

/** Answers in order; the last one repeats. */
let answers: { status: number; body: unknown }[] = []
const server = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
  async () => {
    const next = answers.length > 1 ? answers.shift() : answers[0]
    return Response.json(next?.body, { status: next?.status })
  }
)
const says = (body: unknown, status = 200) => answers.push({ status, body })

let unmount = () => {}
const settle = () =>
  act(async () => void (await new Promise((r) => setTimeout(r))))

async function show() {
  const view = renderDom(<Comments postId={5} />)
  unmount = view.unmount
  await settle()
  return view.container
}
/** Keep the next request waiting; the function returned answers it. */
const held = () => {
  let answer: (response: Response) => void = () => {}
  server.mockImplementationOnce(() => new Promise((r) => (answer = r)))
  return async (body: unknown) => {
    answer(Response.json(body))
    await settle()
  }
}
const press = async (root: ParentNode, text: string) => {
  click(buttonByText(root, text))
  await settle()
}
const status = (root: ParentNode) =>
  root.querySelector('[role="status"]')?.textContent
const requests = () =>
  server.mock.calls.map(([url, init]) => [
    init?.method ?? 'GET',
    url,
    init?.body ? JSON.parse(String(init.body)) : undefined,
  ])

beforeEach(() => {
  answers = []
  server.mockClear()
  signIn.mockClear()
  vi.stubGlobal('fetch', server)
  sessionStorage.clear()
  window.location.hash = ''
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
})

describe('reading', () => {
  it('shows threads with their answers in order', async () => {
    says(
      talk([
        comment({ id: 1 }),
        comment({ id: 3, thread: 1, name: 'Ann', is_author: true }),
        comment({ id: 4, thread: 1, answers: 'Ann' }),
        comment({ id: 2, name: '' }),
      ])
    )
    const root = await show()
    const ids = [...root.querySelectorAll('[id^="comment-"]')].map((e) => e.id)
    expect(ids).toEqual(['comment-1', 'comment-3', 'comment-4', 'comment-2'])
    expect(root.querySelector('#comment-3')?.textContent).toContain('Author')
    expect(root.querySelector('#comment-4')?.textContent).toContain(
      'Answering Ann'
    )
    expect(root.querySelector('#comment-2')?.textContent).toContain(
      'Former member'
    )
    expect(root.querySelector('h2')?.textContent).toBe('Comments (4)')
    expect(requests()).toEqual([['GET', '/api/article-comments/5', undefined]])
  })

  it('holds the place of a deleted comment', async () => {
    says(
      talk([
        comment({
          id: 1,
          deleted: true,
          name: '',
          text: '',
          date: '',
          lang: '',
        }),
        comment({ id: 3, thread: 1 }),
      ])
    )
    const root = await show()
    const gone = root.querySelector('#comment-1')
    expect(gone?.textContent).toBe('Comment deleted')
    expect(root.querySelector('h2')?.textContent).toBe('Comments (1)')
  })

  it('names the language only when it is another one', async () => {
    says(talk([comment({ id: 1, lang: 'it' }), comment({ id: 2 })]))
    const root = await show()
    expect(root.querySelector('#comment-1')?.textContent).toContain('Italiano')
    expect(root.querySelector('#comment-1 [lang="it"]')?.textContent).toBe(
      'Text 1'
    )
    expect(root.querySelector('#comment-2')?.textContent).not.toContain(
      'English'
    )
  })

  it('shows text as typed, with links that pass nothing on', async () => {
    says(talk([comment({ text: '<b>x</b> &amp;\nhttps://a.org.' })]))
    const root = await show()
    const link = root.querySelector('#comment-1 a')
    expect(root.querySelector('#comment-1 p')?.textContent).toBe(
      '<b>x</b> &amp;\nhttps://a.org.'
    )
    expect(link?.getAttribute('href')).toBe('https://a.org')
    expect(link?.getAttribute('rel')).toBe('ugc nofollow noopener')
  })

  it('offers signing in to visitors', async () => {
    says(talk([comment()], signedOut))
    const root = await show()
    expect(root.querySelector('textarea')).toBeNull()
    expect(buttonByText(root, 'Reply')).toBeUndefined()
    await press(root, 'Sign in to comment')
    expect(signIn).toHaveBeenCalledWith('zitadel')
  })

  it('keeps showing closed comments', async () => {
    says(
      talk([comment()], { open: false, can: { write: false, moderate: false } })
    )
    const root = await show()
    expect(root.querySelector('#comment-1')).not.toBeNull()
    expect(root.textContent).toContain('Comments on this article are closed.')
    expect(root.querySelector('textarea')).toBeNull()
    expect(buttonByText(root, 'Sign in to comment')).toBeUndefined()
  })

  it('tries again after a failure', async () => {
    says({ error: 'x' }, 502)
    says(talk([comment()]))
    const root = await show()
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'could not be loaded'
    )
    await press(root, 'Try again')
    expect(root.querySelector('#comment-1')).not.toBeNull()
  })
})

describe('writing', () => {
  const write = async (root: ParentNode, text: string) => {
    typeInto(root.querySelector('textarea'), text)
    await press(root, 'Post')
  }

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
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
    })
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
    answers = []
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
    answers = []
    says(talk([], { account: 'ann' }))
    root = await show()
    expect(root.querySelector('textarea')?.value).toBe('')
    unmount()
    answers = []
    says(talk())
    root = await show()
    expect(root.querySelector('textarea')?.value).toBe('Mine')
  })

  it('shows a comment although an older conversation came in between', async () => {
    says(talk())
    const root = await show()
    const late = held()
    await write(root, 'Hello')
    answers = []
    says(talk())
    act(() => {
      window.location.hash = '#comment-7'
    })
    await settle()
    answers = []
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
    act(() => {
      window.location.hash = '#comment-7'
    })
    await settle()
    const both = talk([comment({ id: 8 })])
    answers = []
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
  const area = (root: ParentNode) => root.querySelector('textarea')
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
    answers = []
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

describe('moderating', () => {
  const buttons = (root: ParentNode, id: number) =>
    [...root.querySelectorAll(`#comment-${id} button`)].map(
      (b) => b.textContent
    )

  it('offers what each person may do', async () => {
    const all = [
      comment({ id: 1, waiting: true }),
      comment({ id: 2 }),
      comment({ id: 3, mine: true }),
      comment({ id: 4, mine: true, waiting: true }),
    ]
    says(talk(all, moderator))
    let root = await show()
    expect(buttons(root, 1)).toEqual(['Approve', 'Reject', 'Spam'])
    expect(buttons(root, 2)).toEqual(['Reply', 'Spam', 'Delete'])
    expect(buttons(root, 3)).toEqual(['Reply', 'Delete'])
    unmount()

    answers = []
    says(talk(all.slice(1)))
    root = await show()
    expect(buttons(root, 2)).toEqual(['Reply'])
    expect(buttons(root, 3)).toEqual(['Reply', 'Delete'])
    expect(buttons(root, 4)).toEqual(['Delete'])
    expect(root.querySelector('#comment-4')?.textContent).toContain(
      'Waiting for approval'
    )
  })

  it('approves, and stays at the comment', async () => {
    says(talk([comment({ id: 1, waiting: true })], moderator))
    says(talk([comment({ id: 1 })], moderator))
    const root = await show()
    await press(root, 'Approve')
    expect(requests()[1]).toEqual([
      'POST',
      '/api/comments/1/moderation',
      { action: 'approve' },
    ])
    expect(status(root)).toBe('The comment is now public.')
    expect(document.activeElement?.id).toBe('comment-1')
  })

  it('goes to the heading when the comment is gone', async () => {
    says(talk([comment({ id: 1, waiting: true })], moderator))
    says(talk([], moderator))
    const root = await show()
    await press(root, 'Spam')
    expect(status(root)).toBe('The comment was marked as spam.')
    expect(document.activeElement).toBe(root.querySelector('h2'))
  })

  it('shows what somebody else decided', async () => {
    says(talk([comment({ id: 1, waiting: true })], moderator))
    says({ error: 'already_decided' }, 409)
    says(talk([comment({ id: 1 })], moderator))
    const root = await show()
    await press(root, 'Reject')
    expect(status(root)).toContain('Someone else has already decided')
    expect(buttonByText(root, 'Approve')).toBeUndefined()
  })

  it('asks before deleting', async () => {
    says(talk([comment({ id: 1, mine: true })]))
    says(talk())
    const root = await show()
    await press(root, 'Delete')
    expect(root.textContent).toContain('Delete this comment?')
    await press(root, 'Cancel')
    expect(server).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(buttonByText(root, 'Delete'))
    await press(root, 'Delete')
    await press(root, 'Delete')
    expect(requests()[1]).toEqual(['DELETE', '/api/comments/1', undefined])
    expect(status(root)).toBe('The comment was deleted.')
  })

  it('says when an action failed', async () => {
    says(talk([comment({ id: 1, waiting: true })], moderator))
    says({ error: 'unauthorized' }, 401)
    const root = await show()
    await press(root, 'Approve')
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'Your session has expired.'
    )
    expect(buttonByText(root, 'Approve')).toBeTruthy()
  })
})

describe('arriving from a notice', () => {
  const scrolled = () =>
    vi
      .mocked(Element.prototype.scrollIntoView)
      .mock.contexts.map((e) => (e as Element).id)
  const follow = async (hash: string) => {
    act(() => {
      window.location.hash = hash
    })
    await settle()
  }

  it('goes to the comment once it is loaded', async () => {
    window.location.hash = '#comment-2'
    says(talk([comment({ id: 1 }), comment({ id: 2 })]))
    await show()
    expect(scrolled()).toEqual(['comment-2'])
    expect(document.activeElement?.id).toBe('comment-2')
  })

  it('loads again for a newer comment on the same page', async () => {
    says(talk([comment({ id: 1 })]))
    says(talk([comment({ id: 1 }), comment({ id: 2 })]))
    await show()
    await follow('#comment-1')
    expect(server).toHaveBeenCalledTimes(1)
    await follow('#comment-2')
    expect(server).toHaveBeenCalledTimes(2)
    expect(scrolled()).toEqual(['comment-1', 'comment-2'])
  })

  it('says that a comment is gone', async () => {
    window.location.hash = '#comment-9'
    says(talk([comment({ id: 1 })]))
    const root = await show()
    expect(status(root)).toBe('This comment is no longer there.')
  })

  it('asks a visitor to sign in, for it may wait for approval', async () => {
    window.location.hash = '#comment-9'
    says(talk([comment({ id: 1 })], signedOut))
    const root = await show()
    expect(status(root)).toBe('This comment isn’t public. Sign in to see it.')
  })

  it('does not ask somebody signed in, also when comments are closed', async () => {
    window.location.hash = '#comment-9'
    says(
      talk([comment({ id: 1 })], {
        open: false,
        can: { write: false, moderate: false },
      })
    )
    const root = await show()
    expect(status(root)).toBe('This comment is no longer there.')
  })

  it('goes there after a failed load has been tried again', async () => {
    says(talk([comment({ id: 1 })]))
    says({ error: 'x' }, 502)
    says(talk([comment({ id: 1 }), comment({ id: 2 })]))
    const root = await show()
    await follow('#comment-2')
    expect(status(root)).toBe('')
    expect(root.querySelector('#comment-1')).not.toBeNull()
    await press(root, 'Try again')
    expect(scrolled()).toEqual(['comment-2'])
    expect(root.querySelector('[role="alert"]')).toBeNull()
  })

  it.each(['#comment-1', '#footnote-1'])(
    'forgets a comment when the reader went on to %s',
    async (next) => {
      says(talk([comment({ id: 1 })]))
      await show()
      const late = held()
      await follow('#comment-2')
      await follow(next)
      vi.mocked(Element.prototype.scrollIntoView).mockClear()
      await late(talk([comment({ id: 1 }), comment({ id: 2 })]))
      expect(scrolled()).toEqual([])
    }
  )

  it('leaves other addresses alone', async () => {
    window.location.hash = '#footnote-1'
    says(talk([comment({ id: 1 })]))
    const root = await show()
    expect(scrolled()).toEqual([])
    expect(status(root)).toBe('')
  })
})
