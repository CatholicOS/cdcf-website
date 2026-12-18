# Translation Activity Indicator and Notices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A live navbar indicator and panel showing translation (and, for
administrators, all queue) jobs with real progress, and bell notices for
failed and completed translations.

**Architecture:** WordPress records progress, rounds and notices, and
publishes every change to the Redis channel `cdcf:activity`. The website
holds one Redis subscriber per process and streams the events a caller may
see over Server-Sent Events, after a snapshot from `GET cdcf/v1/activity`.
Notices live in a new `{prefix}cdcf_notifications` table that the bell reads
beside the review inbox.

**Tech Stack:** PHP 8.3 theme `cdcf-headless` and plugin
`cdcf-redis-translations` (PHPUnit + Brain Monkey); Next.js App Router,
next-intl, vitest; node-redis.

**Spec:** `docs/superpowers/specs/2026-12-18-translation-activity-design.md`

## Global Constraints

- Redis channel: `cdcf:activity`. Website setting: `REDIS_URL`, server-only,
  never `NEXT_PUBLIC_`. Client library: `redis` (node-redis).
- Roles: `admin` = `manage_options`; `editor` = `edit_others_posts` without
  `manage_options`; `owner` = author of an article or user linked to a bio by
  `author_team_member`; otherwise `none`.
- Notice recipients (each user once per notice):
  failure → administrators (any post type) + the article's author (post type
  `post`); success → administrators (any post type) + editors (`post`,
  `page`) + the article's author (`post`). Bio owners get none.
- A failure notice is written only after the last automatic attempt
  (`retry_attempts = 2`); WP-Cron runs have one attempt.
- Stall: "no progress" after 10 minutes without a step. Finished items stay
  in the snapshot 24 hours; failed ones until a later attempt completes.
- Event JSON never carries email addresses, job payloads, or error text
  beyond the status error already stored (≤ 500 chars).
- SSE: `Content-Type: text/event-stream`, `Cache-Control: no-cache,
no-transform`, `X-Accel-Buffering: no`, no `Connection` header; one
  `id:` + one `data:` line of JSON per event; `: ping` every 25 s.
- New PHP files start with `defined('ABSPATH') || exit;`.
- UI strings in all six `messages/*.json` (en, it, es, fr, pt, de).
- Async WordPress work stays on the Redis queue, never WP-Cron.

## Review Focus

1. An author receiving another author's events or titles — `canSee()` and
   the snapshot must both filter (tests in Tasks 5 and 7).
2. Redis down or `REDIS_URL` unset — translations still run and complete;
   the stream answers 503 and the indicator falls back to `/api/activity`
   once a minute (tests in Tasks 2, 7, 8).
3. An administrator who is also the article's author gets one notice, not
   two (test in Task 4).
4. A retry of one language of a finished round — a round of one, no second
   success notice for the article (test in Task 4).
5. A browser that disconnects — its listener is removed and nothing more is
   written (test in Task 7).

---

### Task 1: Notifications store and REST routes (WordPress)

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/activity/notifications.php`
- Create: `wordpress/themes/cdcf-headless/includes/handlers/notifications.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (require both; register routes beside the review routes)
- Test: `wordpress/themes/cdcf-headless/tests/NotificationsTest.php`

**Interfaces:**

- Produces:
  - `const CDCF_NOTIFICATIONS_DB_VERSION = '1'`; table via `cdcf_notifications_table(): string` = `{prefix}cdcf_notifications`, columns `id, user_id, kind varchar(30), post_id, data text, created_at datetime(6), read_at datetime(6) NULL`, keys `user_unread (user_id, read_at)`.
  - `cdcf_notifications_maybe_upgrade(): void` (dbDelta behind option `cdcf_notifications_db_version`, same pattern as `cdcf_review_maybe_upgrade()`), hooked on `init`.
  - `cdcf_notify(array $user_ids, string $kind, int $post_id, array $data): int` — inserts one row per distinct user id, returns rows written, then `do_action('cdcf_notification_written', $kind, $post_id, $user_ids)`.
  - `cdcf_notifications_list(int $user_id, int $page, bool $unread_only): array{items: list<array{id:int,kind:string,post_id:int,data:array,created_at:string,read:bool}>, unread:int, has_more:bool}` — newest first, 20 per page.
  - `cdcf_notifications_unread(int $user_id): int`
  - `cdcf_notifications_mark_read(int $user_id, array $ids, bool $all): int`
  - Routes (any signed-in user, `is_user_logged_in()`): `GET /notifications` (`page`, `unread`), `GET /notifications/count` → `{unread}`, `POST /notifications/read` (`ids[]` ≤ 200 or `all`).

