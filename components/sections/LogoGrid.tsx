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
 * A titled band of organization logos, each with its name underneath and
 * linked to the organization's website when it has one. Used on the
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

        {/* Centered rows, so a handful of logos don't sit flush left. */}
        <div className="mt-12 flex flex-wrap justify-center gap-8">
          {items.map((item) => {
            const className =
              'flex w-40 flex-col items-center gap-3 rounded-lg p-6 text-center transition-shadow hover:shadow-md sm:w-52'
            const content = (
              <>
                {item.image && (
                  <div className="h-20 w-full">
                    <Image
                      src={item.image.sourceUrl}
                      alt={item.image.altText || item.title}
                      width={256}
                      height={128}
                      className="h-full w-full object-contain"
                    />
                  </div>
                )}
                <span className="text-sm font-medium text-gray-700">
                  {item.title}
                </span>
              </>
            )

            return item.url ? (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className={className}
              >
                {content}
              </a>
            ) : (
              <div key={item.id} className={className}>
                {content}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
