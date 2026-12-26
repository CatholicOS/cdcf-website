# Translation activity

The navbar indicator next to the bell shows the AI translations (and, for
administrators, the queue's other jobs) as they run. The bell also carries
translation notices. Design:
[the spec](superpowers/specs/2026-12-18-translation-activity-design.md).

## Who sees what

| Role                                 | Indicator and panel                                           | Failure notices               | Success notices               |
| ------------------------------------ | ------------------------------------------------------------- | ----------------------------- | ----------------------------- |
| Administrator (`manage_options`)     | Every translation of every kind of content, and every job     | every kind of content         | every kind of content         |
| Editor (`edit_others_posts`)         | Translations of every article and event, and of their own bio | none                          | every article, event and page |
| Author                               | Translations of their own articles and events                 | their own articles and events | their own articles and events |
| Bio owner (`author_team_member` set) | Translations of their own bio                                 | none                          | none                          |

A person who fits several rows gets each notice once. Only administrators get a
Retry button, and only administrators see why a translation failed: the error
comes from the model or its provider and may quote what the model wrote. Other jobs (member emails, the blocklist update, ...) show state
only, never their payload.

## Notices

Notices are stored in `{prefix}cdcf_notifications` and shown in the bell, which
lists them together with review notices, and on `/notifications`. They are not
emailed. Devices that turned notifications on also receive them as push.

- **Failure:** one per failed language, written only when the last automatic
  attempt has failed, so a passing AI timeout notifies nobody. A Retry that fails
  again writes a new one.
- **Success:** one per item, when every language of a translation round has
  completed. A round with a failure stays open until a Retry completes it. When
  a success notice was stored for only some recipients, the next retry writes
  it, and pushes it, only to those who do not hold one since that round
  started.

- **New article:** one per signed-in reader whose reader language is the
  article's, when it is first published; neither its author nor, for a
  translation, its original's author is told. The launch cutoff (option
  `cdcf_new_article_notices_since`) is compared with the original article's
  publication date: an article published before it stays silent, and so do
  translations of it published later. Every signed-in user has the bell, not
  only those with an activity role. The job that writes them is not retried, so
  a broadcast is never written twice. An article is claimed for its
  announcement once, under a lock; the claim is given up, so that a later
  publication announces it, when the article is no longer published or has no
  reader language by the time the job runs, or when no notice at all could be
  written. A partly written broadcast keeps it. Readers who follow their
  browsing language are chosen by the language last recorded for them: a
  browser sends the same language at most once an hour, and the hour passing
  sends nothing by itself. After it, the browser sends the language again the
  next time it records it (on sign-in, a change of language or a page load), so
  a reader who switched devices can be chosen by the other device's language
  until then.

## Panel rules

- A step that has not moved for 10 minutes shows "no progress for N minutes".
- Rounds whose languages have all completed stay in the panel for 24 hours
  from when the last one completed.
  A round with any language not completed (queued, under way, retried or
  failed) stays until every language completes, however long ago it started.
  A language whose translation was deleted or unlinked after it was queued is
  left out, so it does not hold its round open.
  The same 24 hours bound the jobs listed for administrators.

## How live updates work

WordPress publishes every status change, step and notice as JSON to the Redis
channel `cdcf:activity`. The website server holds one subscriber per process
(`lib/redis.ts`) and streams to each signed-in browser as Server-Sent Events at
`/api/activity/stream`, after deciding what that user may see. Changes reach an
open page within about a second. If the stream is lost, or `REDIS_URL` is unset,
the indicator fetches the state once a minute (60 s) and retries the stream.
Events missed while disconnected are not replayed: a reconnect sends a fresh
snapshot. Publishing is best-effort, so Redis being down never fails a job;
after one failed publish, the rest of that request publishes nothing. To repair
an event lost that way, an open page also reads the state again every 5 minutes
while its tab is visible.

## Server setup

Done once per environment by an operator with Redis access.

1. Redis must listen on localhost (or a private socket) only, never on a public
   address.
2. Create the ACL user (ACL users need Redis 6 or later), which can subscribe to the one channel and do nothing
   else (no keys, no jobs, no publishing). Use a long random password in place
   of `PASSWORD`, without characters that are special in URLs (hex is
   fine) or percent-encoded in `REDIS_URL`:

   ```text
   ACL SETUSER cdcf-web on >PASSWORD resetchannels &cdcf:activity -@all +subscribe +ping
   ```

