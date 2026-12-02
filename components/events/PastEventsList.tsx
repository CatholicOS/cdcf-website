'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

const PAGE_SIZE = 12

/**
 * Past event cards, already rendered on the server, shown 12 at a time
 * behind a "Show more past events" button.
 */
export default function PastEventsList({ cards }: { cards: ReactNode[] }) {
  const t = useTranslations('events')
  const [shown, setShown] = useState(PAGE_SIZE)
  return (
    <>
      <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
        {cards.slice(0, shown)}
      </ul>
      {shown < cards.length && (
        <div className="mt-10 text-center">
          <button
            type="button"
            onClick={() => setShown((n) => n + PAGE_SIZE)}
            className="cdcf-btn-secondary"
          >
            {t('showMorePast')}
          </button>
        </div>
      )}
    </>
  )
}
