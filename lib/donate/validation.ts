// lib/donate/validation.ts

/** Stripe's technical minimum is 50 cents, but a $1 gift nets ~$0.67 after
 *  the 30c fixed fee. The floor also raises the per-attempt cost of card
 *  testing, which is the main abuse vector on a public donation form. */
export const MIN_DONATION_CENTS = 500

/** Stripe's own ceiling for a single USD charge ($999,999.99). There is no
 *  policy cap (the Board lifted the $200 one): the bound only refuses, before
 *  any Stripe call, an amount Stripe would reject anyway. Every gift's
 *  acknowledgment already meets the IRS written-acknowledgment rule for
 *  contributions of $250 or more. */
export const MAX_DONATION_CENTS = 99_999_999

/** The only two intervals a donor can choose. */
export type DonationFrequency = 'once' | 'monthly'

/** The amount, in whole cents, or why it was refused. */
export type AmountValidation =
  | { ok: true; amountCents: number }
  | { ok: false; reason: 'not_an_integer' | 'below_minimum' | 'above_maximum' }

/** The designated project's slug (`null` for the general fund), or a refusal. */
export type ProjectSlugValidation =
  { ok: true; slug: string | null } | { ok: false; reason: 'unknown_project' }

/**
 * Check a donation amount from a request body. Only a JavaScript integer
 * number of cents between the floor and Stripe's ceiling passes; a numeric string is
 * refused, so a hand-written body cannot slip one past the type check.
 */
export function validateAmountCents(value: unknown): AmountValidation {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return { ok: false, reason: 'not_an_integer' }
  }
  if (value < MIN_DONATION_CENTS) {
    return { ok: false, reason: 'below_minimum' }
  }
  if (value > MAX_DONATION_CENTS) {
    return { ok: false, reason: 'above_maximum' }
  }
  return { ok: true, amountCents: value }
}

/** Whether `value` is one of the supported donation frequencies. */
export function isDonationFrequency(
  value: unknown
): value is DonationFrequency {
  return value === 'once' || value === 'monthly'
}

/**
 * Check a project designation against the allowlist of projects that accept
 * donations. An absent or empty designation means the general fund.
 */
export function validateProjectSlug(
  value: unknown,
  allowed: readonly string[]
): ProjectSlugValidation {
  if (value === undefined || value === null || value === '') {
    return { ok: true, slug: null }
  }
  if (typeof value !== 'string' || !allowed.includes(value)) {
    return { ok: false, reason: 'unknown_project' }
  }
  return { ok: true, slug: value }
}

/** From this amount the form recommends a bank payment: its fee is capped
 *  (ACH Direct Debit: 0.8%, at most $5), where a card's grows with the gift. */
export const BANK_NOTE_MIN_CENTS = 25_000

/** From this amount the form also mentions a wire transfer, by email. */
export const WIRE_NOTE_MIN_CENTS = 1_000_000

/** A line of the form's payment-method note (a `donate.*` message key). */
export type BankNoteLine = 'bankNoteOnce' | 'bankNoteMonthly' | 'wireNote'

/**
 * Which note lines the form shows for an amount, in cents. Monthly gifts name
 * only the US bank account: Stripe offers SEPA and other local methods for
 * one-time gifts only, when a donor abroad pays in their own currency.
 */
export function bankNoteLines(
  amountCents: number,
  frequency: DonationFrequency
): BankNoteLine[] {
  if (!(amountCents >= BANK_NOTE_MIN_CENTS)) return []
  const lines: BankNoteLine[] = [
    frequency === 'monthly' ? 'bankNoteMonthly' : 'bankNoteOnce',
  ]
  if (amountCents >= WIRE_NOTE_MIN_CENTS) lines.push('wireNote')
  return lines
}
