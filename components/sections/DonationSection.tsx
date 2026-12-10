import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'

import { MAX_DONATION_CENTS } from '@/lib/donate/validation'
import type { DonatableProject } from '@/lib/wordpress/api'
import type { WPPage } from '@/lib/wordpress/types'

import DonationForm from './DonationForm'
import DonationStatus from './DonationStatus'
import ManageGivingForm from './ManageGivingForm'

interface DonationSectionProps {
  page: WPPage
  locale: string
  projects: DonatableProject[]
}

/** "10,25,50,100" -> [10, 25, 50, 100], dropping anything Stripe would refuse. */
export function parsePresets(raw: string | null): number[] {
  const presets = (raw ?? '10,25,50,100')
    .split(',')
    .map((part) => Number(part.trim()))
    .filter(
      (value) =>
        Number.isInteger(value) &&
        value > 0 &&
        value * 100 <= MAX_DONATION_CENTS
    )
  return presets.length > 0 ? presets : [10, 25, 50, 100]
}

/**
 * The Donate page body: the form with its tax disclaimer beside the
 * editor's appeal (form first on a phone), or the thank-you copy once
 * Stripe sends the donor back with ?status=success.
 */
export default async function DonationSection({
  page,
  locale,
  projects,
}: DonationSectionProps) {
  const t = await getTranslations('donate')
  const fields = page.donateFields

  // The form comes first in the markup, so on a phone it is the first
  // thing under the hero; on a wide screen it moves to the right column,
  // beside the appeal.
  const form = (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:gap-16">
      <div className="lg:col-start-2 lg:row-start-1">
        <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
          <DonationForm
            locale={locale}
            projects={projects}
            presetAmounts={parsePresets(fields?.donatePresetAmounts ?? null)}
          />
        </div>

        {fields?.donateTaxDisclaimer && (
          <div
            className="prose prose-sm mt-6 text-gray-600"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
            dangerouslySetInnerHTML={{ __html: fields.donateTaxDisclaimer }}
          />
        )}
      </div>

      {fields?.donateAppealBody && (
        <div
          className="prose lg:col-start-1 lg:row-start-1"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS HTML written by the site's editors in WordPress; rendering it is how this headless site works.
          dangerouslySetInnerHTML={{ __html: fields.donateAppealBody }}
        />
      )}
    </div>
  )

  return (
    <section className="cdcf-section">
      {/* The static render shows the form; the browser swaps in the
          thank-you or cancelled state from the query string. */}
      <Suspense fallback={form}>
        <DonationStatus
          thankYouHtml={fields?.donateThankYouBody ?? ''}
          cancelledText={t('cancelled')}
        >
          {form}
        </DonationStatus>
      </Suspense>

      <ManageGivingForm locale={locale} />
    </section>
  )
}
