import Image from 'next/image'
import { Link } from '@/src/i18n/navigation'
import type { EventOrganizer } from '@/lib/events/model'

/**
 * Co-organizers: partners by logo (or name) linked to their website,
 * academic collaborations linked to their page on this site.
 */
export default function OrganizerList({
  organizers,
}: {
  organizers: EventOrganizer[]
}) {
  if (organizers.length === 0) return null
  return (
    <ul className="flex flex-wrap items-center gap-x-8 gap-y-4">
      {organizers.map((o) => (
        <li key={o.kind === 'academic' ? `a:${o.slug}` : `p:${o.name}`}>
          {o.kind === 'academic' ? (
            <Link
              href={`/academic-collaborations/${o.slug}`}
              className="font-medium text-cdcf-navy hover:text-cdcf-gold"
            >
              {o.name}
            </Link>
          ) : (
            <PartnerOrganizer organizer={o} />
          )}
        </li>
      ))}
    </ul>
  )
}

function PartnerOrganizer({
  organizer,
}: {
  organizer: Extract<EventOrganizer, { kind: 'partner' }>
}) {
  const { name, url, logo } = organizer
  const content = logo ? (
    <Image
      src={logo.sourceUrl}
      alt={logo.altText || name}
      title={name}
      width={logo.mediaDetails?.width || 256}
      height={logo.mediaDetails?.height || 128}
      sizes="160px"
      className="h-auto max-h-16 w-auto max-w-40 object-contain"
    />
  ) : (
    <span className="font-medium text-gray-700">{name}</span>
  )
  if (!url) return content
  return (
    <a href={url} target="_blank" rel="noopener" className="block">
      {content}
    </a>
  )
}
