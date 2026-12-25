'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'

declare global {
  interface Window {
    disqus_config?: () => void
  }
}

interface DisqusCommentsProps {
  slug: string
  title: string
}

const SHORTNAME = process.env.NEXT_PUBLIC_DISQUS_SHORTNAME

/**
 * The comments of an article, by Disqus. It sets cookies of its own, so nothing
 * is loaded from it until the reader asks for the comments.
 */
export default function DisqusComments({ slug, title }: DisqusCommentsProps) {
  const t = useTranslations('blog')
  const containerRef = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (!SHORTNAME || !shown) return
    // The button that had the focus is gone.
    containerRef.current?.focus()

    window.disqus_config = function (this: {
      page: { identifier: string; title: string }
    }) {
      this.page.identifier = slug
      this.page.title = title
    }

    const script = document.createElement('script')
    script.src = `https://${SHORTNAME}.disqus.com/embed.js`
    script.setAttribute('data-timestamp', String(Date.now()))
    script.async = true
    containerRef.current?.appendChild(script)

    return () => {
      // Clean up on unmount
      const disqusThread = document.getElementById('disqus_thread')
      if (disqusThread) disqusThread.innerHTML = ''
    }
  }, [slug, title, shown])

  return (
    <div className="mt-12">
      <h3 className="cdcf-heading text-xl">{t('comments')}</h3>
      <div className="cdcf-divider" />
      {!SHORTNAME ? (
        <p className="text-gray-500">{t('commentsComingSoon')}</p>
      ) : shown ? (
        <div ref={containerRef} tabIndex={-1} className="focus:outline-none">
          <div id="disqus_thread" />
        </div>
      ) : (
        <>
          <p id="comments-notice" className="mb-4 text-sm text-gray-600">
            {t('commentsNotice')}
          </p>
          <button
            type="button"
            onClick={() => setShown(true)}
            aria-describedby="comments-notice"
            className="cdcf-btn-secondary text-sm"
          >
            {t('commentsShow')}
          </button>
        </>
      )}
    </div>
  )
}
