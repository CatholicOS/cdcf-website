# Translation activity indicator and notices — design

Date: 2026-12-18. Status: draft for approval.

## Why

Articles are translated by the AI in the background, by the Redis queue
worker. Nobody on the website can see that happening. Authors want to know
that their article is being translated and whether it worked, so that they
can tell an administrator when it did not. Administrators want to see that
the queue is working and that jobs complete, without opening wp-admin.

## Goals

- A navbar indicator, next to the bell, for signed-in authors, editors,
  bio owners and administrators: quiet when nothing runs, a pulsing dot while jobs are
  queued or running, red after a failure until the panel is opened.
- A panel opened from it, listing jobs with live progress:
  - **Authors:** translations of their own articles. **Bio owners** (any user
    linked to a bio by `author_team_member`, Subscribers included): the
    translations of their bio.
  - **Editors** (`edit_others_posts`, not `manage_options`): translations of
    every article; no other jobs.
  - **Administrators** (`manage_options`): every translation of every kind of
    content (articles, pages, events, projects, partners, bios, …), and every
    other job the queue runs (member emails, blocklist update, …), the latter
    with state only.
- Real progress for a translation job: "step k of n", where a step is one
  call to the AI, and "no progress for N minutes" when a step does not move.
- Per article, "3 of 5 languages done".
- Bell notices:
  - a failure notice per failed language: "'Liturgy and code' could not be
    translated into German";
  - one success notice per item when every language of a translation round
    has completed: "'Open source for the Church' is now translated into all
    five languages".

  | Who            | Failure notices       | Success notices              |
  | -------------- | --------------------- | ---------------------------- |
  | Administrators | every kind of content | every kind of content        |
  | Editors        | none                  | every article and every page |
  | Author         | their own articles    | their own articles           |
  | Bio owner      | none                  | none                         |

  A person who fits several rows gets each notice once.

- Live updates: changes reach an open page within about a second.

## Non-goals

- No WebSockets: the stream is one-way (Server-Sent Events).
- No percentage within one AI call, and no progress for non-translation jobs.
- Authors cannot retry; only administrators get a Retry button.
- Review notices are not moved: they keep their tables, rules and emails.
- No email or push for the new notices (bell only).
- Bio owners get no bell notices (indicator only); the request was about
  articles. Administrators do get notices for bios.

## Anti-goals

- An author must never see another author's jobs, titles of drafts that are
  not theirs, or review activity. Scope is decided by WordPress and enforced
  by the website server, never by the browser.
- Redis must never be reachable from the browser; the stream carries only
  what the viewer may see.
- The indicator must not slow down pages for visitors who are not signed in,
  or for signed-in users who are neither authors nor administrators.
- A broken stream must not break the page: the indicator falls back to
  fetching the state once a minute.

## Approaches considered

**Transport.** (A) WordPress publishes each change to Redis; the website
subscribes and streams it to browsers as Server-Sent Events. (B) The website
asks WordPress every 3 seconds while someone watches and streams changes.
WebSockets were set aside: the stream is one-way and Next.js cannot accept
WebSocket upgrades without a separate server process. **Chosen: A**, for
updates within a second. Cost: the website connects to Redis for the first
time (a new setting and client library), and streamed responses must not be
buffered by Plesk's nginx and Passenger in production.

**Where bell notices are stored.** (1) A new general notifications table;
(2) reuse the review tables; (3) move review notices into a new table.
**Chosen: 1.** The review tables assume a project under review and council
recipients; bending them risks showing review activity outside the councils,
and migrating them gains nothing now.

## Design

### WordPress (theme `cdcf-headless`)

**Progress.** `cdcf_process_translation()` knows before its first AI call how
many calls it will make: one for the batch of short fields (when there is
one) plus one per chunk of each oversized field. It records on the target
post `_cdcf_translation_steps` (total) and `_cdcf_translation_step` (done)
with `_cdcf_translation_step_at` (time), updated after each call. The status
setters in `includes/translation-status.php` stay the only writers of state.

**Rounds and the success notice.** A translation round is the set of
languages queued together for one original of any post type (Translate All,
a Substack import or update, a bio save, a create-* endpoint). When a round
is queued, the original records `_cdcf_translation_round` = {id, languages,
started_at}. When a target completes, the round is checked: once every
language of the round has completed, one success notice is written. A
single-language translation is a round of one, unless it is the retry of a
language of an open round, which it then completes.

**Failures** _(my call)_. The queue retries a failed translation job on its
own (`retry_attempts = 2`, 30 s and 120 s backoff, in
`cdcf-redis-translations`). A failure notice is written only when the last
automatic attempt has failed, so a passing AI timeout notifies nobody; the
job must therefore know which attempt it is on. The panel shows every
failed attempt as it happens ("failed, retrying in 2 minutes"). A round with
a failure stays open: when an administrator's Retry later completes it, the
success notice is written then. A Retry that fails again writes a new
failure notice.

**Events.** Every status change, every step and every notice is published to
the Redis channel `cdcf:activity` as JSON:
`{type, post_id, original_id, lang, status, step, steps, at, owner_ids,
error?}` for translations, and `{type: "job", job_id, job_type, status, at}`
for other jobs, from the queue plugin's job hooks. `owner_ids` lists the WordPress
users allowed to see it besides administrators (the article's author; for a
bio, the users linked by `author_team_member`), and `post_type` lets the
website show articles to editors. Publishing uses the queue plugin's Redis connection;
if Redis cannot be reached the job carries on (publishing is best-effort).

