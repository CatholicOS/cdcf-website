'use client'

import { useState, useSyncExternalStore } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { absoluteUrl } from '@/lib/article-address'
import { usePathname } from '@/src/i18n/navigation'

interface ShareButtonsProps {
  title: string
  namespace?: 'blog' | 'projects'
}

const BUTTON =
  'rounded-full border border-gray-300 px-4 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100'

const subscribeNoop = () => () => {}
const getCanShare = () => typeof navigator.share === 'function'
const getCanShareServer = () => false

/** Where a page can be shared: plain links, so nothing is loaded from there. */
function shareLinks(title: string, url: string) {
  const [u, t] = [encodeURIComponent(url), encodeURIComponent(title)]
  return [
    ['X / Twitter', `https://x.com/intent/tweet?url=${u}&text=${t}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${u}`],
    ['WhatsApp', `https://wa.me/?text=${t}%20${u}`],
    ['Email', `mailto:?subject=${t}&body=${u}`],
  ]
}

export default function ShareButtons({
  title,
  namespace = 'blog',
}: ShareButtonsProps) {
  const t = useTranslations(namespace)
  // The pathname comes without its language.
  const url = absoluteUrl(useLocale(), usePathname().slice(1))
  const canShare = useSyncExternalStore(
    subscribeNoop,
    getCanShare,
    getCanShareServer
  )
  const [copied, setCopied] = useState<boolean | null>(null)

  async function handleNativeShare() {
    try {
      await navigator.share({ title, url })
    } catch {
      // User cancelled or share failed — no action needed
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      // Not allowed: the address is shown, to be copied by hand.
      setCopied(false)
    }
  }

  return (
    <div className="mt-10">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
        {t('share')}
      </h3>
      <div className="mt-3 flex flex-wrap gap-2">
        {canShare && (
          <button type="button" onClick={handleNativeShare} className={BUTTON}>
            {t('shareNative')}
          </button>
        )}
        <button type="button" onClick={handleCopy} className={BUTTON}>
          {t('copyLink')}
        </button>
        {shareLinks(title, url).map(([name, href]) => (
          <a
            key={name}
            href={href}
            {...(!href.startsWith('mailto:') && {
              target: '_blank',
              rel: 'noopener noreferrer',
            })}
            className={BUTTON}
          >
            {name}
          </a>
        ))}
      </div>
      <p role="status" className="mt-2 break-all text-sm text-gray-600">
        {copied !== null && (copied ? t('linkCopied') : url)}
      </p>
    </div>
  )
}
