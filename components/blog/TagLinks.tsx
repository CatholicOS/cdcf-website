import { tagHref, type BlogTag } from '@/lib/blog-tags'
import { Link } from '@/src/i18n/navigation'

interface TagLinksProps {
  tags: BlogTag[]
  /**
   * The Substack section, shown before the tags. It has no page here, so it
   * is outlined rather than filled, and not a link.
   */
  section?: string | null
  /** Slugs of the tags that have a page; all of them when left out. */
  linked?: Set<string>
}

const tagPill = 'border-transparent bg-cdcf-navy/5 text-cdcf-navy'
const pill =
  'block rounded-full border px-2.5 py-0.5 text-xs font-medium'

/**
 * An article's tags, linked to their pages. On a card, whose title link
 * covers everything, the links sit above it.
 */
export default function TagLinks({ tags, section, linked }: TagLinksProps) {
  if (!section && tags.length === 0) return null
  return (
    <ul className="mt-4 flex flex-wrap items-center gap-2">
      {section && (
        <li className={`${pill} border-gray-300 text-gray-600`}>{section}</li>
      )}
      {tags.map(({ slug, name }) => (
        <li key={slug}>
          {!linked || linked.has(slug) ? (
            <Link
              href={tagHref(slug)}
              className={`${pill} ${tagPill} relative z-10 transition-colors hover:bg-cdcf-navy hover:text-white`}
            >
              {name}
            </Link>
          ) : (
            <span className={`${pill} ${tagPill}`}>{name}</span>
          )}
        </li>
      ))}
    </ul>
  )
}
