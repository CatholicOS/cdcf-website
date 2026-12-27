'use client'

import { useCallback, useRef, useState } from 'react'
import { COMMENT_TIMEOUT_MS, type Conversation } from '@/lib/comments'
import { deadline } from '@/lib/deadline'
import { reviewFetch, type ReviewResult } from '@/lib/review-client'

/**
 * One request for the conversation. It is given up after a while, as others
 * wait for it. An answer that cannot be read is a failure.
 */
async function request(
  url: string,
  init?: RequestInit
): Promise<ReviewResult<Conversation>> {
  const result = await reviewFetch<Conversation | null>(url, {
    ...init,
    signal: deadline(COMMENT_TIMEOUT_MS),
  })
  if (!result.ok) return result
  const { data } = result
  return Array.isArray(data?.comments)
    ? { ok: true, data }
    : { ok: false, status: 0, errorKey: 'generic' }
}

/**
 * The conversation on an article, loaded and changed through /api. Every
 * answer is the whole conversation, so what is shown must be the latest: changes
 * are made one after the other, and loading waits for them. A form in which a
 * change was made is thus never replaced before its answer has come.
 */
export function useConversation(postId: number) {
  const [data, setData] = useState<Conversation | null>(null)
  /** Whether what is shown, if anything, could not be brought up to date. */
  const [failed, setFailed] = useState(false)
  /** How many changes were asked for, and the end of the last of them. */
  const changes = useRef(0)
  const lastChange = useRef<Promise<unknown>>(Promise.resolve())
  /** Whether a change was made that is not shown, as another one followed. */
  const unshown = useRef(false)
  const loads = useRef(0)
  /** The latest load that has been answered. */
  const loaded = useRef(0)

  /** What is already shown stays when loading it again fails. */
  const load = useCallback(async () => {
    const number = ++loads.current
    let before: number
    let result: ReviewResult<Conversation>
    do {
      before = changes.current
      await lastChange.current
      result = await request(`/api/article-comments/${postId}`)
      // It may lack a change asked for meanwhile.
    } while (before !== changes.current)
    if (number < loaded.current) return
    loaded.current = number
    setFailed(!result.ok)
    if (!result.ok) return
    unshown.current = false
    setData(result.data)
  }, [postId])

  /** Make a change once those asked for before have been answered. */
  const inTurn = useCallback(
    <T>(make: (last: () => boolean) => Promise<T>): Promise<T> => {
      const number = ++changes.current
      const last = () => number === changes.current
      const made = lastChange.current.then(async () => {
        const result = await make(last)
        if (last() && unshown.current) void load()
        return result
      })
      lastChange.current = made
      return made
    },
    [load]
  )

  const change = useCallback(
    (url: string, init: RequestInit) =>
      inTurn(async (last) => {
        const result = await request(url, init)
        if (!result.ok) return result
        unshown.current = !last()
        if (last()) {
          setData(result.data)
          setFailed(false)
        }
        return result
      }),
    [inTurn]
  )

  /** Its answer is no conversation: that is to be loaded afterwards. */
  const saveName = useCallback(
    (init: RequestInit) =>
      inTurn(() =>
        reviewFetch<unknown>('/api/me/public-name', {
          ...init,
          signal: deadline(COMMENT_TIMEOUT_MS),
        })
      ),
    [inTurn]
  )

  /** Show it no more, as it was another account's. */
  const forget = useCallback(() => setData(null), [])

  return { data, failed, load, change, saveName, forget }
}
