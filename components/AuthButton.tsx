'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession, signIn, getSession } from 'next-auth/react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronDownIcon, UserIcon } from '@heroicons/react/24/outline'
import clsx from 'clsx'
import { Link } from '@/src/i18n/navigation'
import { NotificationBell } from '@/components/review/NotificationBell'
import { ActivityIndicator } from '@/components/activity/ActivityIndicator'
import { removeThisDevice } from '@/lib/push-client'
import { recordBrowsingLanguage } from '@/lib/reader-language'
import ReaderLanguageChoice from '@/components/ReaderLanguageChoice'

/** How long sign-out waits for the current session before using the cached one. */
const SESSION_READ_TIMEOUT_MS = 1000

/**
 * The sign-in time of the session that sign-out is about to end: the shared
 * cookie session, which another tab may have renewed since this tab cached
 * `cached`. Falls back to `cached` when it cannot be read in time.
 */
async function departingSignedInAt(
  cached: number | undefined
): Promise<number | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const current = await Promise.race([
      // No broadcast: the other tabs need not refetch for this read.
      getSession({ broadcast: false }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), SESSION_READ_TIMEOUT_MS)
      }),
    ])
    const at = current?.signedInAt
    return typeof at === 'number' && Number.isFinite(at) ? at : cached
  } catch {
    return cached
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Header sign-in / sign-out control.
 *
 * Unauthenticated → "Sign in" button kicking off the Zitadel OIDC flow.
 * Authenticated   → user dropdown with email + sign-out, plus an "Edit
 * my bio" entry when the caller is linked to a team_member post (resolved
 * via the /api/my-bio/check route), plus the translation-activity
 * indicator (it renders nothing for users with nothing to see) and the
 * notification bell, for every signed-in user (general notices, such as new
 * articles in their language) with review notices added for council and
 * Board members.
 */
