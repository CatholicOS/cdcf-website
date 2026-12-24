'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { PushToggle } from '@/components/review/PushToggle'
import { SignInAgain } from '@/components/review/SignInAgain'
import { jsonInit, reviewFetch } from '@/lib/review-client'
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_KINDS,
  changedNotificationSettings,
  parseNotificationSettings,
  withoutSentChoices,
  type NotificationChanges,
  type NotificationChannel,
  type NotificationKind,
  type NotificationSettings,
} from '@/lib/notification-settings'

type Status = 'idle' | 'saving' | 'saved' | 'partly' | 'failed' | 'expired'

/**
 * Phone and email choices for each kind the user can receive. Only what was
 * changed is saved, so that a page left open does not undo a choice made
 * elsewhere.
 */
export function NotificationSettingsForm({
  initial,
  userKey,
}: {
  initial: NotificationSettings
  userKey?: string
}) {
  const t = useTranslations('NotificationSettings')
  const [loaded, setLoaded] = useState<NotificationChanges>(initial)
  const [settings, setSettings] = useState(initial)
  const [status, setStatus] = useState<Status>('idle')
  const kinds = NOTIFICATION_KINDS.filter((kind) => settings[kind])

  const changes = changedNotificationSettings(loaded, settings)
  const cannotSave = status === 'saving' || Object.keys(changes).length === 0

  const flip = (kind: NotificationKind, channel: NotificationChannel) => {
    setStatus('idle')
    setSettings((prev) => {
      const choice = prev[kind]
      return choice
        ? { ...prev, [kind]: { ...choice, [channel]: !choice[channel] } }
        : prev
    })
  }

  const save = async () => {
    if (cannotSave) return
    setStatus('saving')
    const result = await reviewFetch<{ settings?: unknown }>(
      '/api/me/notification-settings',
      jsonInit('PUT', { settings: changes })
    )
    if (!result.ok) {
      // It may be stored all the same, with only the answer lost.
      setLoaded(withoutSentChoices(loaded, changes))
      setStatus(result.status === 401 ? 'expired' : 'failed')
      return
    }
    const stored = parseNotificationSettings(result.data?.settings)
    setLoaded(stored ?? settings)
    if (stored) setSettings(stored)
    // A kind the user no longer receives (a seat given up) is not stored.
    const kept = Object.keys(changes).every(
      (kind) => !stored || stored[kind as NotificationKind]
    )
    setStatus(kept ? 'saved' : 'partly')
  }

  return (
    <div className="space-y-6">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-gray-600">
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('kind')}
              </th>
              {NOTIFICATION_CHANNELS.map((channel) => (
                <th
                  key={channel}
                  scope="col"
                  className="w-20 px-2 py-2 text-center font-medium"
                >
                  {t(`channels.${channel}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {kinds.map((kind) => (
              <tr key={kind}>
                <th scope="row" className="py-3 pr-3 font-normal">
                  <span className="block font-medium text-gray-900">
                    {t(`kinds.${kind}.label`)}
                  </span>
                  <span className="block text-xs text-gray-500">
                    {t(`kinds.${kind}.hint`)}
                  </span>
                </th>
                {NOTIFICATION_CHANNELS.map((channel) => (
                  <td key={channel} className="px-2 py-3 text-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-cdcf-navy"
                      aria-label={`${t(`kinds.${kind}.label`)}: ${t(`channels.${channel}`)}`}
                      checked={settings[kind]?.[channel] ?? false}
                      disabled={status === 'saving'}
                      onChange={() => flip(kind, channel)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center gap-4">
          <button
            type="submit"
            className="cdcf-btn-primary disabled:opacity-50"
            disabled={cannotSave}
          >
            {status === 'saving' ? t('saving') : t('save')}
          </button>
          <p role="status" className="text-sm text-gray-700">
            {status === 'saved' && t('saved')}
            {status === 'partly' && t('partly')}
            {status === 'failed' && t('failed')}
            {status === 'expired' && (
              <>
                {t('expired')} <SignInAgain />
              </>
            )}
          </p>
        </div>
      </form>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">
          {t('deviceTitle')}
        </h2>
        <p className="text-sm text-gray-600">{t('deviceIntro')}</p>
        <div className="max-w-sm rounded-md border border-gray-200">
          <PushToggle userKey={userKey} explainDisabled />
        </div>
      </section>
    </div>
  )
}
