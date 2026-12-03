// lib/donate/acknowledgment.ts
import type { DonationFrequency } from './validation'

/** Locales the acknowledgment email has copy for. Mirrors
 *  src/i18n/routing.ts; anything else falls back to English. */
const SUPPORTED_LOCALES = ['en', 'it', 'es', 'fr', 'pt', 'de'] as const

/** What the webhook handler knows about a gift, in its own camelCase. */
export interface AcknowledgmentInput {
  eventId: string
  livemode: boolean
  email: string
  donorName: string
  amountCents: number
  frequency: DonationFrequency
  locale: string
  projectTitle: string
  occurredAt: number
  portalUrl: string
  /** What the donor paid in their own currency (see formatPaidAs), or ''. */
  paidAs?: string
}

/** The body POSTed to WordPress `cdcf/v1/donation-acknowledgment`. */
export interface AcknowledgmentPayload {
  event_id: string
  livemode: boolean
  email: string
  donor_name: string
  amount_cents: number
  currency: string
  frequency: DonationFrequency
  locale: string
  project_title: string
  occurred_at: number
  portal_url: string
  paid_as: string
}

/**
 * Subscription mode fires BOTH checkout.session.completed and invoice.paid
 * for the first payment. Acknowledging on invoice.paid alone covers the
 * first charge and every renewal through one code path, with no duplicate.
 *
 * A one-time gift is thanked once its money has cleared: on
 * checkout.session.completed when the session is already `paid` (cards and
 * wallets), otherwise on checkout.session.async_payment_succeeded (delayed
 * methods such as bank debits, which complete checkout as `unpaid`).
 */
export function shouldAcknowledge(
  eventType: string,
  checkoutMode: 'payment' | 'subscription' | null,
  paymentStatus: string | null = null
): boolean {
  if (eventType === 'checkout.session.completed') {
    return checkoutMode === 'payment' && paymentStatus === 'paid'
  }
  if (eventType === 'checkout.session.async_payment_succeeded') {
    return checkoutMode === 'payment'
  }
  return eventType === 'invoice.paid'
}

/**
 * Map a gift onto the WordPress request shape, falling back to English for an
 * unsupported locale and to empty strings for missing optional fields.
 */
export function buildAcknowledgmentPayload(
  input: AcknowledgmentInput
): AcknowledgmentPayload {
  const locale = (SUPPORTED_LOCALES as readonly string[]).includes(input.locale)
    ? input.locale
    : 'en'

  return {
    event_id: input.eventId,
    livemode: input.livemode,
    email: input.email,
    donor_name: input.donorName || '',
    amount_cents: input.amountCents,
    currency: 'usd',
    frequency: input.frequency,
    locale,
    project_title: input.projectTitle || '',
    occurred_at: input.occurredAt,
    portal_url: input.portalUrl || '',
    paid_as: input.paidAs ?? '',
  }
}

/** Currencies Stripe counts in whole units (no minor unit). Not ISK or UGX:
 *  Stripe still sends those with two decimals, for backward compatibility. */
const STRIPE_ZERO_DECIMAL = new Set(
  'BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF VND VUV XAF XOF XPF'.split(' ')
)

/** Currencies Stripe counts in thousandths. */
const STRIPE_THREE_DECIMAL = new Set('BHD JOD KWD OMR TND'.split(' '))

/**
 * How many decimals Stripe's amounts carry for a currency. This is Stripe's
 * convention, not ISO's or Intl's: Stripe sends HUF and ISK, for instance,
 * with two decimals, where Intl shows none.
 */
function stripeMinorUnits(code: string): number {
  if (STRIPE_ZERO_DECIMAL.has(code)) return 0
  if (STRIPE_THREE_DECIMAL.has(code)) return 3
  return 2
}

/**
 * The amount a donor paid in their own currency, formatted for their
 * receipt (e.g. "€230.00"), when Stripe's Adaptive Pricing charged them in
 * something other than dollars; '' for dollars or an unusable currency.
 * `amount` is in Stripe's minor units for the currency (see
 * stripeMinorUnits); Intl only formats the result.
 */
export function formatPaidAs(
  amount: number,
  currency: string,
  locale: string
): string {
  const code = currency.toUpperCase()
  if (code === '' || code === 'USD' || !Number.isFinite(amount)) return ''
  try {
    const exponent = stripeMinorUnits(code)
    // Intl's own digits suit whole amounts (HUF 90,000, KWD 77.000); a
    // fraction Stripe charged (HUF 200.45) is shown in full, not rounded.
    const digits =
      amount % 10 ** exponent === 0
        ? {}
        : { minimumFractionDigits: exponent, maximumFractionDigits: exponent }
    const format = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      ...digits,
    })
    return format.format(amount / 10 ** exponent)
  } catch {
    return ''
  }
}
