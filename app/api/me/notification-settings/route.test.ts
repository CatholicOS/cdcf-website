import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const saveNotificationSettings = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({ saveNotificationSettings }))

import { PUT } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const settings = { articles: { push: true, email: false } }
const put = (body: unknown) =>
  PUT(
    new NextRequest('http://localhost/api/me/notification-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  saveNotificationSettings.mockReset()
  saveNotificationSettings.mockResolvedValue(settings)
})

describe('PUT /api/me/notification-settings', () => {
  it('saves the settings and answers what is stored', async () => {
    const res = await put({ settings })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ settings })
    expect(saveNotificationSettings).toHaveBeenCalledWith(session, settings)
  })

  it('saves one channel alone', async () => {
    const change = { articles: { email: true } }
    expect((await put({ settings: change })).status).toBe(200)
    expect(saveNotificationSettings).toHaveBeenCalledWith(session, change)
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await put({ settings })).status).toBe(401)
    expect(saveNotificationSettings).not.toHaveBeenCalled()
  })

  it('refuses anything but choices of known kinds and channels', async () => {
    for (const bad of [
      undefined,
      [],
      {},
      { other: { push: true, email: true } },
      { articles: true },
      { articles: {} },
      { articles: { push: 'true', email: false } },
      { articles: { push: true, email: false, sms: true } },
    ]) {
      expect((await put({ settings: bad })).status).toBe(400)
    }
    expect(saveNotificationSettings).not.toHaveBeenCalled()
  })

  it('passes on what WordPress answers', async () => {
    saveNotificationSettings.mockRejectedValue(
      new ReviewApiError('x', 500, 'settings_not_saved')
    )
    expect((await put({ settings })).status).toBe(500)
  })
})