- [ ] **Step 1: Write the failing tests** (Brain Monkey + `tests/FakeWpdb.php`)
  - `test_notify_writes_one_row_per_distinct_user` — `cdcf_notify([3, 5, 3], 'translation_failed', 20, ['lang' => 'de'])` returns 2.
  - `test_list_is_newest_first_and_counts_unread`
  - `test_mark_read_touches_only_the_callers_rows` — marking ids of user 5 as user 3 changes 0.
  - `test_read_route_refuses_more_than_200_ids` — 400.
  - `test_routes_refuse_anonymous_callers` — permission callback false when logged out.
- [ ] **Step 2: Run** `composer test --working-dir=wordpress/themes/cdcf-headless -- --filter NotificationsTest` — Expected: FAIL, functions undefined.
- [ ] **Step 3: Implement** the interfaces above. Route args declare `sanitize_callback` (`absint`, `rest_sanitize_boolean`); handlers do not re-sanitize.
- [ ] **Step 4: Run** the filter again — Expected: PASS. Then the full theme suite — Expected: OK.
- [ ] **Step 5: Commit** `feat: store general notifications and serve them over REST`

### Task 2: Publish activity events to Redis (WordPress)

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/activity/publish.php`
- Modify: `wordpress/themes/cdcf-headless/includes/translation-status.php` (each setter ends with `do_action('cdcf_translation_status_changed', $post_id, $status)`)
- Test: `wordpress/themes/cdcf-headless/tests/ActivityPublishTest.php`

**Interfaces:**

- Produces:
  - `const CDCF_ACTIVITY_CHANNEL = 'cdcf:activity'`
  - `cdcf_activity_redis(): ?object` — the queue plugin's Redis connection (read how `redis_queue()` exposes it in soderlind/redis-queue 2.0.1's source; note the accessor in a comment); `null` when unavailable. Filterable via `apply_filters('cdcf_activity_redis', $conn)` so tests inject a fake.
  - `cdcf_activity_publish(array $event): bool` — adds `at` (unix seconds) and publishes `wp_json_encode($event)`; returns false, without throwing, on any error.
  - `cdcf_activity_owner_ids(int $original_id): list<int>` — `post`: `[post_author]`; `team_member`: users whose `author_team_member` points to any post of the original's Polylang group; others: `[]`.
  - `cdcf_activity_translation_event(int $target_id): array` — `{type: 'translation', post_id, original_id, post_type, lang, status, step, steps, step_at, attempt, error, owner_ids}`, read from the target's meta (original from `_cdcf_translation_source`, Task 3).
  - Listener `cdcf_activity_on_status_changed(int $post_id, string $status): void` on `cdcf_translation_status_changed` publishes that event.
- [ ] **Step 1: Write the failing tests**
  - `test_publish_sends_json_on_the_channel` — fake connection records `('cdcf:activity', json)`; decoded has `at`.
  - `test_publish_survives_a_connection_that_throws` — returns false.
  - `test_publish_without_redis_returns_false`
  - `test_owner_of_an_article_is_its_author`; `test_owners_of_a_bio_are_the_linked_users`; `test_a_page_has_no_owners`.
  - `test_a_status_change_is_published` — `cdcf_translation_status_set_completed(20)` publishes an event with `status: 'completed'`.
- [ ] **Step 2: Run** `--filter ActivityPublishTest` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** filter then full suite — Expected: PASS / OK.
- [ ] **Step 5: Commit** `feat: publish translation status changes to Redis`

### Task 3: Queued, progress and final failure signals (theme + plugin)

**Files:**

- Modify: `wordpress/plugins/cdcf-redis-translations/includes/functions.php` (`cdcf_enqueue_translation()` fires `do_action('cdcf_translation_enqueued', $post_id, $source_id, $target_lang, $queue)` after either queue accepted the job)
- Modify: `wordpress/plugins/cdcf-redis-translations/includes/class-translation-job.php` (`should_retry()`: when the parent returns false, `do_action('cdcf_translation_gave_up', post_id, target_lang, $exception->getMessage())`; before `cdcf_process_translation()`, store the attempt number via `update_post_meta($post_id, '_cdcf_translation_attempt', $attempt)`)
- Modify: `wordpress/themes/cdcf-headless/includes/translation.php` (steps)
- Modify: `wordpress/themes/cdcf-headless/includes/translation-status.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (WP-Cron action: wrap `cdcf_process_translation` in `cdcf_async_translate_once($post_id, $source_id, $lang)` which fires `cdcf_translation_gave_up` on `WP_Error`)
- Test: `wordpress/plugins/cdcf-redis-translations/tests/` (job + enqueue), `wordpress/themes/cdcf-headless/tests/TranslationProgressTest.php`