3. Persist it. `ACL SAVE` works only when Redis is configured with an
   `aclfile`; otherwise add the same rule as a `user` line in `redis.conf` and
   run `CONFIG REWRITE`.
4. Set `REDIS_URL=redis://cdcf-web:PASSWORD@127.0.0.1:6379` in the deployed
   frontend's environment for production, and for staging if it should be live.
   It is read by the server only and must not have a `NEXT_PUBLIC_` prefix.
5. Restart the app.
6. Verify, signed in (using the session cookie of a user with an activity role):

   ```bash
   curl -N -H "Cookie: SESSION_COOKIE" https://SITE/api/activity/stream
   ```

   The snapshot and then a `: ping` comment every 25 seconds must arrive as they
   happen. If nothing shows until the connection closes, nginx or Passenger is
   buffering the stream; `X-Accel-Buffering: no` is sent, so check the proxy
   configuration for the site.

Without `REDIS_URL`, or while Redis is down, the stream route answers `503`
and the indicator uses its one-minute refresh. This check comes before the role
check, so even a user without an activity role gets `503` then. When Redis is
available, a user with no activity role gets `204` and the browser does not
retry.

## Job history

Administrators can open `/activity` from "See all jobs" at the bottom of the
activity panel. It lists the queue's finished jobs, newest first, 25 entries a
page with newer and older links. WordPress serves it from
`GET cdcf/v1/activity/history`, which requires `manage_options`. The page
itself only checks that the visitor is signed in; WordPress decides, and a
`403` shows a notice that the history is for administrators. Only the panel's
link is hidden from other roles. Times are shown in the reader's time zone
(in UTC until the browser has loaded).

- Translations queued together for one original (each within 60 seconds of the
  one before) are shown as one entry, which counts as failed when any language
  failed.
- Other jobs show their type, state and times only. A job's payload or result
  is never shown or sent to the browser, except that a translation's target,
  original and language are read to name its entry. Errors are cut to 500
  characters.
- A job that failed and then succeeded on retry appears only as completed,
  because the queue plugin's record of the failed attempt is deleted when the
  retry is queued.
- Without the queue plugin's table the list is empty, not an error.

## Rolling back the theme

Translation jobs already queued run with whichever theme is installed when the
worker takes them. A theme from before this feature still translates, but it
does not settle the rounds or write the notices, so after reinstalling this
version an article can stay listed with a language shown as queued or retrying
although its job is gone, and no one gets the notice of a language that failed
for good. Before rolling back, let the queue drain: queue no new translations,
and wait until the indicator shows none queued or under way. A round left open
anyway is closed by queuing again each language it still lists, as an
administrator (the panel's Retry button appears only for a failed language).
Give the original the round belongs to as well as the translation, so that
WordPress refuses (`409 moved`) a translation that now belongs to another
original instead of queuing it for that one:

```bash
scripts/.venv/bin/python scripts/cdcf_api.py --target production \
  rest-post cdcf/v1/activity/retry \
  --data '{"post_id": TARGET_ID, "original_id": ORIGINAL_ID}'
```

Notices have their own jobs (`cdcf_notice`: new-article broadcasts and phone
notices), which a theme from before this feature cannot run, and which
draining the translations does not wait for: a translation can be finished,
or an article published, while its notice job is still queued. Before rolling
the theme back past the new-article notices, also stop what queues them:
publish no articles, and let no translation finish (the drain above). Then
check that no `cdcf_notice` job is pending in the queue, and roll back only
once none is. Do not rely on the activity panel for this: it lists only the
jobs updated in the last 24 hours, and at most a fixed number of them. Ask
the queue plugin's jobs table directly instead, replacing `{prefix}` with the
site's table prefix:

```sql
SELECT COUNT(*) FROM {prefix}redis_queue_jobs
WHERE job_type = 'cdcf_notice' AND status IN ('queued', 'processing');
```

`queued` and `processing` are the queue's states before a job ends
(`completed`, `failed` or `cancelled`); a retry of a failed job is a new
record in `queued`, so it is counted. Roll back only when the count is 0. A
record can also be left behind in one of these states without a job in Redis
(see [The dashboard lists old jobs as "queued"](redis-queue-worker.md#the-dashboard-lists-old-jobs-as-queued)): clear it as described
there, rather than assuming that it will not run.
Whether a job left pending would run after reinstalling this version depends
on the queue keeping it, so do not count on it.