**Notifications table** `{prefix}cdcf_notifications`: `id`, `user_id`,
`kind` (`translation_failed`, `translation_complete`), `post_id`, `data`
(JSON: title, link, post type, language; never the error, which stays
on the post), `created_at`, `read_at`. Recipients: the
author of the original, plus every administrator (`manage_options`), once
each. Created with dbDelta behind a schema version, like the review tables.

**REST (`cdcf/v1`)**, all for the signed-in caller:

- `GET /activity` — scope (`admin` / `editor` / `owner` / `none`, where
  `owner` covers authors and bio owners) and the current
  snapshot: articles with a round in the last 24 hours or a round not yet
  completed in every language, each with languages, status, step, steps, step time, and
  for administrators only the error (it comes from the model or its provider); for
  administrators also queue jobs of the last 24 hours (from the queue
  plugin's job table: type, status, times; never the payload, which can hold
  email addresses).
- `POST /activity/retry` — administrators only: queue one language again
  (`post_id` of the target). Refuses an article that is not the original's
  translation, like the existing guards.
- `GET /notifications`, `GET /notifications/count`, `POST
/notifications/read` — the caller's notices, same shapes as the review
  inbox routes.

### Website (Next.js)

- `lib/redis.ts` (server-only, `import 'server-only'`): one shared subscriber
  per server process to `cdcf:activity`, fanned out in memory to the open
  streams, configured by `REDIS_URL` (new environment variable, documented in
  AGENTS.md and the env examples). Client library: node-redis. The variable
  has no `NEXT_PUBLIC_` prefix, so it never reaches a browser.
- `app/api/activity/stream/route.ts`: Server-Sent Events. On connect it reads
  the caller's scope and snapshot from `GET /activity` with their bearer
  token, sends the snapshot, then forwards each Redis event the caller may
  see (administrators: all; editors: article translations and their own bio;
  owners: events whose `owner_ids` include them).
  Headers `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`;
  a comment line every 25 seconds keeps proxies from closing it. Callers with
  scope `none` get `204` and the browser does not retry.
- `components/activity/ActivityIndicator.tsx` + `ActivityPanel.tsx` beside the
  bell in `AuthButton.tsx`; on stream loss it falls back to fetching
  `/api/activity` once a minute and retries the stream.
- The bell shows review notices and the new notices in one list and one
  count: the bell is shown to anyone with either. _(My call.)_ A translation
  notice opens the item on the site. A new page `/[lang]/notifications`, for
  any signed-in user, lists both kinds and is where the bell's "see all"
  leads; review notices still open the review workspace, and the review
  inbox page is unchanged. Its count refreshes from
  the stream's notice events; the 55-second poll remains as the fallback.
- All new strings in the six `messages/*.json` files.

### Panel

```text
 Translations and jobs                          ● 2 running
 "Open source for the Church"   3 of 5 languages done
   it ✓   es ✓   fr ✓   pt ▓▓▓▓░░ 4/7   de queued
 "Liturgy and code"             failed: de
   de ✗ OpenAI timed out on step 5/9 · 14:02     [Retry]  (admins)
 Member email · finished 13:58                            (admins)
 Blocklist update · queued                                (admins)
```

A step not moved for 10 minutes shows "no progress for N minutes"
_(builder's call: threshold, against the AI call timeout)_. Finished articles
stay 24 hours; unfinished ones (queued, under way, retried or failed) until
every language completes.

### Redis access

- Redis keeps listening on the server only (localhost or a private socket),
  never on a public address.
- The website connects as its own Redis ACL user that may only subscribe to
  the one channel and nothing else, for example
  `user cdcf-web on >… resetchannels &cdcf:activity -@all +subscribe +ping`.
  Leaked, it can read activity events and nothing more: no keys, no jobs, no
  publishing.
- WordPress publishes with the queue plugin's existing connection. The event
  JSON never carries email addresses, job payloads or error text beyond the
  short message already shown in wp-admin, and the website passes that
  message on to administrators only.
- Setting up the ACL user and `REDIS_URL` on the server is a task for the
  user; the plan includes the exact steps.

### Stream details

Prior art (a OneUptime post on Redis pub/sub with Next.js) gave the headers
and the per-instance fan-out, but opened one Redis connection per browser and
had no authorization. Here: the shared subscriber above; the stream route
checks the session before anything; each event is one `data:` line of JSON
(no raw newlines), with an `id:`; a `: ping` comment every 25 seconds; no
`Connection` header (hop-by-hop, refused over HTTP/2); writes stop and the
listener is removed when the browser disconnects (`request.signal`). Events
missed while disconnected are not replayed: on reconnect the route sends a
fresh snapshot instead.

## Constraints

- Production is Plesk, Next.js standalone under Passenger behind nginx; the
  stream must be checked in production for buffering before it is relied on.
- The deploy user cannot run `redis-cli`; Redis access for the website is a
  configuration task on the server, done by the user.
- WordPress work stays in the Redis queue, never WP-Cron.
- Theme changes deploy with `environment=production`.

## Left to the builder

Names of functions and components, the queue plugin's exact hook names (read
from its source), the snapshot's JSON shape, the panel's styling within the
site's `cdcf-` utilities, and the two calls marked above.