**Interfaces:**

- Produces:
  - Actions `cdcf_translation_enqueued(int $post_id, int $source_id, string $lang, string $queue)` and `cdcf_translation_gave_up(int $post_id, string $lang, string $error)`.
  - Theme listener `cdcf_activity_on_enqueued(...)`: stores `_cdcf_translation_source` = source id on the target, calls `cdcf_translation_status_set_enqueued()` (so every enqueue path records it; the two existing explicit calls stay harmless), and `cdcf_translation_round_join()` (Task 4).
  - `cdcf_translation_steps_begin(int $post_id, int $total): void` and `cdcf_translation_step_done(int $post_id): void` — meta `_cdcf_translation_steps`, `_cdcf_translation_step`, `_cdcf_translation_step_at`; each publishes the event of Task 2.
  - `cdcf_process_translation()` computes total = (batch non-empty ? 1 : 0) + Σ chunks of oversized fields, calls `steps_begin` before the first AI call and `step_done` after each successful one.
- [ ] **Step 1: Write the failing tests**
  - Plugin: `test_enqueue_announces_the_queued_job` (both redis and wp-cron paths); `test_last_failed_attempt_gives_up` (attempt 3 → action fired once); `test_an_attempt_with_retries_left_does_not_give_up`.
  - Theme: `test_steps_count_the_batch_and_every_chunk` — a post with short fields and one field split into 3 chunks → steps 4, step 4 at the end; `test_a_failed_chunk_leaves_the_step_where_it_stopped` — failure on chunk 2 → step 2 of 4; `test_cron_run_that_fails_gives_up`; `test_enqueue_records_source_and_status`.
- [ ] **Step 2: Run** both suites filtered — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both full suites — Expected: OK.
- [ ] **Step 5: Commit** `feat: record translation progress and final failures`

