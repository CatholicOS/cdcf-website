import { tagHref, type BlogTag } from '@/lib/blog-tags'
import { Link } from '@/src/i18n/navigation'

interface TagLinksProps {
  tags: BlogTag[]
  /**
   * The Substack section, shown before the tags. It has no page here, so it
   * is outlined rather than filled, and not a link.
   */
  section?: string | null
}

const pill =
  'inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium'

/**
 * An article's tags, linked to their pages. On a card, whose title link
 * covers everything, the links sit above it.
 */
export default function TagLinks({ tags, section }: TagLinksProps) {
  if (!section && tags.length === 0) return null
  return (
    <ul className="mt-4 flex flex-wrap gap-2">
      {section && (
        <li className={`${pill} border-gray-300 text-gray-600`}>{section}</li>
      )}
      {tags.map(({ slug, name }) => (
        <li key={slug}>
          <Link
            href={tagHref(slug)}
            className={`${pill} relative z-10 border-transparent bg-cdcf-navy/5 text-cdcf-navy transition-colors hover:bg-cdcf-navy hover:text-white`}
          >
            {name}
          </Link>
        </li>
      ))}
    </ul>
  )
}
