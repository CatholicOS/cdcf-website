# Donation form: bank-payment note and local-currency receipts

Status: approved 2026-12-03 (small change).

## Why

Card fees on large gifts are significant (about $73 on $2,500), while a bank
payment through Stripe costs far less (ACH Direct Debit: 0.8%, capped at $5)
and still produces the automatic receipt. Donors don't know to pick it.
Stripe's Adaptive Pricing is on, so donors abroad can pay in their own
currency (and with SEPA Direct Debit for euro accounts), but the receipt then
shows only the dollar amount, not what they paid.

## Goals

- Above a threshold, the form tells donors which payment method to choose.
- Very large gifts are told they can wire the money, by asking info@.
- A donor who paid in another currency sees that amount on the receipt too.

## Non-goals

- No change to which payment methods Checkout offers: that is Stripe
  Dashboard configuration (dynamic payment methods), done by the Foundation.
- No bank details on the site or sent automatically.
- No per-country detection: the note names both options and lets the donor
  pick.

## Approaches

Only one fits: a note in the donation form, driven by the amount typed.
Checkout is hosted by Stripe, so nothing can be added to its page; showing
the note at every amount is noise for small gifts.

## Design

**Note (`components/sections/DonationForm.tsx`, all six locales,
`messages/*.json` under `donate`):** shown under the amount field while the
whole-dollar amount is at least **$250** (`BANK_NOTE_MIN_CENTS = 25_000`).

- One-time: _"Giving $250 or more? At checkout, choose **US bank account**
  (from a US bank) or **SEPA Direct Debit** (in the euro area): bank
  payments cost far less in fees than cards, so more of your gift goes to our
  work. They take a few business days to clear, and your receipt follows
  then."_
- Monthly: the same, naming **US bank account** only (Stripe offers only
  cards and wallets for cross-border subscriptions).
- From **$10,000** (`WIRE_NOTE_MIN_CENTS = 1_000_000`), a second line, both
  frequencies: _"You can also give by wire transfer: email
  `info@catholicdigitalcommons.org` for our bank details."_ The address is a
  `mailto:` link.
- The note is informational: it never blocks or changes the submission, and
  is announced politely to screen readers (`aria-live="polite"`).

**Receipt amount paid (webhook → WordPress):**

- `app/api/donate/webhook/route.ts`: for a one-time gift, read
  `session.presentment_details`; for a monthly gift, read the paid invoice's
  PaymentIntent `presentment_details` (via the invoice payments list, best
  effort: a failure logs and sends the receipt without it, like the portal
  link). When `presentment_currency` is not `usd`, format the amount in the
  donor's locale and send it as `paid_as` (e.g. `230,00 €`). Scale the
  amount by **Stripe's** minor units (zero-decimal and three-decimal lists,
  otherwise two; ISK and UGX stay two-decimal), not by the currency's display
  precision; `Intl.NumberFormat` only formats the result, keeping any
  fraction Stripe charged. The monthly lookup gives up after 5 seconds in
  all, retries included.
- WordPress: `/donation-acknowledgment` accepts optional `paid_as`
  (`sanitize_text_field`, default ''); `cdcf_donation_receipt_body()` adds,
  right after Amount, `Amount paid: <paid_as>` when it is non-empty. Labels:
  en "Amount paid", it "Importo pagato", es "Importe pagado", fr "Montant
  payé", pt "Valor pago", de "Gezahlter Betrag".

**Docs:** `docs/donations.md`: Adaptive Pricing is on (replace the "off"
checklist item: donors abroad pay a 2–4% conversion fee, the Foundation
receives USD, receipts show both amounts); the payment-method list we keep;
the note.

## Left to the builder

Exact markup and styling of the note (match the form's small-text style);
test structure (Vitest for the form and webhook, PHPUnit for the receipt).
