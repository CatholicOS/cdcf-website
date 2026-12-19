# Job history page

## Intent

Administrators check the queue's past jobs in wp-admin's redis-queue job list
today, and the website's activity panel shows only what is running or finished
in the last 24 hours. The aim is one interface: everything an administrator
needs to see about past jobs is on the website, so they no longer go back and
forth between the website and wp-admin.

## Goals

- A **Job history** page at `/[lang]/activity`, for administrators, listing
  finished jobs (completed and failed), newest first, back to the first record.
- A "See all jobs" link at the bottom of the activity panel leads to it, shown
  to administrators only.
- Filter by type (translations, each other job type found) and by state
  (completed, failed). Pages of 25 rows with newer and older links.
- Translations are listed per article: the jobs queued together for one
  original make one row, with the article's title (linking to the original),
  each language and its outcome. Other jobs are one row each, with their type.
- Each row shows when it was queued and when it finished, and how long it took
  when both are known. A failed row shows its error message.
- Works on a phone.

## Non-goals

- Editors, authors and bio owners: not now. The page and its endpoint refuse
  anyone who is not an administrator. The translation part can later follow the
  panel's scope rules.
- Acting on jobs (retry, delete, cancel). The panel's Retry for a failed
  language stays where it is.
- Live updates on the page. It is read when opened; a reload brings it up to
  date.
- Jobs still queued or running: the panel shows those.

## Anti-goals

- Never show what a job carries (`payload`, `result`) other than the
  translation fields named below: other jobs' payloads hold email addresses.
- Never send the browser anything WordPress has not first decided the caller may
  see (the same rule as the panel).

## What exists

- soderlind/redis-queue records every job in `{prefix}redis_queue_jobs`
  (`job_id`, `job_type`, `status`, `payload`, `attempts`, `created_at`,
  `updated_at`, `processed_at`, `failed_at`, `error_message`, …). On
  production (2026-12-19): 987 completed `cdcf_translation` jobs since
  2026-03-02, 200 completed `cdcf_review_email` jobs since 2026-10-16, no
  failed rows. Valkey keeps no history.
- A translation job's payload is `{"post_id", "source_id", "target_lang"}`:
  the target, the original and the language.
- The plugin stamps `updated_at` sometimes in UTC and sometimes in site time;
  `cdcf_activity_job_time()` (`includes/handlers/activity.php`) already
  converts them, and the new code uses it.
- When a failed job is retried, `retry-cleanup.php` deletes the superseded
  record, so a job that failed and then succeeded on retry shows only as
  completed. That is accepted: the history shows outcomes.
- The website reaches WordPress for activity through `lib/activity-api.ts`
  (server-only) and the `app/api/activity/*` routes; `/[lang]/notifications`
  is a signed-in page of the same kind to follow.

## Approaches

- **A. A History tab in the panel.** Cheapest, reusing the panel's feed and
  scope, but a dropdown has no room for filters or the full record.
- **B. A Job history page linked from the panel.** Room for filters and the
  whole record, on any screen; needs a new endpoint and page. **Chosen.**
- **C. The wp-admin job list embedded in the website.** Rejected: it needs a
  WordPress sign-in, looks foreign, and shows payloads with email addresses.

## The design

### WordPress: `GET cdcf/v1/activity/history`

- `manage_options` only (403 otherwise; 401 when not signed in).
- Parameters: `type` (optional: `cdcf_translation` or another job type),
  `status` (optional: `completed` or `failed`), `page` (≥ 1). Declared with
  sanitize callbacks in `functions.php`, per the project's convention.
- Reads only finished rows (`status IN ('completed','failed')`) of
  `{prefix}redis_queue_jobs`, newest first by finish time.
- Translation rows: grouped into one entry per batch, being the rows with the
  same `source_id` queued within 60 seconds of each other. The entry carries
  the original's id, title and link (`original_id` falls back to the payload's
  `source_id`), and per language: the target id, the state, the finish time and
  the error. The batch's state is failed when any language failed.
