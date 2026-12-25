import { useEffect, useRef, type RefObject } from 'react'

/** Whether a click follows a link to another page of the website, in this tab. */
function leavesPage(event: MouseEvent): boolean {
  if (event.button !== 0) return false
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return false
  }
  const link = (event.target as Element | null)?.closest('a')
  // A link in the text being written is not followed.
  if (!link?.href || link.closest('[contenteditable]')) return false
  if (link.target && link.target !== '_self') return false
  return (
    link.origin === window.location.origin &&
    link.pathname + link.search !==
      window.location.pathname + window.location.search
  )
}

/**
 * Keep unsaved changes when the author leaves: by closing, switching app or
 * following a link. `keep` answers whether nothing would be lost; otherwise
 * the author is asked first.
 */
export function useLeaveGuard(keep: RefObject<() => boolean>, ask: string) {
  // The author chose to leave, so the browser need not ask again.
  const leaving = useRef(false)

  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (!keep.current() && !leaving.current) event.preventDefault()
      leaving.current = false
    }
    const hide = () => {
      if (document.visibilityState === 'hidden') keep.current()
    }
    window.addEventListener('beforeunload', leave)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('beforeunload', leave)
      document.removeEventListener('visibilitychange', hide)
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the latest, on purpose
      keep.current()
    }
  }, [keep])

  // A link followed inside the website brings no `beforeunload`.
  useEffect(() => {
    const follow = (event: MouseEvent) => {
      if (!leavesPage(event) || keep.current()) return
      if (window.confirm(ask)) {
        leaving.current = true
      } else {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    // Before the link's own handler.
    document.addEventListener('click', follow, true)
    return () => document.removeEventListener('click', follow, true)
  }, [keep, ask])
}
