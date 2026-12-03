# Offline gifts: design

Status: approved approach (option 1), 2026-12-03.

## Why

Gifts that arrive outside Stripe (a wire transfer, a check) get no receipt
today, and WordPress keeps no record of them; Stripe is the only gift ledger.
The first case is a $2,500 wire received on 2026-12-03. A gift over $250
needs a written acknowledgment for the donor's US tax deduction.

## Goals

- An administrator records an offline gift in wp-admin and, in the same
  step, emails the donor a receipt that matches the Stripe acknowledgment.
- The site keeps a searchable list of offline gifts.
- A receipt is never sent twice by accident, but can be resent on purpose.

## Non-goals

- No public form, no frontend, no GraphQL or REST exposure of gift data.
- No totals, exports or year-end statements (the list is enough for now).
- No change to the Stripe flow or its emails, beyond sharing their text.

## Anti-goals

- Donor names, emails and addresses readable by anyone below administrator,
  or through any API.
- A receipt whose legal lines (legal name, address, EIN, the "no goods or
  services" sentence) differ from the Stripe one.

## Approaches considered

1. **A private "Offline gifts" post type in wp-admin (chosen).** One entry
   per gift with ACF fields; a "Send receipt" box on save. Simple, searchable,
   all in WordPress.
2. A custom database table with its own admin screens: tidier at hundreds of
   gifts a year, much more code for no gain now.
3. Stripe invoices marked "paid out of band": one ledger for reports, but a
   Stripe customer per donor, fake invoices in the books, and the receipt
   would still be custom.

## Design

**Post type `offline_gift`:** not public, no REST, no GraphQL, no Polylang
(language-neutral, one post per gift), no `custom-fields` support (so the ACF
REST meta bridge never registers its fields). Shown under the Donations or a
top-level "Offline gifts" menu. Every capability maps to `manage_options`, so
only administrators see or edit it. The title is set automatically from donor
and date (e.g. "Jordan B Colletta — 2026-12-03 — $2,500.00").

**Fields (ACF):**

| Field                | Type              | Notes                                         |
| -------------------- | ----------------- | --------------------------------------------- |
| Donor name           | text              | required                                      |
| Donor email          | email             | required to send a receipt                    |
| Postal address       | textarea          | optional, printed on the receipt              |
| Amount (USD)         | number, 0.01 step | required, > 0                                 |
| Date received        | date picker       | required                                      |
| Method               | select            | wire, check, cash, other                      |
| Reference            | text              | bank tracking number, check number; optional  |
| Designation          | post object       | English `project` posts; empty = general fund |
| Receipt language     | select            | en, it, es, fr, pt, de; default en            |
| Notes                | textarea          | internal, never emailed (e.g. the bank memo)  |
| Send receipt on save | true/false        | unticks itself after sending                  |
| Receipt sent         | read-only display | timestamp(s) and recipient of each send       |

**Receipt:** the Stripe email's text is moved into a shared builder that both
paths call, so the legal lines can't drift. The offline receipt uses the same
subject, intro, Amount, Date (ISO), Frequency ("One-time gift"), Designated
toward (project title in the receipt language via Polylang), and the same
signature block and untranslated substantiation sentence. It adds the donor's
name and postal address, the method, and the reference when given. New
labels (Donor, Address, Method, Reference, method names) in all six languages.

**Sending:** after ACF saves (`acf/save_post`), if "Send receipt on save" is
ticked, the gift is published and has an email: send with `wp_mail` to the
donor, with a copy (Bcc) to `CDCF_DONATION_NOTIFY_INBOX` (or the admin email).
On success, append the send time and address to the log and untick the box.
On failure, leave the box ticked and show an admin error notice. Saving again
without the box ticked sends nothing; ticking it again resends (the log shows
earlier sends, and the box's label says "Resend" once one exists).

## Left to the builder

File layout (follow `includes/events.php`: argument functions plus a
registration file), test structure (PHPUnit + Brain Monkey, like the existing
donation handler tests), and a short `docs/donations.md` section.