- Other rows: `job_id`, `job_type`, `status`, times, `attempts`,
  `error_message`. Never `payload` or `result`.
- Errors are cut to 500 characters, as `/translation-status` does.
- Answer: `{ entries, page, has_more, types }`, where `types` lists the job types
  present, for the filter.
- Without the redis-queue table (plugin absent), answers an empty list, not an
  error.

### Website

- `app/api/activity/history/route.ts`: signed-in session required, forwards
  the query to WordPress with the user's bearer token and passes WordPress's
  status through (401, 403).
- `app/[lang]/activity/page.tsx`: server-rendered from that data. Filters and
  paging are links with query parameters, so the page works without client
  JavaScript. A non-administrator gets the same "not available" handling as
  other restricted pages; signed out, the sign-in prompt.
- A row per entry, as sketched:

  ```text
  Job history                      [All types ▾] [All states ▾]
  ✓  Translation · "Liturgy and code" · it es fr pt de   18 Dec 12:58   2m 14s
  ✓  Review email                                        16 Dec 19:17   3s
  ✗  Translation · "Open source and…" · de · OpenAI timed out   15 Dec
                                    ‹ newer · page 1 of … · older ›
  ```

- The panel (`components/activity/ActivityPanel.tsx`) gets a "See all jobs"
  link for administrators.
- Strings under the existing `Activity` namespace in all six `messages/*.json`
  (English written here; the other five translated as the project does for new
  UI strings, Weblate takes over from there).
- Docs: the new route in AGENTS.md's REST table, and a section in
  `docs/translation-activity.md`.

## Calls made after the builder check

These were settled by the designer, not asked of the requester:

- **All translated content, not only articles.** Bios, team members,
  projects and media use `cdcf_translation` jobs too, and the panel already
  covers them. Their rows are grouped the same way and labelled with the
  content type (as the panel labels them). The title and link come from the
  original; when it no longer exists, the row says so and has no link.
  Titles and links are looked up once per page for the originals on it, not
  once per row.
- **Batches.** Rows of one `source_id` are one batch when each was queued
  within 60 seconds of the one before (chained). A batch shows its earliest
  queued time, its latest finish time and the difference between them. Its
  state is failed when any of its languages failed.
- **Paging counts entries, not rows.** A page holds 25 entries (batches or
  other jobs). WordPress reads more rows than that and keeps a batch whole
  across the boundary, so no batch is split between pages. Newer/older links
  only, with no total.
- **Filters.** `type` applies to the rows before grouping. `status=failed`
  keeps the entries whose state is failed (for a batch, any language failed),
  and lists all of that batch's languages. `types` for the dropdown is every
  job type in the table, whatever the other filters. An unknown `type`
  answers an empty list.
- **Order and times.** Newest first by the row's `id` (the order in which jobs
  were queued), which is exact whatever the time stamps' zone. The finish time
  is `failed_at` for a failure and `updated_at` for a completion, read with
  `cdcf_activity_job_time(..., true)`, as the panel reads finished jobs
  today; `created_at` is read as UTC.
- **Refusal.** Signed out: redirect to sign-in, as `/[lang]/notifications`
  does. Signed in but not an administrator (WordPress answers 403): a notice
  on the page, the way `/[lang]/review` shows `notMember`. An expired session
  (401) shows the session-expired notice. The panel's link is localized
  (`Link` from `@/src/i18n/navigation`) and shown only when the panel's
  `role` is `admin`.

## Left to the builder

- Times shown in the reader's locale and time zone, matching the panel.
- The job type's display name: a known label for `cdcf_translation` and
  `cdcf_review_email`, otherwise the raw type.
- Whether "page 1 of N" shows a total or only newer/older (grouping makes an
  exact total costly; newer/older alone is acceptable).
- Indexes: the table has indexes on status and created_at; check the query plan
  on about 1,200 rows and add nothing unless it needs it.
