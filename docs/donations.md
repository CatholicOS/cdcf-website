# Donations

The `/donate` page takes one-time and monthly gifts through Stripe-hosted
Checkout. Design:
[`superpowers/specs/2026-08-21-donation-page-design.md`](superpowers/specs/2026-08-21-donation-page-design.md).

The design capped gifts at $200, below the IRS $250 written-acknowledgment
threshold. The Board has since lifted that cap. The only upper bound is
Stripe's own ceiling for one USD charge ($999,999.99, `MAX_DONATION_CENTS` in
`lib/donate/validation.ts`), checked before any Stripe call. Every
acknowledgment already carries what the IRS asks of a contemporaneous written
acknowledgment for gifts of $250 or more: the Foundation's name and EIN, the
amount, the date and the statement that no goods or services were provided.
A gift refunded after its acknowledgment was sent leaves that acknowledgment
standing, so tell the donor when you refund a large gift.

## Bank-payment note

From $250 (`BANK_NOTE_MIN_CENTS`), the form recommends paying by **US bank
account** or, for a one-time gift, **SEPA Direct Debit**: their fees are
capped (ACH: 0.8%, at most $5), where a card's grow with the gift. From
$10,000 (`WIRE_NOTE_MIN_CENTS`) it adds that a donor can give by wire,
asking `info@catholicdigitalcommons.org` for the bank details, which are never
on the site or sent automatically. A wire is then recorded as an
[offline gift](#offline-gifts).

## How a gift flows

1. The form (`components/sections/DonationForm.tsx`) posts to
   `POST /api/donate/create-session`, which checks the floor, Stripe's ceiling,
   the frequency and the designation against the live allowlist, then creates a
   Checkout Session and returns its URL.
2. The donor pays on Stripe's page and returns to `/donate?status=success`.
   That redirect only changes what the page shows; nothing is fulfilled on
   it.
3. Stripe calls `POST /api/donate/webhook`. A one-time gift is thanked on
   `checkout.session.completed` once it is paid, or, for a delayed payment
   method that completes checkout unpaid, on
   `checkout.session.async_payment_succeeded`; a monthly gift only on
   `invoice.paid`, which
   covers the first charge and every renewal, so the first one is not thanked
   twice. Only sessions and subscriptions this form created (`frequency`
   metadata of `once` or `monthly`) count.
4. The webhook hands the acknowledgment to WordPress
   (`POST /cdcf/v1/donation-acknowledgment`), which sends it with `wp_mail`,
   once per Stripe event. A failure to send is a non-2xx, so Stripe retries
   for up to three days.
5. A monthly donor can ask for a link to manage their gift with the form
   under the donation form, which posts to `POST /api/donate/portal`. It
   always answers `{ "success": true }`, before
   looking the address up, so neither the answer nor its timing shows who has
   donated.
6. When a monthly gift is cancelled, the webhook hands it to WordPress
   (`POST /cdcf/v1/donation-cancellation`), which mails up to two people:
   - **the donor**, in their language, confirming that the gift will not
     renew (or has stopped) and thanking them. Not sent when the gift ended
     because its payments failed: Stripe already emails the donor about
     those.
   - **the Foundation** (`CDCF_DONATION_NOTIFY_INBOX`), in English: who, how
     much, for what, since when, the last day, and the reason and comment the
     donor chose in the portal, with a link to the subscription.

   A portal cancellation arrives as `customer.subscription.updated` with
   `cancel_at` newly set (flexible billing mode leaves
   `cancel_at_period_end` false). A cancellation made at once, or the end of
   a gift whose retries ran out, arrives as `customer.subscription.deleted`.
   When a scheduled cancellation later takes effect nothing more is sent.

7. The same endpoint sends the Foundation (only) a short notice when a
   monthly gift **starts** (`customer.subscription.created`), is
   **reactivated** (an `updated` event clearing `cancel_at`: the donor
   withdrew a cancellation before its end date), is **paused** or
   **resumed** (`customer.subscription.paused` / `.resumed`). The donor
   already has the acknowledgment, or saw the change confirmed in the
   portal. Routine updates, such as a renewal or a new card, send nothing.

## Reporting

Each gift's metadata carries `project_slug` (the English post's slug, empty
for the general fund), `project_title_en` (its English title at the time of
the gift) and `project_title` (the title in the donor's language, used only
for the email), plus `frequency` and `locale`. Group Dashboard reports by
`project_slug`: Polylang gives each language its own slug, so the English
one is the only key that is the same for every gift to a project.

## Offline gifts

A gift that arrives outside Stripe (a wire transfer, a check, cash) is
recorded in wp-admin under **Offline gifts**, which only administrators can
see. The gifts are never exposed through REST or GraphQL, nor translated by
Polylang. Each entry holds the donor's name, email and postal address, the
amount and date received, the method and its reference (the bank tracking
number or check number), the designation (empty for the general fund; pick
the English project), the receipt language and internal notes, which are
never emailed. The entry is titled automatically ("Donor — date — amount").

