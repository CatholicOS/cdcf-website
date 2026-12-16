import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { entriesWithTag, getBlogEntries } from '@/lib/blog-list'
import { decodeTagSlug, tagHref } from '@/lib/blog-tags'
import { canonicalAbsoluteUrl } from '@/lib/canonical'
import { Link } from '@/src/i18n/navigation'
import { defaultLocale } from '@/src/i18n/routing'
import BlogFeed from '@/components/sections/BlogFeed'

interface TagPageProps {
  params: Promise<{ lang: string; tag: string }>
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

/** The tag an address names and its articles, or null when it has none. */
const loadTag = cache(async (lang: string, param: string) => {
  const slug = decodeTagSlug(param)
  return slug ? entriesWithTag(await getBlogEntries(lang), slug) : null
})

export async function generateMetadata({
  params,
}: TagPageProps): Promise<Metadata> {
  const { lang, tag: param } = await params
  const found = await loadTag(lang, param)
  if (!found) return {}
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

  const found = await loadTag(lang, param)
  if (!found) notFound()

  const t = await getTranslations('blog')
  return (
    <>
      <div className="cdcf-section -mb-16 pb-0 text-center">
        <h1 className="cdcf-heading text-3xl sm:text-4xl">
          {t('taggedWith', { tag: found.tag.name })}
        </h1>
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
