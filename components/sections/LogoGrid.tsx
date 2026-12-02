import Image from 'next/image'
import clsx from 'clsx'
import type { WPImage } from '@/lib/wordpress/types'

/** One organization in a logo grid: a sponsor or a partner. */
export interface LogoGridItem {
  /** The post's database id: a stable React key within one grid. */
  id: number
  title: string
  image: WPImage | null
  url: string | null
}

interface LogoGridProps {
  items: LogoGridItem[]
  title?: string
  description?: string
  /** Section background, so adjacent grids can alternate. */
  className?: string
}

/**
 * A titled band of organization logos, each linked to the organization's
 * website when it has one. The name is the logo's alt text and tooltip. Used on the
 * homepage for sponsors and for partners.
 */
export default function LogoGrid({
  items,
  title,
  description,
  className = 'bg-gray-50',
}: LogoGridProps) {
  return (
    <section className={clsx('py-16 sm:py-20', className)}>
      <div className="cdcf-section">
        {(title || description) && (
          <div className="text-center">
            {title && (
              <h2 className="cdcf-heading text-3xl sm:text-4xl">{title}</h2>
            )}
            {description && (
              <p className="mx-auto mt-4 max-w-2xl text-lg text-gray-600">
                {description}
              </p>
            )}
          </div>
        )}

        {/* Centered rows, logos aligned on a common horizontal midline. Each
            logo keeps its own proportions inside the bounds, so a wide
            wordmark and a square crest both read at a useful size. */}
        <div className="mt-12 flex flex-wrap items-center justify-center gap-x-12 gap-y-10">
          {items.map((item) => {
            const className =
              // A white card for every logo: most logo files carry their
              // own white background, which would otherwise show as uneven
              // boxes on a tinted band.
              'flex items-center justify-center rounded-xl bg-white p-4 shadow-sm ring-1 ring-gray-200 transition-shadow hover:shadow-md'
            // The logo carries the name (alt text, plus a hover tooltip);
            // the name is printed only when there is no logo to show.
            const content = item.image ? (
              <Image
                src={item.image.sourceUrl}
                alt={item.image.altText || item.title}
                width={item.image.mediaDetails?.width || 256}
                height={item.image.mediaDetails?.height || 128}
                sizes="(min-width: 640px) 288px, 224px"
                className="h-auto max-h-40 w-auto max-w-56 object-contain sm:max-h-48 sm:max-w-72"
              />
            ) : (
              <span className="text-lg font-medium text-gray-700">
                {item.title}
              </span>
            )

            return item.url ? (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                title={item.title}
                className={className}
              >
                {content}
              </a>
            ) : (
              <div key={item.id} title={item.title} className={className}>
                {content}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
