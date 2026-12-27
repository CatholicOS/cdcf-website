// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

vi.mock('next-auth/react', () => ({ signIn: vi.fn() }))

import { click, typeInto } from '@/components/testing/renderDom'
import {
  answers,
  area,
  comment,
  follow,
  held,
  press,
  pressEscape,
  requests,
  says,
  server,
  show,
  signedOut,
  status,
  talk,
  unmount,
  write,
} from './commentsHarness'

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

  /** Come back when the comment answered is gone, and there is no room. */
  const comeBack = async (answer: string) => {
    says(talk([comment({ id: 1 })]))
    let root = await show()
    typeInto(area(root), 'New one')
    await press(root, 'Reply')
    typeInto(area(root), answer)
    unmount()
    leave(0)
    answers.length = 0
    says(talk([comment({ id: 2, name: 'Ann' })]))
    root = await show()
    expect(area(root)?.value).toBe(`New one\n\n${answer}`)
    return root
  }

  it('keeps such an answer when another one is posted', async () => {
    let root = await comeBack('Yes')
    await press(root, 'Reply')
    vi.unstubAllGlobals()
    vi.stubGlobal('fetch', server)
    await write(root, 'Yesterday')
    expect(requests().at(-1)?.[2]).toEqual({ text: 'Yesterday', reply_to: 2 })
    unmount()
    root = await show()
    expect(area(root)?.value).toBe('New one\n\nYes')
  })

  it('does not offer such an answer again once its text was changed', async () => {
    let root = await comeBack('My answer')
    typeInto(area(root), 'Both')
    unmount()
    root = await show()
    expect(area(root)?.value).toBe('Both')
  })

  it('forgets it although another account signs in while it is sent', async () => {
    let root = await comeBack('My answer')
    const sent = held()
    await press(root, 'Post')
    answers.length = 0
    says(talk([], { account: 'ann' }))
    await follow('#comment-7')
    // The form being sent is not replaced.
    expect(area(root)?.value).toBe('New one\n\nMy answer')
    await sent(talk([comment({ id: 8 })], { added: 8 }), 201)
    // Now Ann's, who has posted nothing.
    expect(area(root)?.value).toBe('')
    expect(status(root)).toBe('This comment is no longer there.')
    expect(sessionStorage.length).toBe(0)
    unmount()
    answers.length = 0
    says(talk())
    root = await show()
    expect(area(root)?.value).toBe('')
  })

  it('nor once it was changed and posted', async () => {
    let root = await comeBack('My answer')
    await write(root, 'New one, and my answer, and more')
    unmount()
    root = await show()
    expect(area(root)?.value).toBe('')
  })
})

describe('an answer whose comment goes while a new one is written', () => {
  it('is kept, whatever the new one says', async () => {
    says(talk([comment({ id: 1 })]))
    let root = await show()
    await press(root, 'Reply')
    typeInto(area(root), 'Yes')
    pressEscape()
    answers.length = 0
    says(talk())
    await follow('#comment-7')
    expect(root.querySelector('#comment-1')).toBeNull()
    await write(root, 'Yes indeed')
    unmount()
    root = await show()
    expect(area(root)?.value).toBe('Yes')
  })

  it('is kept although the reader is signed out for a moment', async () => {
    says(talk([comment({ id: 1 })]))
    let root = await show()
    await press(root, 'Reply')
    typeInto(area(root), 'Yes')
    pressEscape()
    const sent = held()
    await write(root, 'Hello')
    answers.length = 0
    says(talk([comment({ id: 1 })], signedOut))
    await follow('#comment-7')
    answers.length = 0
    says(talk())
    await follow('#comment-9')
    await sent(talk([comment({ id: 8 })], { added: 8 }), 201)
    unmount()
    root = await show()
    expect(area(root)?.value).toBe('Yes')
  })
})
