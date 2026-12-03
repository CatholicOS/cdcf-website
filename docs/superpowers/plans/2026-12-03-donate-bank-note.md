# Donation Bank-Payment Note Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The donation form recommends bank payments from $250 and wires from $10,000, and receipts show the amount paid when a donor paid in another currency.

**Architecture:** A pure helper decides which note lines show for an amount and frequency; `DonationForm` renders them with next-intl rich text. The Stripe webhook reads Adaptive Pricing's `presentment_details` (session for one-time, the invoice's PaymentIntent for monthly), formats a `paid_as` string, and WordPress prints it as an "Amount paid" line in the shared receipt body.

**Tech Stack:** Next.js 15 + next-intl + Vitest (happy-dom); WordPress theme PHP + PHPUnit/Brain Monkey; Stripe Node SDK 23.

**Spec:** `docs/superpowers/specs/2026-12-03-donate-bank-note-design.md`

## Global Constraints

- Thresholds: `BANK_NOTE_MIN_CENTS = 25_000`, `WIRE_NOTE_MIN_CENTS = 1_000_000`, in `lib/donate/validation.ts`.
- English copy, verbatim (other locales: faithful translations keeping the same `<b>` and `<email>` tags):
  - `donate.bankNoteOnce`: `Giving $250 or more? At checkout, choose <b>US bank account</b> (from a US bank) or <b>SEPA Direct Debit</b> (in the euro area): bank payments cost far less in fees than cards, so more of your gift goes to our work. They take a few business days to clear, and your receipt follows then.`
  - `donate.bankNoteMonthly`: `Giving $250 or more? At checkout, choose <b>US bank account</b> if you give from a US bank: bank payments cost far less in fees than cards, so more of your gift goes to our work. They take a few business days to clear, and your receipt follows then.`
  - `donate.wireNote`: `You can also give by wire transfer: email <email>info@catholicdigitalcommons.org</email> for our bank details.` (`<email>` renders `<a href="mailto:info@catholicdigitalcommons.org">`).
- Receipt label `amount_paid`: en "Amount paid", it "Importo pagato", es "Importe pagado", fr "Montant payé", pt "Valor pago", de "Gezahlter Betrag". Line placed right after `Amount:`, only when `paid_as` is non-empty.
- `paid_as` only when `presentment_currency` (lowercased) is not `usd`; scaled by Stripe's minor units (its zero-decimal and three-decimal lists, otherwise 2; ISK and UGX are two-decimal), then formatted with `Intl.NumberFormat(locale, { style: 'currency', currency })`, pinning the fraction digits to Stripe's exponent when the amount has a fraction (HUF 200.45 is shown, not rounded). Never scale by Intl's `maximumFractionDigits`, which differs for HUF, ISK, UGX and others.
- Fetching the monthly PaymentIntent is best effort: on error, or after 5 seconds in all (retries included), send the receipt without `paid_as`.
- WordPress arg `paid_as`: `type string`, `sanitize_callback sanitize_text_field`, `default ''`, not required.

## Review Focus

1. Amount field empty, non-numeric, or below the minimum: no note, no crash.
2. Switching frequency while above $250 swaps the note text (once ↔ monthly).
3. A zero-decimal presentment currency (JPY): `presentment_amount 3500` → `¥3,500`, not `¥35`.
4. Presentment currency `USD` in upper case: no `paid_as`.
5. Session without `presentment_details` (Adaptive Pricing off or donor chose USD): payload `paid_as` is `''`.

---

### Task 1: The note in the form

**Files:** Modify `lib/donate/validation.ts`, `components/sections/DonationForm.tsx`, `messages/{en,it,es,fr,pt,de}.json`; Test `lib/donate/validation.test.ts` (or the existing validation test file), `components/sections/DonationForm.test.tsx`.

**Interfaces:** Produces `bankNoteLines(amountCents: number, frequency: DonationFrequency): Array<'bankNoteOnce' | 'bankNoteMonthly' | 'wireNote'>` in `lib/donate/validation.ts`.

- [ ] **Step 1: Failing tests.**
  - `bankNoteLines`: `(24_999,'once')` → `[]`; `(25_000,'once')` → `['bankNoteOnce']`; `(25_000,'monthly')` → `['bankNoteMonthly']`; `(1_000_000,'once')` → `['bankNoteOnce','wireNote']`; `(NaN,'once')` → `[]`.
  - Form (en messages): typing `250` shows text containing `US bank account` and `SEPA Direct Debit`; typing `249` shows neither; at `250` clicking `Monthly` shows `US bank account` but not `SEPA Direct Debit`; typing `10000` shows a link with `href="mailto:info@catholicdigitalcommons.org"`; empty input shows no note. The note container has `aria-live="polite"`.
