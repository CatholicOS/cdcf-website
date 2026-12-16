import Image from 'next/image'
import { decodeUrl } from '@/lib/decode-url'
import { Link } from '@/src/i18n/navigation'
import type { WPPost } from '@/lib/wordpress/types'
import { entryDate, type FeedEntry } from '@/lib/blog-list'
import type { SubstackPost } from '@/lib/substack'

/** Labels for Substack cards, translated by the caller. */
export interface SubstackLabels {
  /** The source badge ("Substack"). */
  badge: string
  /** "In English", on a non-English page; null on English pages. */
  language: string | null
}

interface BlogFeedProps {
  posts?: WPPost[]
  title?: string
  /**
   * WordPress articles and Substack posts together (`getBlogEntries`); when
   * given, shown instead of `posts`.
   */
  entries?: FeedEntry[]
  substackLabels?: SubstackLabels
}

/** A short date by UTC day, the same way for both kinds of card. */
function shortDate(entry: FeedEntry): string | null {
  return (
    entryDate(entry)?.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }) ?? null
  )
}

/**
 * A Substack post: the same card as an article, with a source badge, linking
 * out to Substack where the full text lives. The subtitle comes from another
 * site, so it is rendered as text.
 */
function SubstackCard({
  post,
  labels,
}: {
  post: SubstackPost
  labels: SubstackLabels
}) {
  const dateStr = shortDate({ kind: 'substack', post })
  // Tells screen readers to read the English text as English.
  const lang = labels.language ? 'en' : undefined
  return (
    <article className="cdcf-card group relative flex flex-col overflow-hidden p-0 cursor-pointer">
      {post.image && (
        <div className="aspect-video overflow-hidden">
          <Image
            src={post.image}
            alt=""
            width={800}
            height={450}
            className="h-full w-full object-cover transition-transform group-hover:scale-105"
          />
        </div>
      )}

      <div className="flex flex-1 flex-col p-6">
        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
          {dateStr && <time dateTime={post.date}>{dateStr}</time>}
          {post.author && (
            <>
              <span>&middot;</span>
              <span>{post.author}</span>
            </>
          )}
          {labels.language && (
            <>
              <span>&middot;</span>
              <span>{labels.language}</span>
            </>
          )}
          {/* Last, so date and author line up with the WordPress cards. */}
          <span className="rounded-full bg-cdcf-gold/15 px-2.5 py-0.5 font-medium text-cdcf-navy">
            {labels.badge}
          </span>
        </div>

        <h3 className="mt-2 font-serif text-lg font-bold text-cdcf-navy transition-colors group-hover:text-cdcf-gold">
          <a
            href={post.url}
            lang={lang}
            className="after:absolute after:inset-0"
          >
            {post.title}
            <span aria-hidden="true"> ↗</span>
          </a>
        </h3>

        {post.excerpt && (
          <p
            lang={lang}
            className="mt-2 flex-1 text-sm leading-relaxed text-gray-600"
          >
            {post.excerpt}
          </p>
        )}

        {/* The Substack section, as a tag like the articles' own. */}
        {post.section && (
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="rounded-full bg-cdcf-navy/5 px-2.5 py-0.5 text-xs font-medium text-cdcf-navy">
              {post.section}
            </span>
          </div>
        )}
      </div>
    </article>
  )
}

export default function BlogFeed({
  posts = [],
  title,
  entries,
  substackLabels = { badge: 'Substack', language: null },
}: BlogFeedProps) {
  const list: FeedEntry[] =
    entries ?? posts.map((post) => ({ kind: 'wp' as const, post }))
  return (
    <section className="py-16 sm:py-20">
      <div className="cdcf-section">
        {title && (
          <div className="text-center">
            <h2 className="cdcf-heading text-3xl sm:text-4xl">{title}</h2>
          </div>
        )}

        <div className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((entry) => {
            if (entry.kind === 'substack') {
              return (
                <SubstackCard
                  key={entry.post.url}
                  post={entry.post}
                  labels={substackLabels}
                />
              )
            }
            const post = entry.post
            const dateStr = shortDate(entry)

            return (
              <article
                key={post.slug}
                className="cdcf-card group relative flex flex-col overflow-hidden p-0 cursor-pointer"
              >
                {post.featuredImage?.node && (
                  <div className="aspect-video overflow-hidden">
                    <Image
                      src={decodeUrl(post.featuredImage.node.sourceUrl)}
                      alt={post.featuredImage.node.altText || post.title}
                      width={800}
                      height={450}
                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                    />
                  </div>
                )}

                <div className="flex flex-1 flex-col p-6">
                  <div className="flex items-center gap-3 text-xs text-gray-500">
                    {dateStr && <time>{dateStr}</time>}
                    {post.author?.node?.name && (
                      <>
                        <span>&middot;</span>
                        <span>{post.author.node.name}</span>
                      </>
                    )}
                  </div>

                  <h3 className="mt-2 font-serif text-lg font-bold text-cdcf-navy transition-colors group-hover:text-cdcf-gold">
                    <Link
                      href={`/blog/${post.slug}`}
                      className="after:absolute after:inset-0"
                    >
                      {post.title}
                    </Link>
                  </h3>

                  {post.excerpt && (
                    <div
                      className="cdcf-content mt-2 flex-1 text-sm leading-relaxed text-gray-600"
                      // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
                      dangerouslySetInnerHTML={{ __html: post.excerpt }}
                    />
                  )}

                  {post.tags?.nodes?.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {post.tags.nodes.map((tag) => (
                        <span
                          key={tag.name}
                          className="rounded-full bg-cdcf-navy/5 px-2.5 py-0.5 text-xs font-medium text-cdcf-navy"
                        >
                          {tag.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}