### Task 4: Rounds and translation notices (WordPress)

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/activity/rounds.php`
- Test: `wordpress/themes/cdcf-headless/tests/TranslationRoundsTest.php`

**Interfaces:**

- Consumes: Task 1 `cdcf_notify()`, Task 2 publish, Task 3 actions.
- Produces:
  - Meta on the original `_cdcf_translation_round` = `{id: string, started_at: int, languages: array<lang, 'queued'|'completed'|'failed'>}`.
  - `cdcf_translation_round_join(int $original_id, string $lang): void` — an open round (any language not `completed`) gains or resets `$lang` to `queued`; otherwise a new round starts with `$lang` alone.
  - `cdcf_translation_round_settle(int $original_id, string $lang, string $status): bool` — sets the language; returns true exactly when this call turned every language `completed`.
  - `cdcf_translation_notice_recipients(int $original_id, string $kind): list<int>` — per Global Constraints.
  - Listeners: on `cdcf_translation_status_changed` with `completed` → settle; if true, `cdcf_notify(..., 'translation_complete', $original_id, ['title', 'languages'])`. On `cdcf_translation_gave_up` → settle `failed`, `cdcf_notify(..., 'translation_failed', $original_id, ['title', 'lang', 'error'])`.
  - Every notice publishes `{type: 'notice', kind, post_id, post_type, recipient_ids}`.
- [ ] **Step 1: Write the failing tests**
  - `test_success_notice_once_all_languages_complete` — 5 languages queued, 4 complete → no notice; 5th → one notice.
  - `test_failure_notice_on_giving_up_only`
  - `test_round_with_a_failure_completes_after_a_retry` — de gave up, then de completes → success notice.
  - `test_retry_after_a_finished_round_is_a_round_of_one` — finished round, retry de completes → no notice (Review Focus 4).
  - `test_admin_who_is_the_author_is_notified_once` (Review Focus 3).
  - `test_editors_get_success_for_articles_and_pages_only` — `project` → no editors; `page` → editors.
  - `test_bio_owner_gets_no_notice`.
- [ ] **Step 2: Run** `--filter TranslationRoundsTest` — Expected: FAIL.
- [ ] **Step 3: Implement.** The round's settle-and-notify runs under `GET_LOCK('cdcf_round_{original_id}', 10)`, since two languages can complete at once.
- [ ] **Step 4: Run** filter then full suite — Expected: PASS / OK.
- [ ] **Step 5: Commit** `feat: notify when a translation fails or all languages complete`

### Task 5: Activity snapshot, retry and queue job events (WordPress)

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/handlers/activity.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (routes; queue job listeners)
- Test: `wordpress/themes/cdcf-headless/tests/ActivityHandlerTest.php`

**Interfaces:**

- Produces:
  - `cdcf_activity_role(int $user_id): string` — `admin|editor|owner|none`; `owner` when the user authored any `post` or is linked by `author_team_member`.
  - `GET /activity` (logged in) → `{role, user_id, items: list<{original_id, post_type, title, link, round_started_at, languages: list<{lang, post_id, status, step, steps, step_at, attempt, error}>}>, jobs: list<{job_id, job_type, status, created_at, updated_at}>}`. Items: originals with a round started in the last 24 h or a language `failed`; filtered by role (admin all; editor `post_type = post` plus own bio; owner own). `jobs` only for admin: non-`cdcf_translation` rows of `{prefix}redis_queue_jobs` updated in the last 24 h, never `payload`/`result` columns.
  - `POST /activity/retry` (admin) `post_id` = target → `cdcf_enqueue_translation(post_id, source, lang)` using `_cdcf_translation_source`; 404 unknown, 409 when not a translation target.
  - Listeners on the queue plugin's job lifecycle actions (names from its source; at least enqueued, started/processing, completed, failed) publishing `{type: 'job', job_id, job_type, status}` for job types other than `cdcf_translation`.
- [ ] **Step 1: Write the failing tests**
  - `test_role_of_an_admin_editor_author_bio_owner_and_subscriber`
  - `test_author_snapshot_holds_only_their_articles` (Review Focus 1)
  - `test_editor_snapshot_holds_every_article_and_no_jobs`
  - `test_admin_snapshot_lists_jobs_without_payload`
  - `test_finished_round_older_than_a_day_is_left_out_but_a_failure_stays`
  - `test_retry_requires_admin_and_requeues_the_language`
  - `test_job_events_skip_translation_jobs`
- [ ] **Step 2: Run** `--filter ActivityHandlerTest` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** filter then full suite — Expected: PASS / OK.
- [ ] **Step 5: Commit** `feat: serve the activity snapshot and let administrators retry`

### Task 6: Website data layer for activity and notifications

**Files:**

- Modify: `lib/review-api.ts` (export `wpRequest` and `getWpRestUrl` for reuse; no behaviour change)
- Create: `lib/activity.ts` (shared types and pure helpers, no server imports)
- Create: `lib/activity-api.ts` (`import 'server-only'`)
- Test: `lib/activity.test.ts`, `lib/activity-api.test.ts`

**Interfaces:**

- Produces:
  - Types `ActivityRole = 'admin'|'editor'|'owner'|'none'`, `ActivityScope = {role, userId}`, `ActivityEvent` (union of translation / notice / job events as in Tasks 2, 4, 5), `ActivitySnapshot` (Task 5 shape, camelCased).
  - `canSee(scope: ActivityScope, event: ActivityEvent): boolean` — admin: all; editor: translation/notice with `postType === 'post'` or `ownerIds` includes user; job events admin only; owner: `ownerIds`/`recipientIds` includes user; none: false. Notice events: only when `recipientIds` includes the user.
  - `sseFrame(id: number, event: ActivityEvent | ActivitySnapshot, name?: 'snapshot'): string` — `id: N\n` + optional `event: snapshot\n` + `data: <JSON>\n\n`.
  - `isStalled(stepAt: number, now: number): boolean` — > 600 s.
  - `fetchActivity(session)`, `retryTranslation(session, postId)`, `fetchNotifications(session, {page, unread})`, `fetchNotificationCount(session)`, `markNotificationsRead(session, {ids?, all?})`.
- [ ] **Step 1: Write the failing tests** — `canSee` table test over every role × event kind (an owner never sees another owner's event; editors never see job events); `sseFrame` output for a title containing `\n` is still one `data:` line; `isStalled(t, t+601)` true, `(t, t+600)` false; api functions call the right paths with the bearer and map snake_case.
- [ ] **Step 2: Run** `npx vitest run lib/activity` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: activity types, visibility and WordPress calls`

