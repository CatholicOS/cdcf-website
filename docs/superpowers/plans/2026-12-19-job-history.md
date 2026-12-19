# Job History Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Administrators see every finished queue job (completed and failed) on
a website page, `/[lang]/activity`, instead of in wp-admin.

**Architecture:** A WordPress endpoint `GET cdcf/v1/activity/history` reads
`{prefix}redis_queue_jobs`, groups translation jobs into batches per original
and pages the result. A server-rendered Next.js page calls it through
`lib/activity-api.ts` with the signed-in user's bearer token. The activity
panel links to the page for administrators.

**Tech Stack:** WordPress theme PHP 8.3 (PHPUnit + Brain Monkey, `FakeWpdb`),
Next.js App Router server components, next-intl, Vitest + happy-dom.

**Spec:** `docs/superpowers/specs/2026-12-19-job-history-design.md`

## Global Constraints

- Administrators only: `manage_options`. Signed out → 401, signed in without it
  → 403 (WordPress's own permission-callback behaviour).
- Never read or return `payload` or `result` of a job that is not
  `cdcf_translation`. A translation's payload gives only `post_id`,
  `source_id`, `target_lang`.
- Errors are cut to 500 characters.
- Batch: rows of one `source_id`, each queued within **60 seconds** of the one
  before (chained). State failed when any language failed.
- **25** entries per page, a batch never split across pages; newer/older only,
  no total. Pages are capped at **100**.
- Order: newest first by row `id`. Queued time = `created_at` read as UTC
  (`cdcf_activity_job_time($v)`); finish time = `failed_at` for a failure,
  `updated_at` for a completion, read with `cdcf_activity_job_time($v, true)`.
- Without the table (plugin absent): an empty list, not an error.
- Strings in the `Activity` namespace of all six `messages/*.json`.
- PHP files start with `defined('ABSPATH') || exit;` (coverage gotcha).
- Code style: Prettier (`npm run format:check`), ESLint, `npm run lint:md`.

## Rulings on the spec

- **No `app/api/activity/history` route.** The spec lists one, but the page is
  server-rendered and calls `fetchJobHistory()` directly, as
  `/[lang]/notifications` does; nothing in the browser would call the route.
  If wrong: one small route to add later.
- **Content-type labels.** The spec says rows are labelled "as the panel
  labels them", but the panel shows no type. The page labels a batch with a
  known name for `post`, `page`, `team_member`, `project`, `attachment`, and
  otherwise "Translation".
- **Page numbers, not cursors.** WordPress groups from the newest row up to the
  requested page each time. That is cheap at about 1,200 rows; the cap of 100
  pages bounds it.

## Review Focus

1. An original deleted or in the trash: the row says so, without a link (Task 2
   test `test_a_deleted_original_is_named_without_a_link`).
2. A batch whose rows straddle the 25th entry: it stays whole on one page and
   the next page starts after it (Task 2 test
   `test_a_batch_at_the_page_boundary_stays_whole`).
3. A page past the end, or `?page=abc`: an empty list with a newer link, no
   crash (Task 4 test `shows the empty state past the last page`).
4. A failing review email whose error mentions an address: the error is shown
   (admins only), but its payload never leaves the database (Task 2 test
   `test_other_jobs_never_read_their_payload`).
5. Rows interleaved with other jobs while a batch is being queued: the batch
   is still one entry, placed where its newest row is (Task 1 test
   `test_other_jobs_between_a_batch_do_not_split_it`).

---

### Task 1: Group job rows into entries (pure)

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/activity/history.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (require it beside the
  other `includes/activity/*` files, before `includes/handlers/activity.php`)
- Test: `wordpress/themes/cdcf-headless/tests/JobHistoryTest.php`

**Interfaces:**

- Consumes: `cdcf_activity_job_time($value, bool $site_time = false): int`
  (`includes/handlers/activity.php`); `CDCF_ACTIVITY_TRANSLATION_JOB_TYPE`.
- Produces:
  - `const CDCF_JOB_HISTORY_BATCH_GAP = 60;`
  - `cdcf_job_history_group(array $rows): array` — `$rows` are DB rows
    ordered `id DESC` with keys `id, job_id, job_type, status, payload`
    (null unless translation)`, attempts, created_at, updated_at, failed_at,
error_message`. Returns a list of entries in order of each entry's newest
    row, each one of:
    - `['kind' => 'translation', 'original_id' => int, 'status' =>
'completed'|'failed', 'queued_at' => int, 'finished_at' => int,
'languages' => list<['lang' => string, 'post_id' => int, 'status' =>
string, 'finished_at' => int, 'error' => string]>]`
    - `['kind' => 'job', 'job_id' => string, 'job_type' => string, 'status'
=> string, 'attempts' => int, 'queued_at' => int, 'finished_at' => int,
'error' => string]`
  - `cdcf_job_history_batch_open(array $entry, int $created_at): bool` — true
    when a row queued at `$created_at` (older) could still join `$entry`,
    i.e. `$entry['queued_at'] - $created_at <= CDCF_JOB_HISTORY_BATCH_GAP`.
    Task 2 uses it to decide when a page's last batch is complete.

- [ ] **Step 1: Write the failing tests** in `JobHistoryTest.php` (Brain
      Monkey set-up like `ActivityHandlerTest`; build rows with a helper
      `row(int $id, string $type, string $status, string $created, ?array
  $payload = null, string $error = '')`):
  - `test_a_batch_of_one_original_is_one_entry`: five translation rows of
    `source_id` 10 queued 12:54:19–12:54:21 → one entry, `original_id` 10,
    five languages, `queued_at` = earliest, `finished_at` = latest.
  - `test_rows_more_than_a_minute_apart_are_separate_batches`: source 10 at
    12:00:00 and 12:01:01 → two entries.
  - `test_a_chain_of_rows_each_within_a_minute_is_one_batch`: 12:00:00,
    12:00:50, 12:01:40 → one entry.
  - `test_a_batch_with_one_failed_language_is_failed`: `status` `failed`, and
    that language's `error` is the row's `error_message` cut to 500 chars.
  - `test_other_jobs_between_a_batch_do_not_split_it`: translation, review
    email, translation (same source, same minute) → two entries, the batch
    first.
  - `test_other_jobs_are_one_entry_each`: `kind` `job`, no `payload` key.
  - `test_a_batch_open_for_a_row_queued_within_a_minute`:
    `cdcf_job_history_batch_open` true at 60 s, false at 61 s.

- [ ] **Step 2: Run them to verify they fail**

  Run: `composer test --working-dir=wordpress/themes/cdcf-headless -- --filter JobHistoryTest`
  Expected: FAIL, `cdcf_job_history_group` undefined.

- [ ] **Step 3: Implement `cdcf_job_history_group()` and
      `cdcf_job_history_batch_open()`** in `history.php`. Walk the rows once,
      keeping per `source_id` the open batch; a row joins it when
      `cdcf_job_history_batch_open()` holds, otherwise starts a new one. A row
      whose payload has no `source_id` falls back to `post_id` as its own
      original.

- [ ] **Step 4: Run them to verify they pass** (same command). Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add wordpress/themes/cdcf-headless/includes/activity/history.php wordpress/themes/cdcf-headless/functions.php wordpress/themes/cdcf-headless/tests/JobHistoryTest.php
  git commit -m "feat: group finished queue jobs into history entries"
  ```

### Task 2: `GET cdcf/v1/activity/history`

**Files:**

- Modify: `wordpress/themes/cdcf-headless/includes/activity/history.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (route in the
  `/activity` `rest_api_init` block)
- Modify: `AGENTS.md` (REST table row after `/activity/retry`)
- Test: `wordpress/themes/cdcf-headless/tests/JobHistoryTest.php`

**Interfaces:**

- Consumes: Task 1.
- Produces:
  - `const CDCF_JOB_HISTORY_PAGE_SIZE = 25; const CDCF_JOB_HISTORY_MAX_PAGE = 100;`
  - `cdcf_job_history(string $type, string $status, int $page): array` →
    `['entries' => list<entry>, 'page' => int, 'has_more' => bool, 'types' =>
list<string>]`. Translation entries gain `post_type`, `title`, `link`
    (`''` when the original is gone) and `exists` (bool).
  - `cdcf_rest_activity_history(WP_REST_Request $r): WP_REST_Response` and
    `cdcf_rest_activity_history_permission(): bool`
    (`current_user_can('manage_options')`).
  - Route args: `type` (string, `sanitize_key`), `status` (string, enum
    `completed`/`failed`), `page` (integer, minimum 1, `absint`), each with
    `rest_validate_request_arg`.

- [ ] **Step 1: Write the failing tests** (feed rows through
      `$this->wpdb->results[]`; stub `get_post`, `get_post_status`,
      `get_post_type`, `get_post_field`, `get_permalink`):
  - `test_only_finished_rows_are_read`: the SQL holds
    `status IN ('completed','failed')` and `ORDER BY id DESC`.
  - `test_other_jobs_never_read_their_payload`: the SQL selects the payload
    only through `CASE WHEN job_type = 'cdcf_translation'`, and no entry has
    `payload` or `result`.
  - `test_the_type_filter_reaches_the_query`: `type=cdcf_review_email` in the
    SQL.
  - `test_the_failed_filter_keeps_batches_with_any_failed_language`: a batch of
    four completed and one failed is kept with all five languages; a fully
    completed batch is dropped.
  - `test_a_page_holds_25_entries_and_says_when_there_are_more`: 30 job rows →
    25 entries, `has_more` true; page 2 → 5, `has_more` false.
  - `test_a_batch_at_the_page_boundary_stays_whole`: 24 job rows then a
    five-row batch whose rows straddle the 25th row → page 1 has 25 entries,
    the last being the whole batch.
  - `test_a_deleted_original_is_named_without_a_link`: `get_post` null →
    `exists` false, `link` `''`, `title` `''`.
  - `test_types_lists_every_job_type`: from a `SELECT DISTINCT job_type` query.
  - `test_no_table_answers_an_empty_list`: `get_results` returns `[]` with
    `last_error` set → `entries` `[]`, no error.
  - `test_only_administrators_may_read_history`: the permission callback
    follows `current_user_can('manage_options')`.

- [ ] **Step 2: Run them to verify they fail** (command as in Task 1).
      Expected: FAIL, `cdcf_job_history` undefined.

- [ ] **Step 3: Implement.** Read rows in chunks of 200 by `id DESC`
      (`id < last id read`), group them with Task 1, and stop once there are
      `page × 25` entries plus one more, and the next row could not join any
      batch among them (`cdcf_job_history_batch_open()` false for all). Apply
      the status filter to entries, slice the page, then look up title, link,
      type and existence once per distinct original on the page. Suppress
      `$wpdb` errors around the queries as `cdcf_activity_jobs()` does. Clamp
      `page` to 100. Register the route; add the AGENTS.md row.

- [ ] **Step 4: Run the whole theme suite**

  Run: `composer test --working-dir=wordpress/themes/cdcf-headless`
  Expected: OK, no failures.

- [ ] **Step 5: Commit**

  ```bash
  git add wordpress/themes/cdcf-headless AGENTS.md
  git commit -m "feat: read the queue's finished jobs for administrators"
  ```

### Task 3: `fetchJobHistory()` on the website

**Files:**

- Modify: `lib/activity.ts` (types), `lib/activity-api.ts`
- Test: `lib/activity-api.test.ts`

**Interfaces:**

- Consumes: Task 2's answer shape.
- Produces in `lib/activity.ts`:

  ```ts
  export interface HistoryLanguage {
    lang: string;
    postId: number;
    status: string;
    finishedAt: number;
    error: string;
  }
  export type HistoryEntry =
    | {
        kind: "translation";
        originalId: number;
        postType: string;
        title: string;
        link: string;
        exists: boolean;
        status: "completed" | "failed";
        queuedAt: number;
        finishedAt: number;
        languages: HistoryLanguage[];
      }
    | {
        kind: "job";
        jobId: string;
        jobType: string;
        status: string;
        attempts: number;
        queuedAt: number;
        finishedAt: number;
        error: string;
      };
  export interface JobHistoryPage {
    entries: HistoryEntry[];
    page: number;
    hasMore: boolean;
    types: string[];
  }
  export interface JobHistoryQuery {
    type?: string;
    status?: "completed" | "failed";
    page?: number;
  }
  ```

  and in `lib/activity-api.ts`:
  `fetchJobHistory(session: Session | null, query: JobHistoryQuery): Promise<JobHistoryPage>`,
  calling `/cdcf/v1/activity/history` through `wpRequest`, sending only the
  parameters set (`page` only when > 1).

- [ ] **Step 1: Write the failing tests** in `lib/activity-api.test.ts`,
      following the file's existing set-up (mocked `getAccessToken` and `fetch`):
  - `fetchJobHistory sends only the filters given`: `{ status: 'failed', page: 2 }`
    → path `/cdcf/v1/activity/history?status=failed&page=2`; `{}` → no query
    string.
  - `fetchJobHistory maps the answer to camel case`: one translation and one
    job entry come back with `originalId`, `finishedAt`, `hasMore`, etc.

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vitest run lib/activity-api.test.ts`
  Expected: FAIL, `fetchJobHistory` is not exported.

- [ ] **Step 3: Implement** the types and `fetchJobHistory`.

- [ ] **Step 4: Run them to verify they pass** (same command). Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add lib/activity.ts lib/activity-api.ts lib/activity-api.test.ts
  git commit -m "feat: read the job history from WordPress"
  ```

### Task 4: The Job history page

**Files:**

- Create: `app/[lang]/activity/page.tsx`
- Create: `components/activity/JobHistory.tsx`
- Modify: `messages/{en,it,es,fr,pt,de}.json` (`Activity.history.*`)
- Test: `components/activity/JobHistory.test.tsx`

**Interfaces:**

- Consumes: Task 3.
- Produces: `JobHistory({ history, query, locale }: { history: JobHistoryPage; query: JobHistoryQuery; locale: string })`,
  a server-renderable component (no `'use client'`), and the route
  `/[lang]/activity`.

Page behaviour, following `app/[lang]/notifications/page.tsx` and
`app/[lang]/review/page.tsx`:

- Signed out → `redirect('/api/auth/signin')`.
- `ReviewApiError` 401 → `ReviewNotice` with `Review.errors.sessionExpired`
  and `<SignInAgain />`; 403 → `ReviewNotice` with `Activity.history.notAdmin`.
- `?type`, `?status` (only `completed`/`failed` kept), `?page` (parsed as in
  the notifications page, clamped 1–100).
- `metadata = { robots: { index: false, follow: false } }`.

The component renders a `<form method="get">` with a type `<select>` (All
types + `history.types`) and a state `<select>` (All states, Completed,
Failed) and a submit button; one `<li>` per entry; newer/older `Link`s that
keep the filters. Translation rows: ✓/✗, the type label (ruling above), the
title linked to `link` when `exists`, otherwise `history.deleted`, each
language code with ✗ and its error when failed. Job rows: ✓/✗, the job type's
label (`history.jobTypes.cdcf_review_email`, else the raw type), the error
when failed. Times through `Intl.DateTimeFormat(locale, { dateStyle:
'medium', timeStyle: 'short' })`; duration as `history.duration` with
minutes and seconds when both times are known.

English strings (translate the other five; keep the keys identical):

```json
"history": {
  "title": "Job history",
  "seeAll": "See all jobs",
  "notAdmin": "The job history is available to administrators only.",
  "empty": "No finished jobs match.",
  "allTypes": "All types",
  "allStates": "All states",
  "completed": "Completed",
  "failed": "Failed",
  "filter": "Show",
  "newer": "Newer",
  "older": "Older",
  "deleted": "Deleted content",
  "queued": "Queued {time}",
  "finished": "Finished {time}",
  "duration": "{minutes, plural, =0 {} other {#m }}{seconds}s",
  "types": { "post": "Article", "page": "Page", "team_member": "Bio", "project": "Project", "attachment": "Media", "other": "Translation" },
  "jobTypes": { "cdcf_review_email": "Review email" }
}
```

- [ ] **Step 1: Write the failing tests** in `JobHistory.test.tsx`
      (happy-dom, `renderDom`, mock `@/src/i18n/navigation`'s `Link` as
      `ActivityPanel.test.tsx` does, and `next-intl` with the English
      messages):
  - `lists a batch as one row with each language`: title link, `it es fr pt
de`.
  - `names a deleted original without a link`.
  - `shows a failed language with its error`.
  - `shows a review email by its label and never a payload`.
  - `keeps the filters in the older link`: `{ status: 'failed' }`, `hasMore`
    → older href contains `status=failed` and `page=2`.
  - `shows the empty state past the last page`: no entries on page 3 →
    `history.empty` and a newer link, no older link.

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vitest run components/activity/JobHistory.test.tsx`
  Expected: FAIL, module not found.

- [ ] **Step 3: Implement** the component, the page and the strings.

- [ ] **Step 4: Run the website checks**

  Run: `npx vitest run && npx tsc --noEmit && npm run lint && npm run format:check`
  Expected: all pass.

- [ ] **Step 5: Commit**

  ```bash
  git add app/[lang]/activity components/activity/JobHistory.tsx components/activity/JobHistory.test.tsx messages
  git commit -m "feat: job history page for administrators"
  ```

### Task 5: Link from the panel, and docs

**Files:**

- Modify: `components/activity/ActivityPanel.tsx`
- Modify: `docs/translation-activity.md`
- Test: `components/activity/ActivityPanel.test.tsx`

**Interfaces:**

- Consumes: `Activity.history.seeAll` (Task 4), the route `/activity`.

- [ ] **Step 1: Write the failing tests** in `ActivityPanel.test.tsx`:
  - `links administrators to the job history`: `role: 'admin'` → a link with
    href `/activity` and text "See all jobs".
  - `shows no history link to others`: `role: 'editor'` → none.

- [ ] **Step 2: Run them to verify they fail**

  Run: `npx vitest run components/activity/ActivityPanel.test.tsx`
  Expected: FAIL, link not found.

- [ ] **Step 3: Implement** the link at the bottom of the panel with `Link`
      from `@/src/i18n/navigation`, shown when `snapshot.role === 'admin'`.
      Add a "Job history" section to `docs/translation-activity.md`: what it
      lists, who sees it, that payloads are never shown, and that a job
      retried successfully appears only as completed.

- [ ] **Step 4: Run all checks**

  Run: `npx vitest run && npm run lint && npm run format:check && npm run format:md && npm run lint:md`
  Expected: all pass, `format:md` leaves no diff.

- [ ] **Step 5: Commit**

  ```bash
  git add components/activity/ActivityPanel.tsx components/activity/ActivityPanel.test.tsx docs/translation-activity.md
  git commit -m "feat: link the job history from the activity panel"
  ```
