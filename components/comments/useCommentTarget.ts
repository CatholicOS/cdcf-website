'use client'

import { useEffect, useRef, useState } from 'react'
import { scrollAndFlash } from '@/lib/scroll-flash'

const named = () => /^#(comment-\d+)$/.exec(window.location.hash)?.[1] ?? null

/**
 * Go to the comment that the address names, on arrival and when a notice is
 * followed on the same page. One that is not there yet is loaded first.
 */
export function useCommentTarget(
  ready: boolean,
  load: () => Promise<void>,
  onGone: () => void
) {
  /** A new object each time a notice is followed on this page. */
  const [followed, setFollowed] = useState<{ id: string } | null>(null)
  const stop = useRef<() => void>(undefined)

  // On arrival, and after the render that shows what was loaded since.
  useEffect(() => {
    const id = ready ? (followed?.id ?? named()) : null
    if (!id) return
    const target = document.getElementById(id)
    stop.current?.()
    if (!target) return onGone()
    target.focus({ preventScroll: true })
    stop.current = scrollAndFlash(target)
  }, [ready, followed, onGone])

  useEffect(() => {
    const follow = async () => {
      const id = named()
      if (!id) return
      if (!document.getElementById(id)) await load()
      setFollowed({ id })
    }
    const onHashChange = () => void follow()
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [load])

  useEffect(() => () => stop.current?.(), [])
}