To send the receipt, tick **Send receipt on save** and publish (or update) the
gift. The donor gets the same receipt as a Stripe gift, with the legal name,
address, EIN and the "no goods or services" sentence, plus their name and
address, the method and the reference; `CDCF_DONATION_NOTIFY_INBOX` (or the
admin email) gets a Bcc. Once sent, the box unticks itself and the send is
listed under **Receipts sent**, so saving again sends nothing. To resend, tick
the box again (it then reads "Resend receipt on save"). If the email fails, the
box stays ticked and an error says so; saving again retries. A draft is never
receipted (a Private one is).

Offline gifts are not in Stripe, so they are not in the Dashboard reports;
the Offline gifts list is their record.

## Configuration

### Next.js (`.env.local` locally; the Plesk panel for each Node.js app)

In Plesk, add the first three as **secrets**, not plain environment
variables, on both the production and the staging app.

| Variable                    | Purpose                                                                                                                                                                                                                                               |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STRIPE_SECRET_KEY`         | A restricted key (`rk_test_…`, or `rk_live_…` in production) with Checkout Sessions: Write, Customer portal: Write and Customers: Read, nothing else. `sk_test_…` also works locally.                                                                 |
| `STRIPE_WEBHOOK_SECRET`     | The `whsec_…` of the webhook endpoint for this environment (or of `stripe listen` locally).                                                                                                                                                           |
| `CDCF_DONATION_MAIL_SECRET` | Signs the requests to the two WordPress donation endpoints. Must equal the WordPress value. `openssl rand -hex 32`.                                                                                                                                   |
| `NEXT_PUBLIC_SITE_URL`      | Base of the success, cancel and portal return URLs (`http://localhost:3000` locally). Not set in Plesk: the deploy workflow passes it to `npm run build` from the GitHub Actions environment's `vars.NEXT_PUBLIC_SITE_URL`, and the build inlines it. |

The WordPress calls also need `WP_APP_USERNAME` and `WP_APP_PASSWORD` (a
secret) on **both** the production and the staging app; that account needs
`edit_posts`. Give staging its own application password on the same user,
so either can be revoked alone. The REST base is `WP_REST_URL`, or, when it
is unset (as on Plesk), `WP_GRAPHQL_URL` with `/graphql` replaced by
`/wp-json`.

Staging and production share one WordPress backend, so **both frontends use
the same `CDCF_DONATION_MAIL_SECRET`**.

### WordPress (`wp-config.php`)

```php
// Signs the donation mail requests (same value as the Next.js variable).
// Unset or empty: both donation endpoints refuse every request.
define('CDCF_DONATION_MAIL_SECRET', '…');

// Donation acknowledgment email.
define('CDCF_FOUNDATION_EIN', '00-0000000');
define('CDCF_FOUNDATION_ADDRESS', '000 Example St, City, ST 00000, USA');

// Staging shares this backend. Without this, a test-mode Stripe event
// would mail the real donor; with it, test-mode mail is redirected here.
// Unset: test-mode acknowledgments are not sent at all.
define('CDCF_DONATION_TEST_INBOX', 'qa@example.org');

// Who hears when a monthly gift is cancelled, and why. Unset: the site's
// admin email. In test mode the notice goes to the test inbox instead.
define('CDCF_DONATION_NOTIFY_INBOX', 'info@example.org');
```

The local Docker stack defines `CDCF_DONATION_MAIL_SECRET` from `.env`.

### Why the WordPress endpoints are signed

They send email in the Foundation's name, and `edit_posts` alone is held by
every author and contributor. The signature (`X-CDCF-Signature`,
HMAC-SHA256 of the raw body) proves the request came from the Next.js
server. The endpoints also refuse any portal link outside
`https://billing.stripe.com`.

## Local development

1. Put `STRIPE_SECRET_KEY` (from the sandbox you configured, under
   Developers → API keys), `CDCF_DONATION_MAIL_SECRET` and
   `NEXT_PUBLIC_SITE_URL=http://localhost:3000` in `.env.local`, and the same
   `CDCF_DONATION_MAIL_SECRET` in `.env` for the WordPress container.
2. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli), run
   `stripe login` and choose the sandbox.
3. `stripe listen --forward-to localhost:3000/api/donate/webhook` prints a
   `whsec_…`; put it in `.env.local` as `STRIPE_WEBHOOK_SECRET` and restart
   `npm run dev`.
