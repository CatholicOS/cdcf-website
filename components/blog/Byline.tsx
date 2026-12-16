import { Fragment } from 'react'
import type { BylinePerson } from '@/lib/blog-list'
import { Link } from '@/src/i18n/navigation'

/**
 * The names of an article's authors, linked to their author pages. On a card,
 * whose title link covers everything, the links sit above it.
 */
export default function Byline({ people }: { people: BylinePerson[] }) {
  return (
    <span>
      {people.map(({ name, href }, index) => (
        <Fragment key={href ?? name}>
          {index > 0 && ', '}
          {href ? (
            <Link
              href={href}
              className="relative z-10 underline-offset-2 hover:text-cdcf-gold hover:underline"
            >
              {name}
            </Link>
          ) : (
            name
          )}
        </Fragment>
      ))}
    </span>
  )
}
