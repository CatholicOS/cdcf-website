# New-article notices — design

Date: 2026-12-21. Status: draft for approval.

## Intent

Every signed-in reader, including subscribers with no role, is told in the
header bell when an article becomes readable in their language, and may
have that, and their other bell notices, on their phone. Today the bell is
shown only to council and Board members and to users with translation
activity, and phone notifications carry review notices only.

## Goals

- A bell notice "New article: _title_" to every signed-in reader when an
  article first becomes public in the reader's language.
- Each reader has a language: the last one they browsed in, or one they
  chose in the account menu.
- The bell for everyone signed in.
- Phone notifications (the existing switch) for every bell notice —
  translation notices and new-article notices as well as review notices —
  for every signed-in reader who turns them on.

## Non-goals

- Email for new articles.
- A switch to stop new-article notices (bell only and quiet; easy to add).
- Notices for pages, bios, projects or events; only `post` articles.
- Notices for articles published before this ships, or for new
  translations of them.
- Pruning old notices. Rows grow with readers × articles; a purge of read
  notices older than some months can follow when the table grows.

## Anti-goals

- A reader told twice about one article in one language, or about an
  article in a language other than theirs.
- An author told about their own article.
- Publishing an article slowed or failed by writing notices.
- A shared phone receiving the previous member's notices (sign-out keeps
  removing the device, as now; #479 gives them back to the same member).

## Constraints

- Async work goes through the Redis queue (`soderlind/redis-queue`), never
  WP-Cron; inline only when the queue plugin is missing (the pattern of
  `cdcf_review_enqueue_email`).
- Notices stay rows of `{prefix}cdcf_notifications`, through `cdcf_notify()`.
- Six languages for every string (`messages/*.json`, `includes/push/strings.php`).
- The queue's MySQL job records must not hold email addresses (as for
  review emails): a job holds post and user ids only.
- About 36 accounts today (27 subscribers); the design should not
  break at a few thousand.

## Approaches

1. **One row per reader, written by a queued job (chosen).** When an
   article becomes public in a language, one job writes a notice for every
   reader of that language. Reads, unread counts and "mark read" stay as
   they are. Cost: rows grow with readers × articles; at a few thousand
   readers a job writes a few thousand rows, in one multi-row insert per
   batch of 500.
2. Broadcast rows with a per-reader read table. Fewer rows, but every
   count and list query becomes a join with a "seen" table, and the
   existing notices code changes throughout. Not worth it at this size.
3. Computed on read from recent posts. No writes at all, but read state,
   "newer than the reader's account" and the author exclusion all become
   query logic in the bell. Rejected for the same reason.

## Decisions made with the user

- Readers are told once the article exists **in their language**, not when
  the original is published.
- A reader's language: **last browsed, or chosen in the account menu**.
- Phone notifications cover all bell notices, for every signed-in reader.

## Design

### Reader language (WordPress)

- User meta `cdcf_reader_lang` (one of the Polylang slugs `en it es fr pt
de`) and `cdcf_reader_lang_chosen` (`1` when chosen in the menu).
- No meta: English.
- `GET /cdcf/v1/me/reader-language` → `{ lang, chosen }`. Any signed-in
  user.
- `PUT /cdcf/v1/me/reader-language` with `{ lang, chosen }`:
  - `chosen: true` sets the language and marks it chosen;
  - `chosen: false` with a `lang` records the browsing language, and is
    ignored (answers the stored value) while a chosen language is set;
  - `{ chosen: false, follow: true }` clears the choice and records `lang`.
  - `lang` validated against the six slugs; anything else → `400`.

### Recording the browsing language (website)

- A small client effect in the header, for signed-in users: when the page
  locale differs from the last one sent (local storage
  `cdcf_reader_lang_sent`, keyed by the same user fingerprint as push), it
  sends `PUT /api/me/reader-language { lang, chosen: false }` once. A
  failure is ignored and retried on the next page.
- The account menu gets "Notices in": "The language I browse in" (default)
  and the six languages by their own names. Choosing sends `chosen: true`,
  or `follow: true` for the first entry. The current value comes from the
  `GET`.

### The notice (WordPress)

- Kind `new_article`, `post_id` = the article in the reader's language,
  `data` = `{ title, lang, url }`. `url` is the website address of that
  article; for our copy of a Substack original (an article with
  `substack_url` and no `translated_from`), the Substack address.
