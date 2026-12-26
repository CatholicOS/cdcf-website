'use client'

import { useCallback, useRef, useState } from 'react'
import type { Conversation } from '@/lib/comments'
import { reviewFetch, type ReviewResult } from '@/lib/review-client'

/** The conversation on an article, loaded and changed through /api. */
export function useConversation(postId: number) {
  const [data, setData] = useState<Conversation | null>(null)
  const [failed, setFailed] = useState(false)
  const asked = useRef(0)
  const shown = useRef(0)

  /** Every request answers with the conversation; a late answer never replaces a newer one. */
  const run = useCallback(
    async (
      url: string,
      init?: RequestInit
    ): Promise<ReviewResult<Conversation>> => {
      const number = ++asked.current
      const result = await reviewFetch<Conversation>(url, init)
      if (result.ok && number > shown.current) {
        shown.current = number
        setData(result.data)
        setFailed(false)
      }
      return result
    },
    []
  )

  const load = useCallback(async () => {
    const result = await run(`/api/article-comments/${postId}`)
    // What is already shown stays when loading it again fails.
    if (!result.ok && shown.current === 0) setFailed(true)
  }, [postId, run])

  return { data, failed, load, run }
}
