'use client'

import { useEffect } from 'react'
import {
  REVIEW_TARGET_EVENT,
  type ReviewTargetDetail,
} from '@/lib/review-inbox'

const ATTRIBUTE = 'data-target-highlight'
/** Matches the cdcf-target-flash animation in css/globals.css. */
const FLASH_MS = 2600
/** Flash anyway when no scrollend arrives (already in view, or no support). */
const SCROLL_FALLBACK_MS = 900

/**
 * Brings the entry or section named by the URL hash into view and flashes it
 * once the scroll settles, so a notification lands on what it is about. Runs
 * on load, on hashchange, and when the bell opens a notification for this
 * same workspace (REVIEW_TARGET_EVENT).
 */
export function TargetHighlight({ projectId }: { projectId: number }) {
  useEffect(() => {
    let cleanup: (() => void) | null = null

    const reveal = (hash: string) => {
      cleanup?.()
      const id = decodeURIComponent(hash.replace(/^#/, ''))
      const target = id ? document.getElementById(id) : null
      if (!target) return

      let fallback = 0
      let unflash = 0
      const flash = () => {
        window.removeEventListener('scrollend', flash)
        window.clearTimeout(fallback)
        target.removeAttribute(ATTRIBUTE)
        // Restart the animation when the same target is opened again.
        void target.offsetWidth
        target.setAttribute(ATTRIBUTE, '')
        unflash = window.setTimeout(
          () => target.removeAttribute(ATTRIBUTE),
          FLASH_MS
        )
      }
      cleanup = () => {
        window.removeEventListener('scrollend', flash)
        window.clearTimeout(fallback)
        window.clearTimeout(unflash)
        target.removeAttribute(ATTRIBUTE)
      }

      window.addEventListener('scrollend', flash)
      fallback = window.setTimeout(flash, SCROLL_FALLBACK_MS)
      const reduced = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
      ).matches
      target.scrollIntoView({
        block: 'start',
        behavior: reduced ? 'instant' : 'smooth',
      })
    }

    const onHashChange = () => reveal(window.location.hash)
    const onTarget = (event: Event) => {
      const { detail } = event as CustomEvent<ReviewTargetDetail>
      if (detail?.projectId === projectId) reveal(detail.hash)
    }

    reveal(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener(REVIEW_TARGET_EVENT, onTarget)
    return () => {
      cleanup?.()
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener(REVIEW_TARGET_EVENT, onTarget)
    }
  }, [projectId])

  return null
}
