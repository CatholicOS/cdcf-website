// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import messages from '@/messages/en.json'
import {
  buttonByText,
  click,
  renderDom,
  typeInto,
} from '@/components/testing/renderDom'
import BioEditor from './BioEditor'

const t = messages.MyBio
const fetchMock = vi.fn()
const GERMAN_BIO = { id: 703, title: 'Ich', content: '<p>Bio.</p>' }

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

/** Change the GitHub address and save, unticking the box first if asked. */
async function editAndSave(options: { translate: boolean }, queued: string[]) {
  fetchMock.mockResolvedValue(
    Response.json({ post_id: 703, queued, errors: [] })
  )
  const { container, unmount } = renderDom(
    <BioEditor
      availableLanguages={[
        { slug: 'en', post_id: 702, title: 'Me', status: 'publish' },
        { slug: 'de', post_id: 703, title: 'Ich', status: 'publish' },
      ]}
      initialLang="de"
      initialPost={GERMAN_BIO}
    />
  )
  await act(async () => {})
  const box = container.querySelector<HTMLInputElement>(
    'input[type="checkbox"]'
  )
  expect(box?.checked).toBe(true)
  expect(box?.closest('label')?.textContent).toContain(t.translateOthers)
  if (!options.translate) click(box)
  typeInto(
    container.querySelector('#member_github_url') as HTMLInputElement,
    'https://github.com/me'
  )
  click(buttonByText(container, t.save))
  await act(async () => {})
  const text = container.textContent
  unmount()
  return {
    text,
    sent: JSON.parse(fetchMock.mock.calls[0][1].body) as Record<
      string,
      unknown
    >,
  }
}

describe('BioEditor', () => {
  it('updates the other languages unless told otherwise', async () => {
    const { sent, text } = await editAndSave({ translate: true }, ['en'])

    expect(sent).toMatchObject({ lang: 'de', translate: true })
    expect(text).toContain('Translations queued for EN')
  })

  it('can save one language on its own', async () => {
    const { sent, text } = await editAndSave({ translate: false }, [])

    expect(sent).toMatchObject({ lang: 'de', translate: false })
    expect(text).toContain(t.savedNoChange)
  })
})
