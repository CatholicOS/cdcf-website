# Phone notifications: design

Status: draft, 2026-12-03. Approach chosen: WordPress sends (option 1).

## Why

A council member gets lost in the review emails and acts late. A
notification on the phone, which arrives on its own without the site being
open, gets attention sooner. The emails stay: they are the record.

Later, anyone who installs the app, signed in or not, should be able to
get public updates (new events, blog posts, accepted projects). That is
Part 2, outlined at the end and designed separately; Part 1 builds the
groundwork it will reuse.

## Part 1: council review notifications

### Goals

- A council or Board member who turns notifications on for a device gets a
  notification there for each key review event, in their language, and
  tapping it opens that project's review workspace.
- Turning it on or off is per device, from the header bell, in a tap.
- Works in the installed app and in mobile and desktop browsers that
  support Web Push.

### Non-goals

- No change to the emails, the bell, the inbox or which events they cover.
- No notification for votes, review edits, discussion or attachments (bell
  only, as today).
- No offline use: the background script handles notifications only and
  never caches pages.
- Part 2 (public updates) is not built here.

### Anti-goals

- Review content on a lock screen. A notification carries the event and
  the project title only, the same as an email subject.
- A notification reaching someone who is no longer a member, or a device
  someone else now uses after sign-out.
- A failed notification delaying or failing the email, the request that
  recorded the event, or other recipients.
- An outside notification service or tracking script (see Approaches).

### Constraints

- iPhone and iPad (iOS/iPadOS 16.4+) deliver Web Push only to a site added
  to the Home Screen; Android and desktop browsers also do in the browser.
- The site's own VAPID key pair signs every notification. The private key
  lives only in WordPress (`wp-config.php` constants), never in Git or the
  frontend.
- PHP needs `openssl`, `curl`, `mbstring` and one of `gmp` or `bcmath` for
  `minishlink/web-push`. Verified 2026-12-03: every
  PHP on the production server (8.3, 8.4, 8.5) has all five; queued jobs
  run on the `cms` site's PHP too, since the queue worker drives them
  through `POST /cdcf/v1/process-queue`.
- Async work goes through the Redis queue (`cdcf_review_email` style job),
  inline when the queue plugin is inactive; never WP-Cron.
- REST calls from the frontend authenticate with the user's Zitadel bearer
  token, like the `/review/*` routes.
- Six languages; the member's language is their WordPress locale, as for
  member emails (`cdcf_review_user_language`).

### Approaches

1. **WordPress sends (chosen).** The job that queues each member email also
   sends the push, with `minishlink/web-push` bundled in the theme. One
   place decides recipients and language for both; reuses the queue and
   its retries; no outside service. Cost: the theme's first runtime PHP
   library (the deploy already bundles one for `cdcf-mcp`) and a PHP
   extension requirement.
2. WordPress decides, Next.js sends (`web-push` npm) over a signed call.
   No PHP library, but two systems per notification, a new shared secret,
   and sends fail while the frontend is down. Fallback if the extension is
   missing and cannot be added.
3. A hosted service (OneSignal, Firebase). Least code, but a third-party
   script on every page and subscriber data held elsewhere, at odds with
   the draft privacy policy. Rejected.

### Design

**Events and recipients.** Exactly those that get a member email today
(`cdcf_review_member_email_recipients`): a new submission or referral, a
submitter's answer, a decision and an administrator override to every
member except the one who acted; a reply to the author of the review it
answers. Backfilled events (the migration's `backfill` flag) send nothing.
Membership is re-checked when the notification is sent
(`cdcf_review_can($uid, 'view')`).

**Content.** Title: a short label per event type and language (e.g. "New
submission", "Decision recorded", "New reply to your review"); body: the
project title (raw, as in emails). Data: the workspace URL in the member's
language with the event fragment (`cdcf_review_workspace_url` +
`cdcf_review_event_fragment`). Tag `review-{project_id}`, so a newer
notification about the same project replaces the older one. Labels live
beside the member email strings, in all six languages.

**Subscriptions.** A table `{prefix}cdcf_push_subscriptions`: id, user_id
(null reserved for Part 2), endpoint, endpoint hash (unique), p256dh and
auth keys, language, created, refreshed and last-success times,
consecutive failures.
Created by the same migration mechanism as the review tables (its own
version option). One row per device (endpoint): the same device
subscribing again, by anyone, replaces its row, so a different person
signing in on a shared device takes it over.

_Keeping subscriptions current (builder's call, recorded here):_ while a
member is signed in with the switch on, the page re-saves this device's
subscription once a day, which refreshes its owner and its `refreshed_at`
time. A subscription not refreshed for 60 days is skipped and deleted by the
next send that reaches it (no scheduled cleanup: WP-Cron is not used), so a device whose session
simply expired, or that was wiped, stops receiving within two months even
without a sign-out. Sign-out still removes it at once.

**REST (`cdcf/v1`).**

- `GET /push/key`: the public VAPID key (public, cacheable).
- `POST /push/subscriptions`: save the caller's device (`endpoint`, `keys`,
  `lang`). Signed-in council or Board members only in Part 1. Endpoint
  must be `https`.
- `DELETE /push/subscriptions`: remove the caller's subscription for an
  `endpoint` (only their own).

Sanitization declared in the route args, per the repo convention.

**Sending.** `cdcf_review_email_members_on_event` gains a push step per
recipient, after the email is queued and independent of it: a new queue
job (`cdcf_review_push`, payload user id and event id only) or inline when
there is no queue. The job loads that user's subscriptions, renders the
payload in their language and sends to each. A `404`/`410` from the push
service deletes that subscription; other failures increment its failure
count (deleted after 5 in a row) and are logged without the endpoint. The
job is not retried, so one failing device never re-sends to the others.
Every error is caught: the email and the request are unaffected.

**Frontend.**

- `public/sw.js`, registered at scope `/`: a `push` handler that shows the
  notification, and a `notificationclick` handler that focuses an open
  window or opens the URL, same-origin only. No `fetch` handler.
- `app/api/push/*` route handlers forward to WordPress with the bearer
  token, like `app/api/review/*`.
- In the bell's dropdown, a "Phone notifications" switch for this device:
  - On: asks permission, subscribes with the public key, saves it.
  - Off: unsubscribes and deletes it.
  - Not supported here: a hint (on iPhone, "Add to Home Screen first").
  - Blocked: a hint on re-enabling it in the browser's site settings.
- Signing out removes this device's subscription first (best effort), so a
  shared device stops receiving; the takeover and 60-day expiry above cover
  the cases where sign-out never happens.

**Docs.** `AGENTS.md` (REST table, the push section), `docs/` page on
setup (generating the VAPID keys, the constants, testing), and a line for
the privacy policy draft: a device's push address is stored to send review
notifications and deleted on sign-out or when the device turns them off.

### Left to the builder

File layout (follow `includes/review/`), the exact switch UI inside the
bell, notification icon and badge (the 192px icon), test structure
(PHPUnit with Brain Monkey for WordPress, Vitest for the frontend and the
service worker logic).

## Part 2 (later): public updates

Anyone who installs the app, signed in or not, can turn on notifications
for topics: new events, blog posts, accepted projects; in the language
they use the site in. Same table (`user_id` null, plus topics), same
sending path, triggered when a post of those types is first published in
that language. Designed separately once Part 1 is in use.
