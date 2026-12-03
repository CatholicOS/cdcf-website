import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { setRequestLocale, getTranslations } from 'next-intl/server'
import { getEvent, getEventPreview } from '@/lib/wordpress/api'
import { activePreviewId } from '@/lib/wordpress/preview'
import { htmlToPlainText } from '@/lib/strip-html'
import { buildEventJsonLd } from '@/lib/events/jsonld'
import type { EventView } from '@/lib/events/model'
import { formatEventWhen } from '@/lib/events/time'
import { Link } from '@/src/i18n/navigation'
import { defaultLocale } from '@/src/i18n/routing'
import EventJsonLd from '@/components/events/EventJsonLd'
import OrganizerList from '@/components/events/OrganizerList'
import PressList from '@/components/events/PressList'
import RegisterButton from '@/components/events/RegisterButton'
import StatusBadge from '@/components/events/StatusBadge'

interface EventPageProps {
  params: Promise<{ lang: string; slug: string }>
}

export const revalidate = 60

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

/** The public URL of an event page, without a prefix for the default locale. */
function eventUrl(lang: string, slug: string): string {
  const prefix = lang === defaultLocale ? '' : `/${lang}`
  return `${SITE_URL.replace(/\/+$/, '')}${prefix}/events/${slug}`
}

/** In preview, the draft (addressed by id); otherwise the published event. */
async function loadEvent(
  lang: string,
  slug: string
): Promise<{ event: EventView | null; previewId: number | null }> {
  const previewId = await activePreviewId('event', slug)
  const event = previewId
    ? await getEventPreview(previewId, lang)
    : await getEvent(slug, lang)
  return { event, previewId }
}

function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames(locale, { type: 'region' }).of(code) || code
  } catch {
    return code
  }
}

export async function generateMetadata({
  params,
}: EventPageProps): Promise<Metadata> {
  const { lang, slug } = await params
  const { event, previewId } = await loadEvent(lang, slug)
  if (!event) return {}

  const text =
    htmlToPlainText(event.excerpt) || htmlToPlainText(event.contentHtml)
  const description = text ? text.slice(0, 160) : undefined
  const image = event.image

  return {
    title: event.title,
    description,
    openGraph: {
      title: event.title,
      description,
      type: 'article',
      ...(image && {
        images: [
          {
            url: image.sourceUrl,
            width: image.mediaDetails?.width,
            height: image.mediaDetails?.height,
            alt: image.altText || event.title,
          },
        ],
      }),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title: event.title,
      description,
      ...(image && { images: [image.sourceUrl] }),
    },
    // A draft has no public URL, so no canonical.
    ...(!previewId && {
      alternates: { canonical: eventUrl(lang, event.slug) },
    }),
  }
}

export default async function EventPage({ params }: EventPageProps) {
  const { lang, slug } = await params
  setRequestLocale(lang)

  const [{ event }, t] = await Promise.all([
    loadEvent(lang, slug),
    getTranslations('events'),
  ])

  if (!event) {
    notFound()
  }

  const now = new Date()
  const jsonLd = buildEventJsonLd(event, {
    locale: lang,
    pageUrl: eventUrl(lang, event.slug),
    siteUrl: SITE_URL,
    now,
  })
  const image = event.image
  // Venue name, street, then postal code, city and region ("00186 Rome, RM",
  // "Denver, CO"), then the localized country.
  const locality = [event.postalCode, event.city].filter(Boolean).join(' ')
  const addressLines: { part: string; text: string }[] = [
    { part: 'venue', text: event.venueName ?? '' },
    { part: 'street', text: event.streetAddress ?? '' },
    {
      part: 'city',
      text: [locality, event.region].filter(Boolean).join(', '),
    },
    {
      part: 'country',
      text: event.country ? countryName(event.country, lang) : '',
    },
  ].filter((line) => line.text !== '')

  return (
    <article>
      <EventJsonLd data={jsonLd} />
      <div className="cdcf-section mx-auto max-w-3xl">
        <StatusBadge event={event} locale={lang} />

        {image && (
          <div className="mt-6 overflow-hidden rounded-lg">
            <Image
              src={image.sourceUrl}
              alt={image.altText || event.title}
              width={image.mediaDetails?.width || 1920}
              height={image.mediaDetails?.height || 1080}
              sizes="(min-width: 768px) 768px, 100vw"
              className="h-auto w-full object-cover"
              priority
            />
          </div>
        )}

        <h1 className="cdcf-heading mt-6 text-3xl sm:text-4xl lg:text-5xl">
          {event.title}
        </h1>

        <p className="mt-4 text-lg font-medium text-cdcf-navy">
          {formatEventWhen(event, lang)}
        </p>

        {event.attendance === 'online' ? (
          <p className="mt-2 text-gray-700">{t('online')}</p>
        ) : (
          <>
            {addressLines.length > 0 && (
              <address className="mt-2 not-italic text-gray-700">
                {addressLines.map(({ part, text }) => (
                  <span
                    key={part}
                    className={part === 'venue' ? 'block font-medium' : 'block'}
                  >
                    {text}
                  </span>
                ))}
              </address>
            )}
            {event.attendance === 'hybrid' && (
              <p className="mt-1 text-sm font-medium text-cdcf-navy">
                {t('alsoOnline')}
              </p>
            )}
          </>
        )}

        {event.series && (
          <p className="mt-4">
            <Link
              href={`/events/series/${event.series.slug}`}
              className="text-cdcf-gold hover:text-cdcf-gold-600 transition-colors"
            >
              {t('partOfSeries', { series: event.series.title })}
            </Link>
          </p>
        )}

        {event.organizers.length > 0 && (
          <div className="mt-8">
            <p className="mb-4 text-gray-700">{t('convenedWith')}</p>
            <OrganizerList organizers={event.organizers} />
          </div>
        )}

        <div className="mt-8 empty:hidden">
          <RegisterButton event={event} now={now} />
        </div>

        <div className="cdcf-divider" />

        {event.contentHtml && (
          <div
            className="prose prose-lg max-w-none cdcf-content"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
            dangerouslySetInnerHTML={{ __html: event.contentHtml }}
          />
        )}

        {event.writeupHtml && (
          <section className="mt-12">
            <h2 className="cdcf-heading text-2xl">{t('whatHappened')}</h2>
            <div
              className="prose prose-lg mt-4 max-w-none cdcf-content"
              // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
              dangerouslySetInnerHTML={{ __html: event.writeupHtml }}
            />
          </section>
        )}

        {event.press.length > 0 && (
          <div className="mt-12">
            <PressList items={event.press} locale={lang} />
          </div>
        )}
      </div>
    </article>
  )
}
