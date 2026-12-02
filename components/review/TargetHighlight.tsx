'use client'

import { useEffect } from 'react'
import { useRouter } from '@/src/i18n/navigation'
import {
  REVIEW_TARGET_EVENT,
  type ReviewTargetDetail,
} from '@/lib/review-inbox'
import { SHOW_TAB_EVENT } from './WorkspaceTabs'

const ATTRIBUTE = 'data-target-highlight'
/** Matches the cdcf-target-flash animation in css/globals.css. */
const FLASH_MS = 2600
/** Flash anyway when no scrollend arrives (already in view, or no support). */
const SCROLL_FALLBACK_MS = 900
/** How long to wait for a refreshed workspace to render a new entry. */
const RENDER_WAIT_MS = 10_000

/** The element id a hash names, or null when it names nothing decodable. */
function hashTarget(hash: string): string | null {
  try {
    return decodeURIComponent(hash.replace(/^#/, '')) || null
  } catch {
    // A malformed escape such as #%E0.
    return null
  }
}

/**
 * Brings the entry or section named by the URL hash into view and flashes it
 * once the scroll settles, so a notification lands on what it is about. Runs
 * on load, on hashchange, and when the bell opens a notification for this
 * same workspace (REVIEW_TARGET_EVENT). A bell notification can be about an
 * entry posted after the workspace loaded: then the workspace is refreshed
 * and the target revealed once it renders. A target in a tab that is not
 * showing has its tab opened first (WorkspaceTabs, SHOW_TAB_EVENT).
 */
export function TargetHighlight({ projectId }: { projectId: number }) {
  const router = useRouter()

  useEffect(() => {
    let cleanup: (() => void) | null = null

    const reveal = (hash: string, refreshIfMissing = false) => {
      cleanup?.()
      cleanup = null
      const id = hashTarget(hash)
      if (!id) return
      const target = document.getElementById(id)
      if (!target) {
        if (refreshIfMissing) awaitRender(id)
        return
      }
      const panel = target.closest<HTMLElement>('[role="tabpanel"][hidden]')
      if (panel) {
        // Open the tab, then scroll once its panel is showing.
        const observer = new MutationObserver(() => {
          if (panel.hidden) return
          observer.disconnect()
          cleanup = null
          scrollAndFlash(target)
        })
        observer.observe(panel, {
          attributes: true,
          attributeFilter: ['hidden'],
        })
        cleanup = () => observer.disconnect()
        window.dispatchEvent(
          new CustomEvent<string>(SHOW_TAB_EVENT, { detail: panel.id })
        )
        return
      }
      scrollAndFlash(target)
    }

    const scrollAndFlash = (target: HTMLElement) => {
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

    const awaitRender = (id: string) => {
      const observer = new MutationObserver(() => {
        if (!document.getElementById(id)) return
        stop()
        reveal(`#${id}`)
      })
      const giveUp = window.setTimeout(() => stop(), RENDER_WAIT_MS)
      const stop = () => {
        observer.disconnect()
        window.clearTimeout(giveUp)
      }
      cleanup = stop
      observer.observe(document.body, { childList: true, subtree: true })
      router.refresh()
    }

    const onHashChange = () => reveal(window.location.hash)
    const onTarget = (event: Event) => {
      const { detail } = event as CustomEvent<ReviewTargetDetail>
      if (detail?.projectId === projectId) reveal(detail.hash, true)
    }

    reveal(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener(REVIEW_TARGET_EVENT, onTarget)
    return () => {
      cleanup?.()
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener(REVIEW_TARGET_EVENT, onTarget)
    }
  }, [projectId, router])

  return null
}
