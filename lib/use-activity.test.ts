// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACTIVITY_POLL_MS,
  ACTIVITY_RESYNC_MS,
  NOTICE_EVENT,
  useActivity,
} from './activity-client'
import type { ActivitySnapshot } from './activity'
import { renderDom } from '@/components/testing/renderDom'
import {
  FakeEventSource,
  json,
  lang,
  snapshot,
  translation,
} from '@/tests/fixtures/activity'

let result: ReturnType<typeof useActivity>
/** The hook's snapshot, failing the test when there is none. */
function current(): ActivitySnapshot {
  expect(result.snapshot).toBeTruthy()
  return result.snapshot as ActivitySnapshot
}

function Probe() {
  const state = useActivity()
  useEffect(() => {
    result = state
  })
  return null
}

let fetchMock: ReturnType<typeof vi.fn>
let unmount = () => {}
beforeEach(() => {
  FakeEventSource.instances = []
  vi.stubGlobal('EventSource', FakeEventSource)
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  })
}

function mount() {
  const r = renderDom(createElement(Probe))
  unmount = r.unmount
}

describe('useActivity', () => {
  it('takes the snapshot and events from the stream', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    expect(es.url).toBe('/api/activity/stream')
    act(() => es.emit('snapshot', snapshot()))
    expect(result.role).toBe('admin')
    expect(result.live).toBe(true)
    act(() => es.emit('message', translation()))
    expect(lang(current(), 12)?.status).toBe('processing')
  })

  it('dispatches notice events on window', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    act(() => es.emit('snapshot', snapshot()))
    const seen = vi.fn()
    window.addEventListener(NOTICE_EVENT, seen)
    act(() =>
      es.emit('message', {
        type: 'notice',
        at: 1,
        kind: 'translation_complete',
        postId: 10,
        postType: 'post',
        lang: '',
        recipientIds: [1],
      })
    )
    window.removeEventListener(NOTICE_EVENT, seen)
    expect(seen).toHaveBeenCalledTimes(1)
    expect((seen.mock.calls[0][0] as CustomEvent).detail.kind).toBe(
      'translation_complete'
    )
  })

  it('refetches the snapshot about a second after an unknown original', async () => {
    vi.useFakeTimers()
    mount()
    const es = FakeEventSource.instances[0]
    act(() => es.emit('snapshot', snapshot()))
    fetchMock.mockResolvedValue(json(snapshot({ items: [] })))
    act(() => es.emit('message', translation({ originalId: 99 })))
    act(() => es.emit('message', translation({ originalId: 98 })))
    expect(fetchMock).not.toHaveBeenCalled()
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/activity')
    expect(result.snapshot?.items).toEqual([])
  })

  it('keeps events newer than a refetched snapshot, drops older ones', async () => {
    vi.useFakeTimers()
    mount()
    const es = FakeEventSource.instances[0]
    act(() => es.emit('snapshot', snapshot()))
    let answer: (r: Response) => void = () => {}
    fetchMock.mockReturnValue(new Promise<Response>((r) => (answer = r)))
    act(() => es.emit('message', translation({ originalId: 99 })))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // While WordPress answers: one event from before its snapshot was
    // read, one from after.
    act(() =>
      es.emit(
        'message',
        translation({ postId: 11, lang: 'it', status: 'processing', at: 1400 })
      )
    )
    act(() =>
      es.emit('message', translation({ status: 'processing', at: 1600 }))
    )
    await act(async () => {
      answer(json(snapshot({ generatedAt: 1500 })))
    })
    await flush()
    expect(lang(current(), 11)?.status).toBe('completed')
    expect(lang(current(), 12)).toMatchObject({ status: 'processing', step: 2 })
  })

  it('keeps the newer snapshot when an older request answers last', async () => {
    vi.useFakeTimers()
    mount()
    const es = FakeEventSource.instances[0]
    act(() => es.emit('snapshot', snapshot({ generatedAt: 1000 })))
    const answers: ((r: Response) => void)[] = []
    fetchMock.mockImplementation(
      () => new Promise<Response>((r) => answers.push(r))
    )
    // A refetch for an unknown original, then the stream fails and the
    // fallback asks again while the first is still pending.
    act(() => es.emit('message', translation({ originalId: 99 })))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    act(() => es.fail())
    await flush()
    expect(answers).toHaveLength(2)
    await act(async () => {
      answers[1](json(snapshot({ generatedAt: 2000, items: [] })))
    })
    await flush()
    await act(async () => {
      answers[0](json(snapshot({ generatedAt: 1500 })))
    })
    await flush()
    expect(current().generatedAt).toBe(2000)
    expect(current().items).toEqual([])
  })

  it('reads the snapshot again every few minutes while the stream is open', async () => {
    vi.useFakeTimers()
    mount()
    const es = FakeEventSource.instances[0]
    act(() => es.emit('snapshot', snapshot({ generatedAt: 1000 })))
    // A completion lost on the way: the snapshot still says enqueued.
    const done = snapshot({ generatedAt: 2000 })
    done.items[0].languages[1].status = 'completed'
    fetchMock.mockResolvedValue(json(done))
    await act(async () => {
      vi.advanceTimersByTime(ACTIVITY_RESYNC_MS - 1)
    })
    expect(fetchMock).not.toHaveBeenCalled()
    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/activity')
    expect(lang(current(), 12)?.status).toBe('completed')
    unmount()
    unmount = () => {}
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not resync while the tab is hidden', async () => {
    vi.useFakeTimers()
    mount()
    const es = FakeEventSource.instances[0]
    act(() => es.emit('snapshot', snapshot()))
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden')
    await act(async () => {
      vi.advanceTimersByTime(ACTIVITY_RESYNC_MS)
    })
    visibility.mockRestore()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('switches to polling when the stream fails (503) and retries it', async () => {
    vi.useFakeTimers()
    fetchMock.mockResolvedValue(json(snapshot()))
    mount()
    const first = FakeEventSource.instances[0]
    act(() => first.fail())
    expect(first.closed).toBe(true)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.role).toBe('admin')
    expect(result.live).toBe(false)
    expect(result.snapshot?.items).toHaveLength(1)

    await act(async () => {
      vi.advanceTimersByTime(ACTIVITY_POLL_MS)
    })
    expect(FakeEventSource.instances).toHaveLength(2)
    act(() => FakeEventSource.instances[1].fail())
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await act(async () => {
      vi.advanceTimersByTime(ACTIVITY_POLL_MS)
    })
    expect(FakeEventSource.instances).toHaveLength(3)
  })

  it('never retries for role none (204)', async () => {
    vi.useFakeTimers()
    fetchMock.mockResolvedValue(json(snapshot({ role: 'none', items: [] })))
    mount()
    act(() => FakeEventSource.instances[0].fail())
    await flush()
    expect(result.role).toBe('none')
    await act(async () => {
      vi.advanceTimersByTime(ACTIVITY_POLL_MS * 3)
    })
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('posts a retry and shows the language as queued', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    const s = snapshot()
    s.items[0].languages[1].status = 'failed'
    act(() => es.emit('snapshot', s))
    fetchMock.mockResolvedValue(json({ postId: 12, queued: 'it' }))
    await act(async () => {
      await result.retry(12)
    })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/activity/retry')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({
      post_id: 12,
      original_id: 10,
    })
    expect(lang(current(), 12)?.status).toBe('enqueued')
  })

  it('surfaces a refused retry by its status and leaves the language failed', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    const s = snapshot()
    s.items[0].languages[1].status = 'failed'
    act(() => es.emit('snapshot', s))
    fetchMock.mockResolvedValue(json({ error: 'not_a_translation' }, 409))
    await act(async () => {
      await expect(result.retry(12)).rejects.toThrow('retry_failed_409')
    })
    expect(lang(current(), 12)?.status).toBe('failed')
  })

  it('keeps progress the stream reported while a retry was pending', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    const s = snapshot()
    s.items[0].languages[1].status = 'failed'
    act(() => es.emit('snapshot', s))
    let answer: (r: Response) => void = () => {}
    fetchMock.mockReturnValue(new Promise<Response>((r) => (answer = r)))
    let pending: Promise<void> = Promise.resolve()
    act(() => {
      pending = result.retry(12)
    })
    // The worker picked it up before WordPress answered the retry.
    act(() =>
      es.emit('message', translation({ status: 'processing', step: 3 }))
    )
    await act(async () => {
      answer(json({ postId: 12, queued: 'de' }))
      await pending
    })
    expect(lang(current(), 12)).toMatchObject({ status: 'processing', step: 3 })
  })

  it('does not apply a notice older than the snapshot, but still passes it to the bell', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    const s = snapshot({ generatedAt: 2000 })
    // Retried after the failure the notice is about: the snapshot is newer.
    s.items[0].languages[1].status = 'retrying'
    act(() => es.emit('snapshot', s))
    const seen = vi.fn()
    window.addEventListener(NOTICE_EVENT, seen)
    act(() =>
      es.emit('message', {
        type: 'notice',
        at: 1500,
        kind: 'translation_failed',
        postId: 10,
        postType: 'post',
        lang: 'de',
        recipientIds: [1],
      })
    )
    window.removeEventListener(NOTICE_EVENT, seen)
    expect(seen).toHaveBeenCalledTimes(1)
    expect(lang(current(), 12)?.status).toBe('retrying')
  })

  it('ignores a stream snapshot older than the one shown', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    act(() => es.emit('snapshot', snapshot({ generatedAt: 2000, items: [] })))
    act(() => es.emit('snapshot', snapshot({ generatedAt: 1500 })))
    expect(current().generatedAt).toBe(2000)
    expect(current().items).toEqual([])
    expect(result.live).toBe(true)
  })

  it('queues a retried language when the stream only repeated its failure', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    const s = snapshot()
    s.items[0].languages[1] = {
      ...s.items[0].languages[1],
      status: 'failed',
      error: 'timed out',
    }
    act(() => es.emit('snapshot', s))
    let answer: (r: Response) => void = () => {}
    fetchMock.mockReturnValue(new Promise<Response>((r) => (answer = r)))
    let pending: Promise<void> = Promise.resolve()
    act(() => {
      pending = result.retry(12)
    })
    // The same failure delivered again: nothing has moved.
    act(() =>
      es.emit(
        'message',
        translation({
          status: 'failed',
          step: 0,
          steps: 0,
          stepAt: 0,
          attempt: 0,
          error: 'timed out',
        })
      )
    )
    await act(async () => {
      answer(json({ postId: 12, queued: 'de' }))
      await pending
    })
    expect(lang(current(), 12)?.status).toBe('enqueued')
  })

  it('does not apply translation or job events older than the snapshot shown', async () => {
    mount()
    const es = FakeEventSource.instances[0]
    const s = snapshot({ generatedAt: 2000 })
    s.items[0].languages[1].status = 'completed'
    s.jobs[0].status = 'completed'
    act(() => es.emit('snapshot', s))
    act(() =>
      es.emit('message', translation({ status: 'processing', at: 1900 }))
    )
    act(() =>
      es.emit('message', {
        type: 'job',
        at: 1950,
        jobId: 'j1',
        jobType: 'cdcf_review_email',
        status: 'processing',
      })
    )
    expect(lang(current(), 12)?.status).toBe('completed')
    expect(current().jobs[0].status).toBe('completed')
    // A newer one is applied.
    act(() =>
      es.emit('message', translation({ status: 'processing', at: 2100 }))
    )
    expect(lang(current(), 12)?.status).toBe('processing')
  })
})