### Task 7: Redis subscriber and website routes

**Files:**

- Modify: `package.json` (add `redis`)
- Create: `lib/redis.ts` (`import 'server-only'`)
- Create: `app/api/activity/route.ts`, `app/api/activity/stream/route.ts`, `app/api/activity/retry/route.ts`, `app/api/notifications/route.ts`, `app/api/notifications/count/route.ts`, `app/api/notifications/read/route.ts`
- Modify: `.env.local.example`, `.env.staging.example`, `.env.production.example` (`REDIS_URL=` with a comment: subscribe-only ACL user)
- Test: `lib/redis.test.ts`, `app/api/activity/stream/route.test.ts`, route tests beside the others

**Interfaces:**

- Consumes: Task 6.
- Produces:
  - `isActivityConfigured(): boolean` — `REDIS_URL` set.
  - `subscribeActivity(listener: (e: ActivityEvent) => void): () => void` — one lazily connected node-redis subscriber per process on `cdcf:activity`; listeners in a `Set`; invalid JSON dropped; reconnects with node-redis's own strategy; the returned function removes the listener.
  - Stream route `GET`: no session → 401; `REDIS_URL` unset → 503; role `none` → 204. Otherwise a `ReadableStream` that sends `sseFrame(…, snapshot, 'snapshot')`, then each event passing `canSee`, a `: ping\n\n` every 25 s; on `request.signal` abort it unsubscribes, clears the timer and closes. `export const dynamic = 'force-dynamic'`, `runtime = 'nodejs'`.
  - The other routes wrap Task 6 functions like `app/api/review/inbox/count/route.ts`.
- [ ] **Step 1: Write the failing tests** — `subscribeActivity` fans one message to two listeners and stops after unsubscribe (mock `redis`); stream: 503 without `REDIS_URL`, 204 for `none`, first frame is the snapshot, an event another owner may not see is not written, abort removes the listener (Review Focus 5), headers as in Global Constraints and no `Connection`.
- [ ] **Step 2: Run** `npx vitest run lib/redis app/api/activity app/api/notifications` — Expected: FAIL.
- [ ] **Step 3: Implement.** `npm install redis`.
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build` — Expected: all pass.
- [ ] **Step 5: Commit** `feat: stream activity from Redis to signed-in users`

### Task 8: Indicator and panel

**Files:**

- Create: `lib/activity-client.ts` (`'use client'` hook), `components/activity/ActivityIndicator.tsx`, `components/activity/ActivityPanel.tsx`
- Modify: `components/AuthButton.tsx` (render the indicator before the bell when role ≠ `none`)
- Modify: `messages/{en,it,es,fr,pt,de}.json` (namespace `Activity`)
- Test: `components/activity/ActivityPanel.test.tsx`, `lib/activity-client.test.ts`

**Interfaces:**

- Consumes: Tasks 6–7.
- Produces:
  - `useActivity(): {role, snapshot, live: boolean, retry(postId): Promise<void>}` — opens `EventSource('/api/activity/stream')`; applies events to the snapshot by `postId`/`jobId`; on error or 503 closes it, fetches `/api/activity` every 60 s and tries the stream again every 60 s; 204 → role `none`, never retries. Dispatches `window` event `cdcf:notice` on notice events.
  - Indicator states: nothing queued/processing and no unseen failure → grey icon; any queued/processing → pulsing dot (`motion-safe:animate-pulse`); a failure not yet seen since the panel was last opened → red dot.
  - Panel rows as in the spec's sketch: article title link, "k of n languages done", one chip per language (✓ completed, ✗ failed with error and time, bar with `step/steps` when processing, "queued"), "no progress for N minutes" when `isStalled`, "failed, retrying" when failed with `attempt` ≤ 2; Retry button for admins on failed languages; admin job rows "job type · status · time".
  - Strings (en): `title` "Translations and jobs", `running` "{count} running", `languagesDone` "{done} of {total} languages done", `queued` "queued", `failed` "failed", `retrying` "failed, retrying", `stalled` "no progress for {minutes} minutes", `retry` "Retry", `empty` "Nothing in progress", `job.{completed,failed,queued,processing}`; translate into the other five.
- [ ] **Step 1: Write the failing tests** — panel renders each language state from a snapshot fixture; Retry only for admins; stalled text after 11 minutes; reducer applies a translation event to the right language and adds an unknown original; 503 switches to polling.
- [ ] **Step 2: Run** `npx vitest run components/activity lib/activity-client` — Expected: FAIL.
- [ ] **Step 3: Implement** with the bell's panel behaviours (Escape, outside click, focus) reused from `NotificationBell.tsx`.
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run format:check`, `npm run build` — Expected: pass.
- [ ] **Step 5: Commit** `feat: show translation activity in the navbar`

