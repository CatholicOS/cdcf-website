/** Bring an element into view and flash it, for links from notifications. */

const ATTRIBUTE = 'data-target-highlight'
/** Matches the cdcf-target-flash animation in css/globals.css. */
const FLASH_MS = 2600
/** Flash anyway when no scrollend arrives (already in view, or no support). */
const SCROLL_FALLBACK_MS = 900

/**
 * Scroll to the target and flash it once the scroll settles.
 *
 * @returns Stops the flash and forgets the target.
 */
export function scrollAndFlash(target: HTMLElement): () => void {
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

  window.addEventListener('scrollend', flash)
  fallback = window.setTimeout(flash, SCROLL_FALLBACK_MS)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  target.scrollIntoView({
    block: 'start',
    behavior: reduced ? 'instant' : 'smooth',
  })

  return () => {
    window.removeEventListener('scrollend', flash)
    window.clearTimeout(fallback)
    window.clearTimeout(unflash)
    target.removeAttribute(ATTRIBUTE)
  }
}