- [ ] **Step 2:** `npx vitest run lib/donate components/sections/DonationForm.test.tsx` → FAIL.
- [ ] **Step 3:** Implement: constants and `bankNoteLines`; in the form, under the amount label, a `<div aria-live="polite" className="text-sm text-gray-700 space-y-2">` rendering `t.rich(key, { b: (c) => <strong>{c}</strong>, email: (c) => <a href="mailto:info@catholicdigitalcommons.org" className="underline">{c}</a> })` per line (the div always present, empty when no lines); messages in six locales.
- [ ] **Step 4:** Same command → PASS; `npm run lint`, `npm run format:check`.
- [ ] **Step 5:** Commit `feat(donate): recommend bank payments from $250, wires from $10,000`.

### Task 2: Amount paid on the receipt

**Files:** Modify `lib/donate/acknowledgment.ts`, `app/api/donate/webhook/route.ts`, `wordpress/themes/cdcf-headless/functions.php` (route args), `wordpress/themes/cdcf-headless/includes/handlers/donation-acknowledgment.php`; Test `lib/donate/acknowledgment.test.ts`, `app/api/donate/webhook/route.test.ts`, `wordpress/themes/cdcf-headless/tests/DonationReceiptBodyTest.php`, `DonationAcknowledgmentHandlerTest.php`.

**Interfaces:**

- Produces `formatPaidAs(amount: number, currency: string, locale: string): string` in `lib/donate/acknowledgment.ts` ('' when currency is usd, any case).
- `AcknowledgmentInput.paidAs?: string` → `AcknowledgmentPayload.paid_as: string` ('' default).
- PHP: `cdcf_donation_receipt_body()` reads optional `paid_as`; strings gain `amount_paid`.

- [ ] **Step 1: Failing tests.**
  - `formatPaidAs(23000,'eur','en')` → `'€230.00'`; `(3500,'jpy','en')` → `'¥3,500'`; `(25000,'USD','en')` → `''`; `(23000,'eur','it')` → `'230,00 €'`.
  - Payload: `paid_as` passes through; defaults to `''`.
  - Webhook: `checkout.session.completed` with `presentment_details: { presentment_amount: 23000, presentment_currency: 'eur' }`, locale `en` → WordPress payload `paid_as: '€230.00'`; without `presentment_details` → `''`; `invoice.paid` with `invoicePayments.list` resolving to a PaymentIntent carrying EUR presentment → `paid_as: '€230.00'`; `invoicePayments.list` rejecting → receipt still posted with `paid_as: ''`.
  - PHP: `test_amount_paid_line_follows_amount` (`paid_as` `€230.00` → body contains `"Amount: $250.00\nAmount paid: €230.00\n"`), `test_no_amount_paid_line_without_paid_as` (Stripe-shape test still byte-identical), every locale has `amount_paid`; handler test: request `paid_as` reaches the mailed body.
- [ ] **Step 2:** Run vitest for `lib/donate app/api/donate` and `composer test` (theme) → FAIL.
- [ ] **Step 3:** Implement. Monthly lookup: `getStripe().invoicePayments.list({ invoice: invoice.id, expand: ['data.payment.payment_intent'] })`, first entry whose `payment.payment_intent` is an object with `presentment_details`. Add `paid_as` to the route args next to `project_title`, and pass `$request['paid_as']` into the builder.
- [ ] **Step 4:** Both suites PASS; lint and format clean.
- [ ] **Step 5:** Commit `feat(donate): show the amount paid in the donor's currency on receipts`.

### Task 3: Docs

**Files:** Modify `docs/donations.md`.

- [ ] **Step 1:** Replace the "Adaptive Pricing off" checklist item with: on; donors abroad pay a 2–4% conversion fee, the Foundation receives USD, receipts add "Amount paid". Add the payment-method list we keep (cards, Apple Pay, Google Pay, Link, ACH Direct Debit, SEPA Direct Debit, Bancontact, EPS, MB WAY, Satispay, BLIK, Pix, Pay by Bank; Klarna off) and a sentence on the note and its thresholds.
- [ ] **Step 2:** `npm run format:md:check` and `npm run lint:md` pass.
- [ ] **Step 3:** Commit `docs(donations): bank-payment note, Adaptive Pricing on`.
