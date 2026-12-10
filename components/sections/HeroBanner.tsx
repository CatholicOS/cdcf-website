import Image from 'next/image'
import clsx from 'clsx'
import { Link } from '@/src/i18n/navigation'
import type { HeroFields } from '@/lib/wordpress/types'

interface HeroBannerProps {
  hero: HeroFields
  /**
   * A short band for pages whose own content must start on the first
   * screen (the Donate page's form): less padding, a smaller heading and
   * no logo.
   */
  compact?: boolean
}

/** Class sets for the two heights of the band. */
const SIZES = {
  // Tall enough to read as a heading, short enough that the page's own
  // content starts on the first screen.
  full: {
    band: 'py-12 sm:py-16 lg:py-20',
    inner: 'cdcf-section',
    heading: 'text-4xl sm:text-5xl lg:text-6xl',
    subtitle: 'mt-6 text-lg sm:text-xl',
  },
  // cdcf-section's own vertical padding would double the band's.
  compact: {
    band: 'py-8 sm:py-10',
    inner: 'mx-auto max-w-7xl px-4 sm:px-6 lg:px-8',
    heading: 'text-3xl sm:text-4xl',
    subtitle: 'mt-3 text-base sm:text-lg',
  },
}

/**
 * The hero at the top of a page: tagline, subtitle, optional logo and up to
 * two buttons, on a gradient, a solid colour or a darkened image.
 */
export default function HeroBanner({ hero, compact = false }: HeroBannerProps) {
  const bgStyle = hero.heroBgStyle?.[0] || 'gradient'
  const alignment = hero.heroAlignment?.[0] || 'center'

  const alignClass = {
    left: 'text-left items-start',
    center: 'text-center items-center',
    right: 'text-right items-end',
  }[alignment]

  const bgClasses = {
    gradient:
      'bg-gradient-to-br from-cdcf-navy via-cdcf-navy-700 to-cdcf-navy-900',
    solid: '',
    image: 'relative',
  }[bgStyle]

  const size = SIZES[compact ? 'compact' : 'full']

  const textColor =
    bgStyle === 'solid' && hero.heroBgColor === '#ffffff'
      ? 'text-cdcf-navy'
      : 'text-white'

  return (
    <section
      className={clsx('relative overflow-hidden', size.band, bgClasses)}
      style={
        bgStyle === 'solid'
          ? { backgroundColor: hero.heroBgColor || '#213463' }
          : undefined
      }
    >
      {bgStyle === 'image' && hero.heroBackgroundImage && (
        <div className="absolute inset-0">
          <Image
            src={hero.heroBackgroundImage.node.sourceUrl}
            alt={hero.heroBackgroundImage.node.altText || ''}
            fill
            className="object-cover"
            priority
          />
          <div className="absolute inset-0 bg-cdcf-navy/70" />
        </div>
      )}

      <div className={clsx('relative flex flex-col', size.inner, alignClass)}>
        {hero.heroShowLogo && !compact && (
          <Image
            src="/logo.svg"
            alt=""
            width={96}
            height={96}
            className="mb-8 h-20 w-20 sm:h-24 sm:w-24"
            unoptimized
          />
        )}

        {hero.heroTagline && (
          <h1
            className={clsx(
              'font-display font-bold tracking-tight',
              size.heading,
              textColor
            )}
          >
            {hero.heroTagline}
          </h1>
        )}

        {hero.heroSubtitle && (
          <div
            className={clsx(
              'max-w-2xl leading-relaxed',
              size.subtitle,
              textColor === 'text-white' ? 'text-gray-200' : 'text-gray-600'
            )}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
            dangerouslySetInnerHTML={{ __html: hero.heroSubtitle }}
          />
        )}

        <HeroButtons hero={hero} />
      </div>
    </section>
  )
}

/** Up to two calls to action under the hero's text. */
function HeroButtons({ hero }: { hero: HeroFields }) {
  if (!hero.heroPrimaryBtnLabel && !hero.heroSecondaryBtnLabel) return null
  return (
    <div className="mt-8 flex flex-wrap gap-4">
      {hero.heroPrimaryBtnLabel && (
        <Link
          href={hero.heroPrimaryBtnUrl || '#'}
          className="cdcf-btn-primary text-base"
        >
          {hero.heroPrimaryBtnLabel}
        </Link>
      )}
      {hero.heroSecondaryBtnLabel && (
        <Link
          href={hero.heroSecondaryBtnUrl || '#'}
          className="cdcf-btn-secondary border-white text-white hover:bg-white hover:text-cdcf-navy text-base"
        >
          {hero.heroSecondaryBtnLabel}
        </Link>
      )}
    </div>
  )
}