- Trigger: `transition_post_status` to `publish` from any other status
  (`new` included: the worker and the Substack import may create a post
  already published), for `post_type = post`, when
  - the post has no `_cdcf_new_article_noticed` meta (the claim, added
    under a per-post `GET_LOCK` before its job is queued, so overlapping
    publishes and a re-publish never repeat),
  - the post has a Polylang language (otherwise it is not claimed, so the
    publication that has one announces it), and
  - its original's `post_date_gmt` is on or after the option
    `cdcf_new_article_notices_since` (set to the time of the upgrade that
    creates it). Translations take their original's date, so this one rule
    keeps every article published before launch silent: restored from
    draft, or translated anew. (The original is the post itself when it
    has no `translated_from`; otherwise the Polylang sibling without it.)
- The hook only queues a job (`cdcf_article_notice`, payload
  `{ post_id }`); nothing else runs while publishing.
- The job:
  - re-reads the post; stops if it is no longer published, and gives up
    the claim so that a later publication announces it;
  - takes the post's Polylang language (given up the same way when it is
    not a reader language);
  - recipients: users whose reader language is that language (users
    without the meta count as English), minus the author of the post and
    the author of its original;
  - writes the rows with `cdcf_notify()` in batches of 500; when none
    could be written it gives up the claim, and a partly written broadcast
    keeps it (writing it again would repeat what was written).
- Consequence of "in their language": an article published in Italian
  reaches English readers when its English translation is published, and a
  translation that is never published is never announced.
- Translations published by the worker (`includes/translation.php`) and
  Substack imports go through the same hook, so each language is announced
  when it becomes public. Scheduled articles announce when they go live.

### The bell (website)

- `AuthButton` shows the bell for every signed-in user; `notices` is true
  for everyone. The activity indicator and its live stream are unchanged
  (role `none` still has no indicator).
- `NoticeItem` renders `new_article`: "New article: _title_", linking to
  `data.url` (external for Substack, `target` none).
- Subscribers poll `/api/notifications/count` as the bell already does
  (55 s while the tab is visible, and on navigation).

### Phone notifications for all bell notices

- `POST /push/subscriptions` allowed for any signed-in user (today
  council and Board only). `DELETE` is already open to any signed-in user.
- The switch and `refreshPushSubscription` no longer depend on review
  access.
- `cdcf_notify()` becomes a multi-row insert (batches of 500) and
  `cdcf_notification_written` also passes the written notice ids by user;
  `NotificationsTest` changes with it. On that hook one push job is queued
  per recipient who has a device, like the review push
  (`cdcf_push_send_review`): payload `{ user_id, notice_id }`, never the
  title.
- Review notices live in their own tables and keep their own push path, so
  nobody gets one notice twice. Push goes only to devices whose switch is
  on. The job builds the message in the device's language:
  - `new_article`: "New article" / title;
  - `translation_complete` / `translation_failed`: the bell's wording.
- The click opens the notice's `url` for `new_article`, the article or the
  notifications page for translation notices (same-origin rule of `sw.js`:
  a Substack `url` is opened through the website's `/notifications` page
  instead).
- A reader with no devices costs nothing: the job is queued only for users
  with a stored subscription.

### Docs

- `AGENTS.md`: the new routes, the `new_article` kind, push for all notices.
- `docs/push-notifications.md` and `docs/translation-activity.md`: who gets
  what.

### Load

- Subscribers poll the count every 55 s like everyone else. At 36 accounts
  this is nothing; at a few thousand active tabs it is tens of requests a
  second, each a cached bearer check plus one indexed count. Revisit
  (longer interval for subscribers, or counts through the live stream)
  if it shows in the server's load.

## Left to the builder

- Exact SQL for recipient selection (a `LEFT JOIN` on `usermeta`).
- Component structure of the account-menu language choice.
- Batching details of the push jobs.

## Calls I made

- No meta means English.
- Old articles never announced, nor new translations of them (the
  `since` option against the original's date).
- `cdcf_notify()` refactored to a batched insert that reports ids.
- No pruning yet; no separate poll interval for subscribers yet.
- A reader who signs in lands on a page, so their browsing language is
  recorded at sign-in; until then, English.
- Author of the post and of its original excluded.
- Rows in batches of 500; push only to users with devices.
- Substack originals link to Substack; push for them opens the website's
  notifications page.
