import { useTranslations } from 'next-intl'

/** Credits Substack as the place where an article was first published. */
export default function SubstackNote({ url }: { url: string }) {
  const t = useTranslations('blog')
  return (
    <p className="mt-6 rounded-md border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600">
      {t.rich('publishedOnSubstack', {
        link: (chunks) => (
          <a
            href={url}
            className="font-medium text-cdcf-navy underline underline-offset-2 hover:text-cdcf-gold"
          >
            {chunks}
          </a>
        ),
      })}
    </p>
  )
}
