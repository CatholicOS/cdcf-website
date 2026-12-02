import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { setRequestLocale, getTranslations } from 'next-intl/server'
import {
  getAcademicCollaboration,
  getAcademicCollaborationPreview,
} from '@/lib/wordpress/api'
import { activePreviewId } from '@/lib/wordpress/preview'
import { stripHtml } from '@/lib/strip-html'
import { Link } from '@/src/i18n/navigation'
import GovernanceSection from '@/components/sections/GovernanceSection'
import ProjectGrid from '@/components/sections/ProjectGrid'

interface AcademicCollaborationPageProps {
  params: Promise<{ lang: string; slug: string }>
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

export async function generateMetadata({
  params,
}: AcademicCollaborationPageProps): Promise<Metadata> {
  const { lang, slug } = await params
  // In preview, describe the draft (addressed by id), like the page body.
  const previewId = await activePreviewId('acad_collab', slug)
  const collab = previewId
    ? await getAcademicCollaborationPreview(previewId)
    : await getAcademicCollaboration(slug, lang)

  if (!collab) return {}

  const description = collab.collaborationFields.collabDescription
    ? collab.collaborationFields.collabDescription.slice(0, 160)
    : collab.content
      ? stripHtml(collab.content).slice(0, 160)
      : undefined
  const image = collab.featuredImage?.node

  return {
    title: collab.title,
    description,
    openGraph: {
      title: collab.title,
      description,
      type: 'article',
      ...(image && {
        images: [
          {
            url: image.sourceUrl,
            width: image.mediaDetails?.width,
            height: image.mediaDetails?.height,
            alt: image.altText || collab.title,
          },
        ],
      }),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title: collab.title,
      description,
      ...(image && { images: [image.sourceUrl] }),
    },
    // A draft has no public URL, so no canonical.
    ...(!previewId && {
      alternates: {
        canonical: `${SITE_URL}/${lang === 'en' ? '' : `${lang}/`}academic-collaborations/${slug}`,
      },
    }),
  }
}

export default async function AcademicCollaborationPage({
  params,
}: AcademicCollaborationPageProps) {
  const { lang, slug } = await params
  setRequestLocale(lang)

  // In a preview session, render the draft by id (it may have no usable
  // slug yet); otherwise fall through to the normal published lookup.
  const previewId = await activePreviewId('acad_collab', slug)

  const [collab, t] = await Promise.all([
    previewId
      ? getAcademicCollaborationPreview(previewId)
      : getAcademicCollaboration(slug, lang),
    getTranslations('academicCollaborations'),
  ])

  if (!collab) {
    notFound()
  }

  const image = collab.featuredImage?.node
  const fields = collab.collaborationFields

  return (
    <article>
      <div className="cdcf-section mx-auto max-w-3xl">
        {/* University logo */}
        {image && (
          <div className="mt-8 flex justify-center">
            <Image
              src={image.sourceUrl}
              alt={image.altText || collab.title}
              width={image.mediaDetails?.width || 200}
              height={image.mediaDetails?.height || 200}
              className="max-h-28 object-contain"
              priority
            />
          </div>
        )}

        {/* Back link */}
        <Link
          href="/community#academic-collaborations"
          className="inline-flex items-center text-sm text-cdcf-gold hover:text-cdcf-gold-600 transition-colors"
        >
          &larr; {t('backToCommunity')}
        </Link>

        {/* Header */}
        <div className="mt-6">
          <h1 className="cdcf-heading text-3xl sm:text-4xl lg:text-5xl">
            {collab.title}
          </h1>

          {fields.collabDepartment && (
            <span className="mt-2 inline-block rounded-full bg-cdcf-navy/10 px-3 py-1 text-sm font-medium text-cdcf-navy">
              {fields.collabDepartment}
            </span>
          )}

          {fields.collabLocation && (
            <p className="mt-2 flex items-center gap-1 text-sm text-gray-500">
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 20 20"
                fill="currentColor"
                className="h-4 w-4 shrink-0"
              >
                <path
                  fillRule="evenodd"
                  d="M9.69 18.933l.003.001C9.89 19.02 10 19 10 19s.11.02.308-.066l.002-.001.006-.003.018-.008a5.741 5.741 0 00.281-.14c.186-.096.446-.24.757-.433.62-.384 1.445-.966 2.274-1.765C15.302 14.988 17 12.493 17 9A7 7 0 103 9c0 3.492 1.698 5.988 3.355 7.584a13.731 13.731 0 002.273 1.765 11.842 11.842 0 00.976.544l.062.029.018.008.006.003zM10 11.25a2.25 2.25 0 100-4.5 2.25 2.25 0 000 4.5z"
                  clipRule="evenodd"
                />
              </svg>
              {fields.collabLocation}
            </p>
          )}
        </div>

        <div className="cdcf-divider" />

        {/* Body content */}
        {collab.content && (
          <div
            className="prose prose-lg max-w-none cdcf-content"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
            dangerouslySetInnerHTML={{ __html: collab.content }}
          />
        )}

        {/* Website link */}
        {fields.collabWebsiteUrl && (
          <div className="mt-10">
            <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
              {t('website')}
            </h3>
            <a
              href={fields.collabWebsiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-cdcf-navy font-medium hover:text-cdcf-gold transition-colors"
            >
              {fields.collabWebsiteUrl}
              <svg
                aria-hidden="true"
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                />
              </svg>
            </a>
          </div>
        )}
      </div>

      {/* Related projects */}
      {fields.collabProjects?.nodes &&
        fields.collabProjects.nodes.length > 0 && (
          <ProjectGrid
            projects={fields.collabProjects.nodes}
            title={t('relatedProjects')}
          />
        )}

      {/* Governance contacts */}
      {fields.collabGovernance?.nodes &&
        fields.collabGovernance.nodes.length > 0 && (
          <GovernanceSection
            members={fields.collabGovernance.nodes}
            title={t('academicLiaisons')}
            columns={fields.collabGovernance.nodes.length === 1 ? 2 : 3}
          />
        )}
    </article>
  )
}
