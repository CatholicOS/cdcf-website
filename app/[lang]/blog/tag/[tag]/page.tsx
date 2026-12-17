import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { entriesWithTag, getBlogEntries } from '@/lib/blog-list'
import { decodeTagSlug, tagHref } from '@/lib/blog-tags'
import { canonicalAbsoluteUrl } from '@/lib/canonical'
import { Link } from '@/src/i18n/navigation'
import { defaultLocale } from '@/src/i18n/routing'
import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import BlogFeed from '@/components/sections/BlogFeed'

interface TagPageProps {
  params: Promise<{ lang: string; tag: string }>
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

/**
 * The tag an address names and its articles, null when it has none, and
 * whether WordPress could not be read, when the tag may well have some.
 */
const loadTag = cache(async (lang: string, param: string) => {
  const slug = decodeTagSlug(param)
  if (!slug) return { found: null, unavailable: false }
  const { entries, unavailable } = await getBlogEntries(lang)
  return { found: entriesWithTag(entries, slug), unavailable }
})

export async function generateMetadata({
  params,
}: TagPageProps): Promise<Metadata> {
  const { lang, tag: param } = await params
  const { found, unavailable } = await loadTag(lang, param)
  // A tag not found while WordPress cannot be read may not exist.
  if (!found) return unavailable ? { robots: { index: false } } : {}
  const t = await getTranslations({ locale: lang, namespace: 'blog' })
  const prefix = lang === defaultLocale ? '' : `/${lang}`
  return {
    title: t('taggedWith', { tag: found.tag.name }),
    alternates: {
      canonical: canonicalAbsoluteUrl(
        SITE_URL,
        `${prefix}${tagHref(found.tag.slug)}`
      ),
    },
  }
}

/** Every article with one tag, from WordPress and Substack. */
export default async function TagPage({ params }: TagPageProps) {
  const { lang, tag: param } = await params
  setRequestLocale(lang)

  const { found, unavailable } = await loadTag(lang, param)
  if (!found && !unavailable) notFound()

  const t = await getTranslations('blog')
  if (!found) {
    return (
      <div className="cdcf-section text-center">
        <ArticlesUnavailable message={t('unavailable')} />
      </div>
    )
  }
  return (
    <>
      <div className="cdcf-section -mb-16 pb-0 text-center">
        <h1 className="cdcf-heading text-3xl sm:text-4xl">
          {t('taggedWith', { tag: found.tag.name })}
        </h1>
        {unavailable && <ArticlesUnavailable message={t('unavailable')} />}
      </div>
      <BlogFeed
        entries={found.entries}
        substackLabels={{
          badge: t('substackBadge'),
          language: lang === defaultLocale ? null : t('inEnglish'),
        }}
      />
      <p className="cdcf-section -mt-16 pt-0 text-center text-sm">
        <Link
          href="/blog/all"
          className="font-semibold text-cdcf-navy underline-offset-4 hover:text-cdcf-gold hover:underline"
        >
          {t('allArticles')}
        </Link>
      </p>
    </>
  )
}
