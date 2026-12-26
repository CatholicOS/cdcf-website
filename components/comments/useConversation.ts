'use client'

import { useCallback, useRef, useState } from 'react'
import type { Conversation } from '@/lib/comments'
import { reviewFetch, type ReviewResult } from '@/lib/review-client'

/** The conversation on an article, loaded and changed through /api. */
export function useConversation(postId: number) {
  const [data, setData] = useState<Conversation | null>(null)
  /** Whether what is shown, if anything, could not be brought up to date. */
  const [failed, setFailed] = useState(false)
  const asked = useRef(0)
  const shown = useRef(0)
  const underWay = useRef({ all: 0, changes: 0 })
  /** Whether a change was under way together with another request. */
  const mixed = useRef(false)

  /**
   * Every request answers with the conversation, and a late answer never
   * replaces that of a later request. Which of two made at once WordPress saw
   * first is unknown, so after a change it is then loaded once more.
   */
  const run = useCallback(
    async function ask(
      url: string,
      init?: RequestInit
    ): Promise<ReviewResult<Conversation>> {
      const now = underWay.current
      const change = init ? 1 : 0
      const number = ++asked.current
      now.all++
      now.changes += change
      if (now.all > 1 && now.changes > 0) mixed.current = true
      const result = await reviewFetch<Conversation>(url, init)
      now.all--
      now.changes -= change
      if (result.ok && number > shown.current) {
        shown.current = number
        setData(result.data)
        setFailed(false)
      }
      if (mixed.current && now.all === 0) {
        mixed.current = false
        const latest = await ask(`/api/article-comments/${postId}`)
        if (!latest.ok) setFailed(true)
      }
      return result
    },
    [postId]
  )

  /** What is already shown stays when loading it again fails. */
  const load = useCallback(async () => {
    const result = await run(`/api/article-comments/${postId}`)
    if (!result.ok) setFailed(true)
  }, [postId, run])

  return { data, failed, load, run }
}