### Task 9: Bell with general notices and the notices page

**Files:**

- Modify: `components/review/NotificationBell.tsx`, `components/AuthButton.tsx`
- Create: `app/[lang]/notifications/page.tsx`, `components/notifications/NoticeItem.tsx`
- Modify: `messages/*.json` (namespace `Notices`)
- Test: `components/review/NotificationBell.test.tsx` (extend), `components/notifications/NoticeItem.test.tsx`

**Interfaces:**

- Consumes: Task 7 routes, Task 8 `cdcf:notice` event.
- Produces:
  - Bell shown when the user is a review member or has notices access (role ≠ `none`). Count = review unread (members only) + `/api/notifications/count`. List merges both newest first, at most the existing `BELL_ITEMS`; "See all" → `/notifications`. A `cdcf:notice` window event refreshes the count; the 55 s poll stays.
  - Notice text (en): `failed` "\"{title}\" could not be translated into {language}", `complete` "\"{title}\" is now translated into all {count} languages"; language names from the locale's `Intl.DisplayNames`. A notice links to the item on the site (`link` from data) and marks itself read on click.
  - `/[lang]/notifications`: signed-in only (redirect to sign-in otherwise), pages of 20, "Mark all read", both kinds; review notices keep their existing item rendering and links.
- [ ] **Step 1: Write the failing tests** — non-member with notices sees the bell; count sums both; a translation notice renders the failure text with "German" for `de` in `en`; member without general notices unchanged.
- [ ] **Step 2: Run** `npx vitest run components/review components/notifications` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run format:check`, `npm run build` — Expected: pass.
- [ ] **Step 5: Commit** `feat: general notices in the bell and a notices page`

### Task 10: Documentation and server setup steps

**Files:**

- Modify: `AGENTS.md` (REST table rows for `/activity`, `/activity/retry`, `/notifications*`; a "Translation activity" section; `REDIS_URL` under Environment Variables)
- Create: `docs/translation-activity.md` (operator steps below)

- [ ] **Step 1: Write `docs/translation-activity.md`** with, without hostnames: Redis must listen on localhost only; create the ACL user `ACL SETUSER cdcf-web on >PASSWORD resetchannels &cdcf:activity -@all +subscribe +ping` and persist it (`ACL SAVE` or the config file); set `REDIS_URL=redis://cdcf-web:PASSWORD@127.0.0.1:6379` in the website's environment for production (and staging if it should be live); restart the app; verify with `curl -N` against `/api/activity/stream` signed in that frames arrive unbuffered.
- [ ] **Step 2: Run** `npm run format:md` and `npm run lint:md` — Expected: clean.
- [ ] **Step 3: Commit** `docs: translation activity and its Redis setup`
