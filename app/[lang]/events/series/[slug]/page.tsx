import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { setRequestLocale, getTranslations } from 'next-intl/server'
import { getEventSeries, getEventSeriesPreview } from '@/lib/wordpress/api'
import { activePreviewId } from '@/lib/wordpress/preview'
import { htmlToPlainText } from '@/lib/strip-html'
import type { EventSeriesView } from '@/lib/events/model'
import { defaultLocale } from '@/src/i18n/routing'
import EventsListing from '@/components/events/EventsListing'
import OrganizerList from '@/components/events/OrganizerList'

interface EventSeriesPageProps {
  params: Promise<{ lang: string; slug: string }>
}

export const revalidate = 60

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

/** In preview, the draft (addressed by id); otherwise the published series. */
async function loadSeries(
  lang: string,
  slug: string
): Promise<{ series: EventSeriesView | null; previewId: number | null }> {
  const previewId = await activePreviewId('event_series', slug)
  const series = previewId
    ? await getEventSeriesPreview(previewId, lang)
    : await getEventSeries(slug, lang)
  return { series, previewId }
}

export async function generateMetadata({
  params,
}: EventSeriesPageProps): Promise<Metadata> {
  const { lang, slug } = await params
  const { series, previewId } = await loadSeries(lang, slug)
  if (!series) return {}

  const text =
    htmlToPlainText(series.excerpt) || htmlToPlainText(series.contentHtml)
  const description = text ? text.slice(0, 160) : undefined
  const image = series.image
  const prefix = lang === defaultLocale ? '' : `/${lang}`

  return {
    title: series.title,
    description,
    openGraph: {
      title: series.title,
      description,
      type: 'website',
      ...(image && {
        images: [
          {
            url: image.sourceUrl,
            width: image.mediaDetails?.width,
            height: image.mediaDetails?.height,
            alt: image.altText || series.title,
          },
        ],
      }),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title: series.title,
      description,
      ...(image && { images: [image.sourceUrl] }),
    },
    // A draft has no public URL, so no canonical.
    ...(!previewId && {
      alternates: {
        canonical: `${SITE_URL.replace(/\/+$/, '')}${prefix}/events/series/${series.slug}`,
      },
    }),
  }
}

export default async function EventSeriesPage({
  params,
}: EventSeriesPageProps) {
  const { lang, slug } = await params
  setRequestLocale(lang)

  const [{ series }, t] = await Promise.all([
    loadSeries(lang, slug),
    getTranslations('events'),
  ])

  if (!series) {
    notFound()
  }

  const image = series.image

  return (
    <article>
      <div className="cdcf-section mx-auto max-w-3xl">
        <h1 className="cdcf-heading text-3xl sm:text-4xl lg:text-5xl">
          {series.title}
        </h1>

        {image && (
          <div className="mt-6 overflow-hidden rounded-lg">
            <Image
              src={image.sourceUrl}
              alt={image.altText || series.title}
              width={image.mediaDetails?.width || 1920}
              height={image.mediaDetails?.height || 1080}
              sizes="(min-width: 768px) 768px, 100vw"
              className="h-auto w-full object-cover"
              priority
            />
          </div>
        )}

        {series.contentHtml && (
          <div
            className="prose prose-lg mt-8 max-w-none cdcf-content"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
            dangerouslySetInnerHTML={{ __html: series.contentHtml }}
          />
        )}

        {series.organizers.length > 0 && (
          <div className="mt-8">
            <p className="mb-4 text-gray-700">{t('convenedWith')}</p>
            <OrganizerList organizers={series.organizers} />
          </div>
        )}
      </div>

      {series.events.length > 0 && (
        <section>
          <h2 className="cdcf-heading mx-auto max-w-7xl px-4 text-3xl sm:px-6 lg:px-8">
            {t('seriesEvents')}
          </h2>
          <EventsListing
            events={series.events}
            locale={lang}
            showEmptyNotice={false}
          />
        </section>
      )}
    </article>
  )
}