export default function AuthButton() {
  const { data: session, status } = useSession()
  const t = useTranslations('Auth')
  const ts = useTranslations('NotificationSettings')
  const locale = useLocale()
  const userKey = session?.user?.email ?? session?.user?.name ?? undefined
  // Null when nobody is signed in.
  const account = status === 'authenticated' ? (userKey ?? '') : null
  const [isOpen, setIsOpen] = useState(false)
  const [hasBioLink, setHasBioLink] = useState(false)
  const [hasReviewAccess, setHasReviewAccess] = useState(false)
  const [isWriter, setIsWriter] = useState(false)
  const signingOut = useRef(false)
  const closeTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const openDropdown = useCallback(() => {
    if (closeTimeout.current) {
      clearTimeout(closeTimeout.current)
      closeTimeout.current = null
    }
    setIsOpen(true)
  }, [])

  const closeDropdown = useCallback(() => {
    setIsOpen(false)
  }, [])

  const scheduleClose = useCallback(() => {
    closeTimeout.current = setTimeout(() => {
      // A native <select> list makes the pointer leave the menu while the
      // reader is still choosing: stay open while focus is inside it.
      if (menuRef.current?.contains(document.activeElement)) return
      setIsOpen(false)
    }, 150)
  }, [])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        setIsOpen((prev) => !prev)
      } else if (e.key === 'Escape') {
        closeDropdown()
      }
    },
    [closeDropdown]
  )

  useEffect(() => {
    return () => {
      if (closeTimeout.current) {
        clearTimeout(closeTimeout.current)
      }
    }
  }, [])

  // Resolve the user's team_member link via the server route once the
  // session is authenticated. The route is cheap (it short-circuits to
  // 200 for anon and for authenticated-but-not-linked users), so a
  // single fire-and-forget request keeps the dropdown decision off the
  // hot path. Another tab can change the account while `status` stays
  // 'authenticated', so the answer is dropped and asked again whenever
  // the user changes; the same goes for the two checks below.
  useEffect(() => {
    if (account === null) return
    const controller = new AbortController()
    fetch('/api/my-bio/check', { signal: controller.signal, cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (controller.signal.aborted) return
        if (body && typeof body === 'object' && 'linked' in body) {
          setHasBioLink(Boolean(body.linked))
        }
      })
      .catch(() => {
        /* aborted or network error — leave hasBioLink as-is */
      })
    return () => {
      controller.abort()
      setHasBioLink(false)
    }
  }, [account])

  // Same fire-and-forget pattern for council/Board review access.
  useEffect(() => {
    if (account === null) return
    const controller = new AbortController()
    fetch('/api/review/me', { signal: controller.signal, cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (controller.signal.aborted) return
        if (body && typeof body === 'object' && 'member' in body) {
          setHasReviewAccess(Boolean(body.member))
        }
      })
      .catch(() => {
        /* aborted or network error — leave hasReviewAccess as-is */
      })
    return () => {
      controller.abort()
      setHasReviewAccess(false)
    }
  }, [account])

  // And for those who may write articles, and so events.
  useEffect(() => {
    if (account === null) return
    const controller = new AbortController()
    fetch('/api/my-articles/check', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (controller.signal.aborted) return
        setIsWriter(body?.writer === true)
      })
      .catch(() => {
        /* aborted or network error — leave isWriter as-is */
      })
    return () => {
      controller.abort()
      setIsWriter(false)
    }
  }, [account])

  // Tell WordPress the language this reader browses in, for notices.
  useEffect(() => {
    if (status !== 'authenticated') return
    void recordBrowsingLanguage(locale, userKey)
  }, [status, locale, userKey])

  if (status === 'loading') {
    return (
      <div className="flex h-9 items-center px-3 text-sm text-gray-500">
        {t('loading')}
      </div>
    )
  }

  if (!session?.user) {
    return (
      <button
        type="button"
        onClick={() => void signIn('zitadel')}
        className="rounded-md px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
      >
        {t('signIn')}
      </button>
    )
  }

  return (
    <div className="flex items-center gap-1">
      <ActivityIndicator />
      <NotificationBell
        userKey={session.user.email ?? session.user.name ?? undefined}
        signedInAt={session.signedInAt}
        review={hasReviewAccess}
        notices
      />
      <div className="relative">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
          aria-label={session.user.name ?? session.user.email ?? undefined}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          onMouseEnter={openDropdown}
          onMouseLeave={scheduleClose}
          onFocus={openDropdown}
          onBlur={scheduleClose}
          onKeyDown={handleKeyDown}
        >
          <UserIcon className="h-5 w-5" />
          <span className="hidden max-w-20 truncate xl:inline">
            {session.user.name ?? session.user.email}
          </span>
          <ChevronDownIcon
            className={clsx(
              'h-3.5 w-3.5 transition-transform',
              isOpen && 'rotate-180'
            )}
          />
        </button>

        {isOpen && (
          <div
            ref={menuRef}
            role="menu"
            // Mouse + focus handlers also live on the trigger button; the
            // menu mirrors them so transitions INTO the menu (cursor OR
            // keyboard) cancel the close-on-leave timer scheduled when the
            // cursor or focus left the button. Without onFocus here,
            // tabbing from the button into a menu item would let the
            // 150ms timer fire and close the menu mid-traversal — React's
            // onFocus bubbles, so item focus reaches us here.
            onMouseEnter={openDropdown}
            onMouseLeave={scheduleClose}
            onFocus={openDropdown}
            onBlur={scheduleClose}
            className="absolute right-0 top-full min-w-44 rounded-md border border-gray-200 bg-white py-1 shadow-lg"
          >
            {session.user.email && (
              <div className="mb-1 border-b border-gray-100 px-4 py-2 text-xs text-gray-500">
                {session.user.email}
              </div>
            )}
            {hasBioLink && (
              <Link
                href="/my-bio"
                role="menuitem"
                onClick={() => setIsOpen(false)}
                className="block px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
              >
                {t('editMyBio')}
              </Link>
            )}
            {isWriter && (
              <>
                <Link
                  href="/my-articles"
                  role="menuitem"
                  onClick={() => setIsOpen(false)}
                  className="block px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
                >
                  {t('myArticles')}
                </Link>
                <Link
                  href="/my-events"
                  role="menuitem"
                  onClick={() => setIsOpen(false)}
                  className="block px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
                >
                  {t('myEvents')}
                </Link>
              </>
            )}
            {hasReviewAccess && (
              <Link
                href="/review"
                role="menuitem"
                onClick={() => setIsOpen(false)}
                className="block px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
              >
                {t('projectReview')}
              </Link>
            )}
            <Link
              href="/notifications/settings"
              role="menuitem"
              onClick={() => setIsOpen(false)}
              className="block px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
            >
              {ts('title')}
            </Link>
            <ReaderLanguageChoice />
            {/*
              Form POST (not next-auth/react's signOut() or next/link or a
              window.location GET) so the request reaches our RP-initiated
              logout route as POST — which clears the Auth.js cookies AND
              303s through Zitadel's /oidc/v1/end_session to terminate the
              upstream SSO session. POST (rather than GET) makes the route
              CSRF-safe: a sign-out endpoint mutates state, and a GET form
              would be triggerable via `<img src>` on any third-party page.
              The browser handles the 303 and follows with GET to Zitadel.
            */}
            <form
              action="/api/auth/zitadel-signout"
              method="POST"
              className="block"
              onSubmit={(e) => {
                // Drop this device's push subscription first (best effort,
                // at most 2 s, the session read included), then POST a fresh form appended to <body>:
                // the menu may unmount during the wait, and submitting a
                // detached form does nothing.
                e.preventDefault()
                if (signingOut.current) return
                signingOut.current = true
                void Promise.race([
                  departingSignedInAt(session.signedInAt).then(
                    removeThisDevice
                  ),
                  new Promise<void>((resolve) => setTimeout(resolve, 2000)),
                ]).finally(() => {
                  const form = document.createElement('form')
                  form.method = 'POST'
                  form.action = '/api/auth/zitadel-signout'
                  form.hidden = true
                  document.body.append(form)
                  form.submit()
                })
              }}
            >
              <button
                type="submit"
                role="menuitem"
                className="block w-full px-4 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-cdcf-navy"
              >
                {t('signOut')}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  )
}
