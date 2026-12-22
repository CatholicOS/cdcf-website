// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordBrowsingLanguage, SENT_LIFETIME_MS } from './reader-language'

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
