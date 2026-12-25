import type { Metadata, Viewport } from 'next'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages, setRequestLocale } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { SessionProvider } from 'next-auth/react'
import { Inter, Merriweather, Playfair_Display } from 'next/font/google'
import { auth } from '@/lib/auth'
import { locales } from '@/src/i18n/routing'
import Header from '@/components/Header'
import Footer from '@/components/Footer'
import { LocalizedPathsProvider } from '@/components/LocalizedPaths'
import { getLocalizedPagePaths } from '@/lib/wordpress/api'
import PreviewBanner from '@/components/PreviewBanner'
import { getPreviewTarget } from '@/lib/wordpress/preview'
import '@/css/globals.css'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

const merriweather = Merriweather({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-merriweather',
  display: 'swap',
})

const playfairDisplay = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-playfair-display',
  display: 'swap',
  preload: false,
})

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }))
}

const siteDescription =
  'Nurturing open-source projects that serve the Catholic community worldwide.'

export const metadata: Metadata = {
  // Use `||` (not `??`) so an env var defined-but-empty in CI — e.g. a
  // PR-build workflow that doesn't set NEXT_PUBLIC_SITE_URL — falls
  // through to the production default instead of feeding '' into
  // `new URL()`, which throws ERR_INVALID_URL during page collection
  // and fails the build.
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'
  ),
  title: {
    default: 'Catholic Digital Commons Foundation',
    template: '%s | CDCF',
  },
  description: siteDescription,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180' }],
  },
  openGraph: {
    type: 'website',
    siteName: 'Catholic Digital Commons Foundation',
    title: 'Catholic Digital Commons Foundation',
    description: siteDescription,
    images: [{ url: '/og-image.png', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Catholic Digital Commons Foundation',
    description: siteDescription,
    images: ['/og-image.png'],
  },
  manifest: '/site.webmanifest',
  other: {
    'msapplication-TileColor': '#213463',
  },
}

export const viewport: Viewport = {
  themeColor: '#213463',
}

/**
 * The shell of every page in a language: fonts, session and messages, and
 * the header and footer with their links mapped to this language's URLs.
 */
export default async function LangLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ lang: string }>
}) {
  const { lang } = await params

  if (!(locales as readonly string[]).includes(lang)) {
    notFound()
  }

  setRequestLocale(lang)
  const [messages, session, localizedPaths, preview] = await Promise.all([
    getMessages(),
    auth(),
    getLocalizedPagePaths(lang),
    getPreviewTarget(),
  ])

  return (
    <html
      lang={lang}
      // Lets Next.js switch the CSS smooth scrolling off while it resets the
      // scroll position on navigation (Next.js 16 no longer does by default).
      data-scroll-behavior="smooth"
      className={`${inter.variable} ${merriweather.variable} ${playfairDisplay.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col bg-white font-sans text-gray-900 antialiased">
        <SessionProvider session={session}>
          <NextIntlClientProvider messages={messages}>
            <LocalizedPathsProvider paths={localizedPaths}>
              {preview && <PreviewBanner id={preview.id} slug={preview.slug} />}
              <Header />
              <main className="flex-1">{children}</main>
              <Footer />
            </LocalizedPathsProvider>
          </NextIntlClientProvider>
        </SessionProvider>
      </body>
    </html>
  )
}
