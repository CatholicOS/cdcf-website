'use client'

import { useEffect, useRef, useState } from 'react'
import { scrollAndFlash } from '@/lib/scroll-flash'

/** Whether a click opens the link in another tab or window, or saves it. */
const opensElsewhere = (event: MouseEvent, link: HTMLAnchorElement) =>
  event.ctrlKey ||
  event.metaKey ||
  event.shiftKey ||
  event.altKey ||
  !['', '_self'].includes(link.target)

const named = () => /^#(comment-\d+)$/.exec(window.location.hash)?.[1] ?? null

/**
 * Go to the comment that the address names, on arrival and when a notice is
 * followed on the same page. One that is not there yet is loaded first.
 *
 * @param ready Whether the latest conversation is shown. When loading it
 *              failed, going there waits until that has been tried again.
 */
export function useCommentTarget(
  ready: boolean,
  load: () => Promise<void>,
  onArrival: (found: boolean) => void
) {
  /** A new object each time the address changes on this page. */
  const [followed, setFollowed] = useState<{ id: string | null } | null>(null)
  const done = useRef<{ id: string | null } | null>(undefined)
  const turns = useRef(0)
  /** Whether an address is being followed that is not yet in `followed`. */
  const pending = useRef(false)
  const stop = useRef<() => void>(undefined)

  // On arrival, and after the render that shows what was loaded since.
  useEffect(() => {
    if (!ready || pending.current || done.current === followed) return
    done.current = followed
    const id = followed ? followed.id : named()
    stop.current?.()
    if (!id) return
    const target = document.getElementById(id)
    onArrival(target !== null)
    if (!target) return
    target.focus({ preventScroll: true })
    stop.current = scrollAndFlash(target)
  }, [ready, followed, onArrival])

  useEffect(() => {
    const follow = async () => {
      const turn = ++turns.current
      pending.current = true
      const id = named()
      if (id && !document.getElementById(id)) await load()
      // Meanwhile the reader may have gone on.
      if (turn !== turns.current) return
      pending.current = false
      setFollowed({ id })
    }
    const onHashChange = () => void follow()
    // The browser says nothing when a notice is followed that is open already.
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest('a')
      if (link?.href !== window.location.href || !named()) return
      // `defaultPrevented` says nothing: the website's own links always set it.
      if (!opensElsewhere(event, link)) void follow()
    }
    window.addEventListener('hashchange', onHashChange)
    document.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      document.removeEventListener('click', onClick)
    }
  }, [load])

  useEffect(() => () => stop.current?.(), [])
}
