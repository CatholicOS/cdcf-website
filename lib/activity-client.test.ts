import { describe, expect, it } from 'vitest'
import { applyActivityEvent, runningCount } from './activity-client'
import type { ActivityEvent } from './activity'
import { lang, snapshot, translation } from '@/tests/fixtures/activity'

describe('applyActivityEvent', () => {
  it('applies a translation event to the right language', () => {
    const before = snapshot()
    const { snapshot: after, refetch } = applyActivityEvent(
      before,
      translation()
    )
    expect(refetch).toBe(false)
    expect(lang(after, 12)).toMatchObject({
      status: 'processing',
      step: 2,
      steps: 7,
      stepAt: 1200,
    })
    expect(lang(after, 11)?.status).toBe('completed')
    // The previous snapshot is left untouched.
    expect(lang(before, 12)?.status).toBe('enqueued')
  })

  it('adds a language the item did not list yet', () => {
    const { snapshot: after } = applyActivityEvent(
      snapshot(),
      translation({ postId: 13, lang: 'fr', status: 'enqueued' })
    )
    expect(lang(after, 13)).toMatchObject({ lang: 'fr', status: 'enqueued' })
  })

  it('asks for a refetch for an unknown original instead of inventing a row', () => {
    const before = snapshot()
    const { snapshot: after, refetch } = applyActivityEvent(
      before,
      translation({ originalId: 99, postId: 100 })
    )
    expect(refetch).toBe(true)
    expect(after.items).toHaveLength(1)
  })

  it('shows a failure of a running language as retrying until the notice', () => {
    let s = applyActivityEvent(snapshot(), translation()).snapshot
    const failed = applyActivityEvent(
      s,
      translation({ status: 'failed', error: 'timed out' })
    )
    s = failed.snapshot
    expect(lang(s, 12)).toMatchObject({
      status: 'retrying',
      error: 'timed out',
    })
    const notice: ActivityEvent = {
      type: 'notice',
      at: 1300,
      kind: 'translation_failed',
      postId: 10,
      postType: 'post',
      lang: 'de',
      recipientIds: [1],
    }
    s = applyActivityEvent(s, notice).snapshot
    expect(lang(s, 12)?.status).toBe('failed')
  })

  it('a failure notice settles only its own language', () => {
    const s = snapshot()
    s.items[0].languages = s.items[0].languages.map((l) => ({
      ...l,
      status: 'retrying' as const,
    }))
    const notice: ActivityEvent = {
      type: 'notice',
      at: 1300,
      kind: 'translation_failed',
      postId: 10,
      postType: 'post',
      lang: 'de',
      recipientIds: [1],
    }
    const result = applyActivityEvent(s, notice)
    expect(lang(result.snapshot, 12)?.status).toBe('failed')
    // Italian is still being retried.
    expect(lang(result.snapshot, 11)?.status).toBe('retrying')
    expect(result.refetch).toBe(false)
  })

  it('refetches on a failure notice that does not name its language', () => {
    const s = snapshot()
    s.items[0].languages[1].status = 'retrying'
    const result = applyActivityEvent(s, {
      type: 'notice',
      at: 1300,
      kind: 'translation_failed',
      postId: 10,
      postType: 'post',
      lang: '',
      recipientIds: [1],
    })
    expect(result.refetch).toBe(true)
    expect(lang(result.snapshot, 12)?.status).toBe('retrying')
  })

  it('updates, adds and drops jobs', () => {
    let s = applyActivityEvent(snapshot(), {
      type: 'job',
      at: 1500,
      jobId: 'j1',
      jobType: 'cdcf_review_email',
      status: 'completed',
    }).snapshot
    expect(s.jobs[0]).toMatchObject({ status: 'completed', updatedAt: 1500 })
    expect(runningCount(s)).toBe(1) // only the queued German translation
    s = applyActivityEvent(s, {
      type: 'job',
      at: 1600,
      jobId: 'j2',
      jobType: 'cdcf_update_disposable_domains',
      status: 'queued',
    }).snapshot
    expect(s.jobs.map((j) => j.jobId)).toEqual(['j2', 'j1'])
    s = applyActivityEvent(s, {
      type: 'job',
      at: 1700,
      jobId: 'j2',
      jobType: 'cdcf_update_disposable_domains',
      status: 'retried',
    }).snapshot
    expect(s.jobs.map((j) => j.jobId)).toEqual(['j1'])
  })
})
