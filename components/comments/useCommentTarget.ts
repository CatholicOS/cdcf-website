'use client'

import { useEffect, useRef, useState } from 'react'
import { scrollAndFlash } from '@/lib/scroll-flash'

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
  onGone: () => void
) {
  /** A new object each time the address changes on this page. */
  const [followed, setFollowed] = useState<{ id: string | null } | null>(null)
  const done = useRef<{ id: string | null } | null>(undefined)
  const turns = useRef(0)
  const stop = useRef<() => void>(undefined)

  // On arrival, and after the render that shows what was loaded since.
  useEffect(() => {
    if (!ready || done.current === followed) return
    done.current = followed
    const id = followed ? followed.id : named()
    stop.current?.()
    if (!id) return
    const target = document.getElementById(id)
    if (!target) return onGone()
    target.focus({ preventScroll: true })
    stop.current = scrollAndFlash(target)
  }, [ready, followed, onGone])

  useEffect(() => {
    const follow = async () => {
      const turn = ++turns.current
      const id = named()
      if (id && !document.getElementById(id)) await load()
      // Meanwhile the reader may have gone on.
      if (turn === turns.current) setFollowed({ id })
    }
    const onHashChange = () => void follow()
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [load])

  useEffect(() => () => stop.current?.(), [])
}
