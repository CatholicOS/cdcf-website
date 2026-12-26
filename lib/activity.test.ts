import { describe, expect, it } from 'vitest'
import {
  canSee,
  forViewer,
  parseActivityEvent,
  isStalled,
  sseFrame,
  type ActivityEvent,
  type ActivityRole,
  type ActivitySnapshot,
} from './activity'

const tr = (over: Record<string, unknown> = {}): ActivityEvent =>
  ({
    type: 'translation',
    at: 1,
    postId: 2,
    originalId: 1,
    postType: 'post',
    lang: 'it',
    status: 'processing',
    step: 1,
    steps: 3,
    stepAt: 1,
    attempt: 1,
    error: '',
    ownerIds: [7],
    ...over,
  }) as ActivityEvent
const notice = (recipientIds: number[], postType = 'post'): ActivityEvent => ({
  type: 'notice',
  at: 1,
  kind: 'translation_complete',
  postId: 1,
  postType,
  lang: '',
  recipientIds,
})
const job: ActivityEvent = {
  type: 'job',
  at: 1,
  jobId: 'j1',
  jobType: 'email',
  status: 'queued',
}

const scope = (role: ActivityRole, userId = 7) => ({ role, userId })

describe('forViewer', () => {
  it('keeps the error text of a translation for administrators only', () => {
    const failed = tr({ status: 'failed', error: 'model said: …' })
    expect(forViewer(scope('admin'), failed)).toEqual(failed)
    for (const role of ['editor', 'owner'] as const) {
      expect(forViewer(scope(role), failed)).toEqual({ ...failed, error: '' })
    }
    expect(forViewer(scope('owner'), job)).toBe(job)
  })
})

describe('canSee', () => {
  it('admin sees translations and jobs, notices only when addressed', () => {
    for (const e of [tr(), job, notice([7])]) {
      expect(canSee(scope('admin'), e)).toBe(true)
    }
    expect(canSee(scope('admin'), notice([]))).toBe(false)
    expect(canSee(scope('admin'), notice([8]))).toBe(false)
  })

  it('editor sees article translations, own bios and addressed notices, never jobs', () => {
    for (const postType of ['post', 'event']) {
      expect(canSee(scope('editor'), tr({ postType, ownerIds: [] }))).toBe(true)
    }
    expect(
      canSee(scope('editor'), tr({ postType: 'team_member', ownerIds: [] }))
    ).toBe(false)
    expect(
      canSee(scope('editor'), tr({ postType: 'team_member', ownerIds: [7] }))
    ).toBe(true)
    expect(canSee(scope('editor'), notice([7]))).toBe(true)
    expect(canSee(scope('editor'), notice([8]))).toBe(false)
    expect(canSee(scope('editor'), job)).toBe(false)
  })

  it('owner sees only their own events and notices', () => {
    expect(canSee(scope('owner'), tr({ ownerIds: [7] }))).toBe(true)
    expect(canSee(scope('owner'), tr({ ownerIds: [8] }))).toBe(false)
    expect(canSee(scope('owner'), notice([7]))).toBe(true)
    expect(canSee(scope('owner'), notice([8]))).toBe(false)
    expect(canSee(scope('owner'), job)).toBe(false)
  })

  it('none sees nothing', () => {
    for (const e of [tr({ ownerIds: [7] }), notice([7]), job]) {
      expect(canSee(scope('none'), e)).toBe(false)
    }
  })
})

describe('sseFrame', () => {
  it('keeps a title with newlines on one data line', () => {
    const snap: ActivitySnapshot = {
      role: 'admin',
      generatedAt: 0,
      userId: 1,
      items: [
        {
          originalId: 1,
          postType: 'post',
          title: 'a\nb\r\nc',
          link: '',
          roundStartedAt: 1,
          languages: [],
        },
      ],
      jobs: [],
    }
    const frame = sseFrame(5, snap, 'snapshot')
    expect(frame.startsWith('id: 5\nevent: snapshot\ndata: ')).toBe(true)
    expect(frame.endsWith('\n\n')).toBe(true)
    expect(frame.split('\n').filter((l) => l.startsWith('data:'))).toHaveLength(
      1
    )
    const data = frame.split('\n')[2].slice('data: '.length)
    expect(JSON.parse(data).items[0].title).toBe('a\nb\r\nc')
  })

  it('omits the event line by default', () => {
    expect(sseFrame(1, job)).toMatch(/^id: 1\ndata: \{.*\}\n\n$/)
  })
})

describe('isStalled', () => {
  it('is true only past 600 seconds', () => {
    expect(isStalled(100, 701)).toBe(true)
    expect(isStalled(100, 700)).toBe(false)
  })
})

describe('parseActivityEvent', () => {
  it('rejects non-events', () => {
    expect(parseActivityEvent(null)).toBeNull()
    expect(parseActivityEvent('x')).toBeNull()
    expect(parseActivityEvent({ type: 'other' })).toBeNull()
  })

  it('maps a translation event', () => {
    expect(
      parseActivityEvent({
        type: 'translation',
        at: 5,
        post_id: 2,
        original_id: 1,
        post_type: 'post',
        lang: 'it',
        status: 'failed',
        step: 2,
        steps: 4,
        step_at: 4,
        attempt: 2,
        error: 'boom',
        owner_ids: [7, '8'],
      })
    ).toEqual({
      type: 'translation',
      at: 5,
      postId: 2,
      originalId: 1,
      postType: 'post',
      lang: 'it',
      status: 'failed',
      step: 2,
      steps: 4,
      stepAt: 4,
      attempt: 2,
      error: 'boom',
      ownerIds: [7, 8],
    })
  })

  it('maps a notice event', () => {
    expect(
      parseActivityEvent({
        type: 'notice',
        at: 5,
        kind: 'translation_failed',
        post_id: 1,
        post_type: 'post',
        lang: 'de',
        recipient_ids: [3],
      })
    ).toEqual({
      type: 'notice',
      at: 5,
      kind: 'translation_failed',
      postId: 1,
      postType: 'post',
      lang: 'de',
      recipientIds: [3],
    })
  })

  it('maps a notice event without a language, and an integer time', () => {
    const n = parseActivityEvent({
      type: 'notice',
      at: 1700000000,
      kind: 'translation_complete',
      post_id: 1,
    })
    expect(n && n.type === 'notice' && [n.lang, n.at]).toEqual(['', 1700000000])
  })

  it('maps a job event', () => {
    expect(
      parseActivityEvent({
        type: 'job',
        at: 5,
        job_id: 'j',
        job_type: 'email',
        status: 'retried',
      })
    ).toEqual({
      type: 'job',
      at: 5,
      jobId: 'j',
      jobType: 'email',
      status: 'retried',
    })
  })

  it('turns missing or non-array id lists into []', () => {
    const t = parseActivityEvent({ type: 'translation', owner_ids: 'x' })
    const n = parseActivityEvent({ type: 'notice' })
    expect(t && t.type === 'translation' && t.ownerIds).toEqual([])
    expect(n && n.type === 'notice' && n.recipientIds).toEqual([])
  })
})
