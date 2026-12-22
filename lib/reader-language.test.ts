// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  pendingReaderLanguageChoice,
  recordBrowsingLanguage,
  saveReaderLanguageChoice,
  SENT_LIFETIME_MS,
} from './reader-language'

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  localStorage.clear()
  fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('recordBrowsingLanguage', () => {
  it('PUTs the browsing language on the first call', async () => {
    await recordBrowsingLanguage('it', 'a@example.org')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/me/reader-language')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({ lang: 'it', chosen: false })
  })

  it('sends nothing for the same locale and user', async () => {
    await recordBrowsingLanguage('it', 'a@example.org')
    await recordBrowsingLanguage('it', 'a@example.org')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends again once the marker has expired', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    await recordBrowsingLanguage('it', 'a@example.org')
    now.mockReturnValue(1_000_000 + SENT_LIFETIME_MS - 1)
    await recordBrowsingLanguage('it', 'a@example.org')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // Another device may have recorded another language meanwhile.
    now.mockReturnValue(1_000_000 + SENT_LIFETIME_MS)
    await recordBrowsingLanguage('it', 'a@example.org')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    now.mockRestore()
  })

  it('sends again for another locale', async () => {
    await recordBrowsingLanguage('it', 'a@example.org')
    await recordBrowsingLanguage('de', 'a@example.org')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('sends again for another user', async () => {
    await recordBrowsingLanguage('it', 'a@example.org')
    await recordBrowsingLanguage('it', 'b@example.org')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('retries after a failed PUT', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    await recordBrowsingLanguage('it', 'a@example.org')
    await recordBrowsingLanguage('it', 'a@example.org')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('swallows network errors', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down'))
    await expect(recordBrowsingLanguage('it')).resolves.toBeUndefined()
    await recordBrowsingLanguage('it')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('saveReaderLanguageChoice', () => {
  it('starts no second save while one is pending, then clears it', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ lang: 'de', chosen: true }))
    )
    const first = saveReaderLanguageChoice('de', 'it', 'en')
    expect(saveReaderLanguageChoice('fr', 'de', 'en')).toBe(first)
    expect(pendingReaderLanguageChoice()).toBe(first)
    await expect(first.settled).resolves.toBe('de')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(pendingReaderLanguageChoice()).toBeNull()
  })

  it('settles to the earlier value when the save fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }))
    await expect(
      saveReaderLanguageChoice('de', 'it', 'en').settled
    ).resolves.toBe('it')
  })

  it('settles to the earlier value when a 200 answers another state', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ lang: 'de', chosen: false }), {
        status: 200,
      })
    )
    await expect(
      saveReaderLanguageChoice('de', 'it', 'en').settled
    ).resolves.toBe('it')
  })

  it('settles to the earlier value when a 200 answers no state', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }))
    await expect(
      saveReaderLanguageChoice('de', 'it', 'en').settled
    ).resolves.toBe('it')
  })

  it('settles to the earlier value when a follow is answered as a choice', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ lang: 'pt', chosen: true }), {
        status: 200,
      })
    )
    await expect(
      saveReaderLanguageChoice('', 'it', 'pt').settled
    ).resolves.toBe('it')
  })

  it('settles to the followed entry when the follow is answered as asked', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ lang: 'pt', chosen: false }), {
        status: 200,
      })
    )
    await expect(
      saveReaderLanguageChoice('', 'it', 'pt').settled
    ).resolves.toBe('')
  })

  it('follows the browsing language for the first entry', async () => {
    await saveReaderLanguageChoice('', 'it', 'pt').settled
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      lang: 'pt',
      chosen: false,
      follow: true,
    })
  })
})