4. `stripe trigger checkout.session.completed` should be answered with `200`.
   For the whole path, make a gift on `/donate` with a
   [test card](https://docs.stripe.com/testing).

## Stripe Dashboard checklist

Do it in test mode first, then again in live mode: the two keep separate
settings.

- [ ] **Nonprofit rate.** Apply for the
      [nonprofit fee discount](https://support.stripe.com/questions/fee-discount-for-nonprofit-organizations)
      with the EIN or the IRS determination letter. It is not applied
      automatically.
- [ ] **Wallets.** Nothing to register: Settings → Payment method domains
      applies only to Elements on our own pages. Hosted Checkout runs on
      Stripe's domain, so Apple Pay and Google Pay appear without it; confirm
      they are enabled under Settings → Payment methods.
- [ ] **Payment methods.** Leave them to Stripe (the session sets no
      `payment_method_types`), and turn on, under Settings → Payments →
      Payment methods: cards, Apple Pay, Google Pay, Link, **ACH Direct
      Debit** and **SEPA Direct Debit** (the low-fee bank payments the form
      recommends), and the local methods donors abroad use (Bancontact, EPS,
      MB WAY, Satispay, BLIK, Pix, Pay by Bank, Canadian pre-authorized
      debits). Keep Klarna off: paying a gift in instalments fits poorly and
      its fees are among the highest. Bank debits clear after a few business
      days; the receipt goes out then (`async_payment_succeeded`).
- [ ] **Adaptive Pricing on.** Settings → Payments → Adaptive Pricing. A
      donor abroad can pay in their own currency, which is also what makes
      the local methods (SEPA, Bancontact…) appear, for one-time gifts only:
      monthly gifts from abroad get cards and wallets. The donor pays Stripe's
      2–4% conversion fee; the Foundation receives the dollar amount. The
      receipt shows the dollars and adds "Amount paid" with what the donor
      paid in their currency (`presentment_details`, sent as `paid_as`).
- [ ] **Radar Lite.** The included plan covers card-testing prevention.
      Custom rules need Radar Plus, so the per-IP limit lives in
      `create-session`. Upgrade only if monitoring shows card testing getting
      through.
- [ ] **Billing mode.** Settings → Billing → Subscriptions and emails →
      Default billing mode: Flexible. The API sets it explicitly; this covers
      anything created in the Dashboard.
- [ ] **Failed renewals.** Revenue recovery: Smart Retries on, and **cancel
      the subscription** once all retries fail. Under Settings → Billing →
      Subscriptions and emails, turn on the emails for failed card payments
      and expiring cards.
- [ ] **Customer Portal.** Settings → Billing → Customer portal: cancellation
      at the end of the period and payment-method updates on; plan switching
      **off** (subscriptions use inline prices, so there is nothing to switch
      to). Set the privacy policy and terms links in Public details.
      Under **Portal link**, activate the login link: emailed portal links
      expire quickly, and with customer login on, an expired one lets the
      donor confirm their email and continue instead of hitting a dead page.
      Without it the links still work, but only until they expire.
      Under **Cancellations**, keep **Cancellation reason** on and replace
      the default reasons, which are written for software subscriptions ("I
      need more features"), with reasons that fit a gift, for example "My
      financial situation changed", "I'd rather give one-time gifts", "I'm
      supporting the Foundation another way" and "Other". The reason reaches
      the Foundation in the cancellation notice. Optionally, under
      **Pause**, turn on **Pause subscriptions** and add durations (say one
      and three months): a donor can then pause instead of cancelling, once
      every 12 months, from the end of the period already paid for. Pausing
      exists only in Stripe's redesigned customer portal.
- [ ] **Stripe's own receipts off.** Settings → Customer emails → Successful
      payments. The Foundation's acknowledgment is the receipt; with both on,
      every donor gets two emails for one gift. Refund emails may stay on.
- [ ] **Branding.** Settings → Branding: logo, icon and colours for the
      Checkout and Portal pages.
- [ ] **Not needed.** Stripe Tax, Invoicing and Managed Payments stay off:
      donations to a 501(c)(3) are not taxable sales.

## Going live

1. **Webhook endpoints.** Register
   `https://catholicdigitalcommons.org/api/donate/webhook` in live mode and
   the staging URL in test mode, each subscribed to
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `invoice.paid`, and `customer.subscription.created`, `.updated`,
   `.deleted`, `.paused` and `.resumed`. Put each signing
   secret in the matching environment's `STRIPE_WEBHOOK_SECRET`.
2. **Content.** Create the `donate` page in each language with the `Donate`
   template, fill its four fields (appeal, preset amounts, tax disclaimer,
   thank-you text), and tick "Accepts Donations" on the
   **English** post of each project that should appear in the picker. The
   flag is read from the English post for every language (a project with no
   English translation uses its own flag).
3. **Deploy** with `gh workflow run deploy.yml -f environment=production`,
   then confirm the WordPress steps ran rather than being skipped:

   ```bash
   gh run view <run-id> --json jobs \
     -q '.jobs[].steps[] | select(.name|test("WP theme|OPcache|plugins")) | "\(.conclusion)\t\(.name)"'
   ```

4. **Verify.** Make a live $5 one-time gift and a live $5 monthly gift.
   Confirm both acknowledgments arrive with the sentence "No goods or
   services were provided in exchange for this contribution.", cancel the
   subscription through the portal link, and refund both in the Dashboard.

## Monitoring

In the Dashboard, filter Payments to `Failed`. A card-testing burst reads as
dozens of declines within minutes, mostly at the same amount, from many
cards and one or few IPs, while successful charges stay flat. Lower the
`create-session` rate limit and, if needed, raise the donation floor for a
while; if bursts keep getting through, move to Radar Plus and add a velocity
rule.
