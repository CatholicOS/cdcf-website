import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { setRequestLocale, getTranslations } from 'next-intl/server'
import {
  getAuthorProfile,
  getPostBySlug,
  getPostPreview,
  getPosts,
  getTranslationOrigin,
  getTranslationOriginPreview,
} from '@/lib/wordpress/api'
import { absoluteUrl, canonicalArticleUrl } from '@/lib/article-address'
import { wpTags } from '@/lib/blog-tags'
import { authorHref } from '@/lib/author-profile'
import { activePreviewId } from '@/lib/wordpress/preview'
import { stripHtml } from '@/lib/strip-html'
import { Link } from '@/src/i18n/navigation'
import ShareButtons from '@/components/blog/ShareButtons'
import TranslationNote from '@/components/blog/TranslationNote'
import SubstackNote from '@/components/blog/SubstackNote'
import TagLinks from '@/components/blog/TagLinks'
import AuthorBio from '@/components/blog/AuthorBio'
import JsonLd from '@/components/JsonLd'
import { decodeUrl } from '@/lib/decode-url'
import { highlightCode } from '@/lib/highlight-code'

interface BlogPostPageProps {
  params: Promise<{ lang: string; slug: string }>
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

export async function generateMetadata({
  params,
}: BlogPostPageProps): Promise<Metadata> {
  const { lang, slug } = await params
  // In preview, describe the draft (addressed by id), like the page body.
  const previewId = await activePreviewId('post', slug)
  const post = previewId
    ? await getPostPreview(previewId)
    : await getPostBySlug(slug, lang)

  if (!post) return {}

  const description = post.excerpt
    ? stripHtml(post.excerpt).slice(0, 160)
    : undefined
  const image = post.featuredImage?.node

  return {
    title: post.title,
    description,
    openGraph: {
      title: post.title,
      description,
      type: 'article',
      ...(image && {
        images: [
          {
            url: decodeUrl(image.sourceUrl),
            width: image.mediaDetails?.width,
            height: image.mediaDetails?.height,
            alt: image.altText || post.title,
          },
        ],
      }),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title: post.title,
      description,
      ...(image && { images: [decodeUrl(image.sourceUrl)] }),
    },
    // A draft has no public URL, so no canonical.
    ...(!previewId && {
      alternates: { canonical: canonicalArticleUrl(post, lang) },
    }),
  }
}

export default async function BlogPostPage({ params }: BlogPostPageProps) {
  const { lang, slug } = await params
  setRequestLocale(lang)

  // In a preview session, render the draft post by id (it may have no usable
  // slug yet); otherwise fall through to the normal published lookup.
  const previewId = await activePreviewId('post', slug)

  const [post, origin, visiblePosts, t] = await Promise.all([
    previewId ? getPostPreview(previewId) : getPostBySlug(slug, lang),
    previewId
      ? getTranslationOriginPreview(previewId)
      : getTranslationOrigin(slug, lang),
    getPosts(lang),
    getTranslations('blog'),
  ])

  if (!post) {
    notFound()
  }

  const dateStr = post.date
    ? new Date(post.date).toLocaleDateString(lang, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null

  const image = post.featuredImage?.node
  const substackUrl = post.postSettings?.substackUrl

  // Tag pages list what the blog shows in this language, so a tag that only
  // a hidden or untranslated article has leads nowhere. Substack is not asked:
  // an article must not wait for it.
  const linkedTags = new Set(
    (visiblePosts ?? []).flatMap((p) =>
      wpTags(p.tags?.nodes).map((tag) => tag.slug)
    )
  )

  // Resolve the (locale-aware) author profile for the byline link + bio card.
  // The nicename is used only to fetch; links use the derived, login-free slug.
  const authorNicename = post.author?.node?.slug
  const authorProfile = authorNicename
    ? await getAuthorProfile(authorNicename, lang)
    : null
  const authorName = authorProfile?.name ?? post.author?.node?.name

  // BlogPosting structured data (https://schema.org/BlogPosting), per Google's
  // Article structured-data technical guidelines.
  // A draft may have no slug yet.
  const articleUrl = canonicalArticleUrl(
    { ...post, slug: post.slug || slug },
    lang
  )
  const articleSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    mainEntityOfPage: { '@type': 'WebPage', '@id': articleUrl },
    headline: post.title.slice(0, 110),
    datePublished: post.date,
    dateModified: post.modified || post.date,
    ...(image && { image: [decodeUrl(image.sourceUrl)] }),
    ...(post.excerpt && { description: stripHtml(post.excerpt).slice(0, 250) }),
    ...(authorName && {
      author: {
        '@type': 'Person',
        name: authorName,
        ...(authorProfile && {
          url: absoluteUrl(lang, `blog/authors/${authorProfile.slug}`),
        }),
      },
    }),
    publisher: {
      '@type': 'Organization',
      name: 'Catholic Digital Commons Foundation',
      logo: { '@type': 'ImageObject', url: `${SITE_URL}/icon-512.png` },
    },
  }

  return (
    <article>
      <JsonLd data={articleSchema} />
      {/* Featured image hero */}
      {image && (
        <div className="relative h-64 w-full sm:h-80 lg:h-96">
          <Image
            src={decodeUrl(image.sourceUrl)}
            alt={image.altText || post.title}
            fill
            className="object-cover"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
        </div>
      )}

      <div className="cdcf-section mx-auto max-w-3xl">
        {/* Back link */}
        <Link
          href="/blog"
          className="inline-flex items-center text-sm text-cdcf-gold hover:text-cdcf-gold-600 transition-colors"
        >
          &larr; {t('backToBlog')}
        </Link>

        {/* Post header */}
        <h1 className="cdcf-heading mt-6 text-3xl sm:text-4xl lg:text-5xl">
          {post.title}
        </h1>

        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-gray-500">
          {dateStr && <time dateTime={post.date}>{dateStr}</time>}
          {authorName && (
            <>
              <span>&middot;</span>
              {authorProfile ? (
                <Link
                  href={authorHref(authorProfile.slug)}
                  className="font-medium text-cdcf-navy transition-colors hover:text-cdcf-gold"
                >
                  {authorName}
                </Link>
              ) : (
                <span>{authorName}</span>
              )}
            </>
          )}
        </div>

        <TagLinks tags={wpTags(post.tags?.nodes)} linked={linkedTags} />

        {origin && (
          <TranslationNote origin={origin} substackUrl={substackUrl} />
        )}
        {!origin && substackUrl && <SubstackNote url={substackUrl} />}

        <div className="cdcf-divider" />

        {/* Post content */}
        {post.content && (
          <div
            className="prose prose-lg max-w-none cdcf-content"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
            dangerouslySetInnerHTML={{ __html: highlightCode(post.content) }}
          />
        )}

        {/* About the author */}
        {authorProfile && <AuthorBio profile={authorProfile} />}

        {/* Share buttons */}
        <ShareButtons title={post.title} />

        <div className="mt-12">
          <h3 className="cdcf-heading text-xl">{t('comments')}</h3>
          <div className="cdcf-divider" />
          <p className="text-gray-500">{t('commentsComingSoon')}</p>
        </div>
      </div>
    </article>
  )
}
