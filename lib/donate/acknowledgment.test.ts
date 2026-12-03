// lib/donate/acknowledgment.test.ts
import { describe, expect, it } from 'vitest'

import {
  buildAcknowledgmentPayload,
  formatPaidAs,
  shouldAcknowledge,
} from './acknowledgment'

describe('shouldAcknowledge', () => {
  it('waits when a one-time gift completes checkout but has not cleared', () => {
    // A delayed method (e.g. bank debit) completes checkout as 'unpaid'; the
    // money may never arrive, so no substantiating thank-you yet.
    expect(
      shouldAcknowledge('checkout.session.completed', 'payment', 'unpaid')
    ).toBe(false)
  })

  it('acknowledges a delayed one-time gift once its payment succeeds', () => {
    expect(
      shouldAcknowledge(
        'checkout.session.async_payment_succeeded',
        'payment',
        'paid'
      )
    ).toBe(true)
  })

  it('never acknowledges a subscription on its async checkout event', () => {
    expect(
      shouldAcknowledge(
        'checkout.session.async_payment_succeeded',
        'subscription',
        'paid'
      )
    ).toBe(false)
  })

  it('acknowledges a one-time gift on checkout.session.completed', () => {
    expect(
      shouldAcknowledge('checkout.session.completed', 'payment', 'paid')
    ).toBe(true)
  })

  it('does NOT acknowledge a subscription on checkout.session.completed', () => {
    // invoice.paid fires for the same first charge; acknowledging both
    // double-sends the first thank-you.
    expect(
      shouldAcknowledge('checkout.session.completed', 'subscription')
    ).toBe(false)
  })

  it('acknowledges every invoice.paid, first charge and renewal alike', () => {
    expect(shouldAcknowledge('invoice.paid', null)).toBe(true)
  })

  it('ignores every other event type', () => {
    expect(shouldAcknowledge('payment_intent.succeeded', null)).toBe(false)
    expect(shouldAcknowledge('invoice.payment_failed', null)).toBe(false)
    expect(shouldAcknowledge('customer.subscription.deleted', null)).toBe(false)
  })
})

describe('buildAcknowledgmentPayload', () => {
  const base = {
    eventId: 'evt_123',
    livemode: true,
    email: 'donor@example.org',
    donorName: 'Jane Donor',
    amountCents: 5000,
    frequency: 'once' as const,
    locale: 'it',
    projectTitle: 'BibleGet',
    occurredAt: 1755777600,
    portalUrl: '',
  }

  it('maps every field onto the WordPress request shape', () => {
    expect(buildAcknowledgmentPayload(base)).toEqual({
      event_id: 'evt_123',
      livemode: true,
      email: 'donor@example.org',
      donor_name: 'Jane Donor',
      amount_cents: 5000,
      currency: 'usd',
      frequency: 'once',
      locale: 'it',
      project_title: 'BibleGet',
      occurred_at: 1755777600,
      portal_url: '',
      paid_as: '',
    })
  })

  it('passes the amount paid in another currency through', () => {
    expect(
      buildAcknowledgmentPayload({ ...base, paidAs: '€230.00' }).paid_as
    ).toBe('€230.00')
  })

  it('falls back to English when the locale is absent or unsupported', () => {
    expect(buildAcknowledgmentPayload({ ...base, locale: '' }).locale).toBe(
      'en'
    )
    expect(buildAcknowledgmentPayload({ ...base, locale: 'ja' }).locale).toBe(
      'en'
    )
  })

  it('sends an empty project title for an undesignated gift', () => {
    const payload = buildAcknowledgmentPayload({ ...base, projectTitle: '' })
    expect(payload.project_title).toBe('')
  })

  it('falls back to an empty donor name rather than emitting undefined', () => {
    const payload = buildAcknowledgmentPayload({ ...base, donorName: '' })
    expect(payload.donor_name).toBe('')
  })
})

describe('formatPaidAs', () => {
  it('formats a foreign amount in the donor locale', () => {
    expect(formatPaidAs(23000, 'eur', 'en')).toBe('€230.00')
    expect(formatPaidAs(23000, 'eur', 'it')).toBe('230,00\u00a0€')
  })

  it('reads a zero-decimal currency as whole units', () => {
    expect(formatPaidAs(3500, 'jpy', 'en')).toBe('¥3,500')
  })

  it('says nothing for dollars, in any case', () => {
    expect(formatPaidAs(25000, 'USD', 'en')).toBe('')
    expect(formatPaidAs(25000, 'usd', 'en')).toBe('')
  })

  it("uses Stripe's minor units where they differ from Intl's", () => {
    // Stripe sends HUF and ISK with two decimals; Intl shows none.
    expect(formatPaidAs(9_000_000, 'huf', 'en')).toBe('HUF\u00a090,000')
    expect(formatPaidAs(3_500_000, 'isk', 'en')).toBe('ISK\u00a035,000')
    // UGX too, though Stripe lists it as zero-decimal (a legacy exception).
    expect(formatPaidAs(50_000_000, 'ugx', 'en')).toBe('UGX\u00a0500,000')
    // A fraction Stripe charged is shown, not rounded away.
    expect(formatPaidAs(20_045, 'huf', 'en')).toBe('HUF\u00a0200.45')
    // Three-decimal currencies at Stripe.
    expect(formatPaidAs(77_000, 'kwd', 'en')).toBe('KWD\u00a077.000')
  })

  it('says nothing for an unknown currency code', () => {
    expect(formatPaidAs(100, '', 'en')).toBe('')
  })
})
