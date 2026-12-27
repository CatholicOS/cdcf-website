// @vitest-environment happy-dom
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const signIn = vi.hoisted(() => vi.fn())
vi.mock('next-auth/react', () => ({ signIn }))

import { buttonByText, click } from '@/components/testing/renderDom'
import {
  answers,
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
  signedOut,
  status,
  talk,
  unmount,
} from './commentsHarness'

beforeEach(() => void signIn.mockClear())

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

    answers.length = 0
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

  it('waits for the comment followed while the first load was under way', async () => {
    const first = held()
    const root = await show()
    const second = held()
    await follow('#comment-2')
    await first(talk([comment({ id: 1 })]))
    expect(status(root)).toBe('')
    await second(talk([comment({ id: 1 }), comment({ id: 2 })]))
    expect(status(root)).toBe('')
    expect(scrolled()).toEqual(['comment-2'])
  })

  it('looks again when the same notice is followed again', async () => {
    window.location.hash = '#comment-2'
    await settle()
    says(talk([comment({ id: 1 })]))
    says(talk([comment({ id: 1 }), comment({ id: 2 })]))
    const root = await show()
    expect(status(root)).toBe('This comment is no longer there.')
    const notice = document.createElement('a')
    notice.href = window.location.href
    notice.append(document.createElement('span'))
    document.body.append(notice)
    click(notice.firstElementChild)
    await settle()
    notice.remove()
    expect(scrolled()).toEqual(['comment-2'])
    expect(status(root)).toBe('')
  })

  /** Click a link to the address that is open already. */
  const clickNotice = async (
    how: MouseEventInit,
    set: (link: HTMLAnchorElement) => void = () => {}
  ) => {
    const link = document.createElement('a')
    link.href = window.location.href
    set(link)
    document.body.append(link)
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ...how,
    })
    act(() => void link.dispatchEvent(event))
    await settle()
    link.remove()
  }

  it.each<[string, MouseEventInit, string]>([
    ['Ctrl', { ctrlKey: true }, ''],
    ['Cmd', { metaKey: true }, ''],
    ['Shift', { shiftKey: true }, ''],
    ['Alt', { altKey: true }, ''],
    ['a target', {}, '_blank'],
  ])('stays when a notice opens elsewhere (%s)', async (_, how, target) => {
    window.location.hash = '#comment-1'
    await settle()
    says(talk([comment({ id: 1 })]))
    await show()
    expect(scrolled()).toEqual(['comment-1'])
    await clickNotice(how, (link) => {
      link.target = target
      // Nothing is to be opened here.
      link.addEventListener('click', (event) => event.preventDefault())
    })
    expect(scrolled()).toEqual(['comment-1'])
  })

  it("goes there again by the website's own links, which stop the browser", async () => {
    window.location.hash = '#comment-1'
    await settle()
    says(talk([comment({ id: 1 })]))
    await show()
    await clickNotice({}, (link) =>
      link.addEventListener('click', (event) => event.preventDefault())
    )
    expect(scrolled()).toEqual(['comment-1', 'comment-1'])
  })

  it('does not light up a comment that the reader has left', async () => {
    says(talk([comment({ id: 1 })]))
    const root = await show()
    await follow('#comment-1')
    await follow('#footnote-1')
    act(() => void window.dispatchEvent(new Event('scrollend')))
    expect(root.querySelector('[data-target-highlight]')).toBeNull()
  })

  it('leaves other addresses alone', async () => {
    window.location.hash = '#footnote-1'
    says(talk([comment({ id: 1 })]))
    const root = await show()
    expect(scrolled()).toEqual([])
    expect(status(root)).toBe('')
  })
})
