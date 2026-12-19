/**
 * Fixtures shared by the activity client's tests (lib/activity-client.test.ts
 * and lib/use-activity.test.ts).
 */
import type { ActivitySnapshot, TranslationEvent } from '@/lib/activity'

export const snapshot = (
  over: Partial<ActivitySnapshot> = {}
): ActivitySnapshot => ({
  role: 'admin',
  userId: 1,
  generatedAt: 0,
  items: [
    {
      originalId: 10,
      postType: 'post',
      title: 'Open source for the Church',
      link: 'https://example.org/open-source',
      roundStartedAt: 1000,
      languages: [
        {
          lang: 'it',
          postId: 11,
          status: 'completed',
          step: 3,
          steps: 3,
          stepAt: 1100,
          attempt: 1,
          error: '',
        },
        {
          lang: 'de',
          postId: 12,
          status: 'enqueued',
          step: 0,
          steps: 0,
          stepAt: 0,
          attempt: 0,
          error: '',
        },
      ],
    },
  ],
  jobs: [
    {
      jobId: 'j1',
      jobType: 'cdcf_review_email',
      status: 'queued',
      createdAt: 1000,
      updatedAt: 1000,
    },
  ],
  ...over,
})

export const translation = (
  over: Partial<TranslationEvent> = {}
): TranslationEvent => ({
  type: 'translation',
  at: 1200,
  postId: 12,
  originalId: 10,
  postType: 'post',
  lang: 'de',
  status: 'processing',
  step: 2,
  steps: 7,
  stepAt: 1200,
  attempt: 1,
  error: '',
  ownerIds: [],
  ...over,
})

export const lang = (s: ActivitySnapshot, postId: number) =>
  s.items.flatMap((i) => i.languages).find((l) => l.postId === postId)

/** A stand-in for the browser's EventSource that tests drive by hand. */
export class FakeEventSource {
  static instances: FakeEventSource[] = []
  url: string
  closed = false
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: Event) => void) | null = null
  listeners = new Map<string, (e: MessageEvent) => void>()
  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }
  addEventListener(name: string, fn: (e: MessageEvent) => void) {
    this.listeners.set(name, fn)
  }
  close() {
    this.closed = true
  }
  emit(name: string, data: unknown) {
    const e = new MessageEvent(name, { data: JSON.stringify(data) })
    if (name === 'message') this.onmessage?.(e)
    else this.listeners.get(name)?.(e)
  }
  fail() {
    this.onerror?.(new Event('error'))
  }
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
