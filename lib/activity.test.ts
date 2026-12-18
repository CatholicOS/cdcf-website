import { describe, expect, it } from 'vitest'
import {
  canSee,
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

describe('canSee', () => {
  it('admin sees everything', () => {
    for (const e of [tr(), notice([]), job]) {
      expect(canSee(scope('admin'), e)).toBe(true)
    }
  })

  it('editor sees article translations, own bios and addressed notices, never jobs', () => {
    expect(
      canSee(scope('editor'), tr({ postType: 'post', ownerIds: [] }))
    ).toBe(true)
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
