# New-Article Notices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tell every signed-in reader in the bell, and on their phone when they
turn it on, when an article becomes public in their language.

**Architecture:** WordPress stores each reader's language in user meta and,
when a `post` is first published in a language, queues one job that writes a
`new_article` notice per reader of that language through `cdcf_notify()`.
`cdcf_notify()` reports the ids it wrote, and a listener queues one push per
recipient with a device, for every general notice kind. The website shows
the bell and the phone switch to everyone signed in, records the browsing
language and lets the reader choose one in the account menu.

**Tech Stack:** WordPress theme PHP 8.3 (PHPUnit + Brain Monkey, `FakeWpdb`),
soderlind/redis-queue jobs, minishlink/web-push; Next.js App Router,
next-intl, Vitest + happy-dom.

**Spec:** `docs/superpowers/specs/2026-12-21-new-article-notices-design.md`

## Global Constraints

- Reader languages: exactly `en it es fr pt de`; no stored language means `en`.
- User meta: `cdcf_reader_lang`, `cdcf_reader_lang_chosen` (`'1'` when chosen).
- Notice kind `new_article`; `post_id` = the article in the reader's language.
- Notice `data`: `{ title, lang, link }` — `link` is the key the existing
  notices and `noticeHref()` already use (the spec's "url").
- Old articles stay silent: option `cdcf_new_article_notices_since` (UTC
  `Y-m-d H:i:s`), compared with the original's `post_date_gmt`.
- Meta `_cdcf_new_article_noticed` on a post once its job is queued.
- Queue job type `cdcf_notice`; payload `{article:{post_id}}` or
  `{push:{user_id, notice_id}}`; never titles, emails or endpoints. Inline
  when the queue plugin is missing (pattern of `cdcf_review_enqueue_email`).
- Notice rows written in batches of 500.
- Authors are never told about their own article (post author and its
  original's author).
- Review notices keep their own tables and push path; this push covers only
  `cdcf_notifications` kinds `new_article`, `translation_complete`,
  `translation_failed`.
- Every new string in six languages (`messages/*.json`,
  `includes/push/strings.php`).
- Website: `Link` from `@/src/i18n/navigation`; server components unless
  hooks are needed; Prettier style of the repo.

## Review Focus

1. An article published straight into `publish` (`new` → `publish`, as the
   worker and Substack import do) — must be announced like any other.
2. A post re-published after being drafted — must not be announced twice.
3. A reader who chose a language and then browses in another — the browsing
   language must not overwrite the choice.
4. A Substack original's notice — `link` is the Substack address in the bell,
   and its push opens the website's notifications page, never a broken
   same-origin path.
5. A reader with no devices, or push keys unset — no push job queued at all.

---

### Task 1: Reader language in WordPress

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/notices/reader-language.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (require; routes),
  `wordpress/themes/cdcf-headless/tests/bootstrap.php` (require)
- Test: `wordpress/themes/cdcf-headless/tests/ReaderLanguageTest.php`

**Interfaces:**

- Produces:
  - `cdcf_reader_languages(): array` → `['en','it','es','fr','pt','de']`
  - `cdcf_reader_language(int $user_id): string` (`en` when unset/invalid)
  - `cdcf_set_reader_language(int $user_id, string $lang, bool $chosen, bool $follow = false): array{lang:string, chosen:bool}`
  - `cdcf_rest_reader_language_get(WP_REST_Request $r)`,
    `cdcf_rest_reader_language_put(WP_REST_Request $r)`
  - Route `GET|PUT cdcf/v1/me/reader-language`, permission: signed in;
    PUT args `lang` (`sanitize_key`), `chosen` (boolean), `follow` (boolean).

- [ ] **Step 1: Write the failing tests** in `ReaderLanguageTest.php`:
  - `test_an_unset_language_is_english` — no meta → `cdcf_reader_language(5) === 'en'`.
  - `test_browsing_records_the_language` — `set(5,'it',false)` → `['lang'=>'it','chosen'=>false]`, meta `it`.
  - `test_browsing_does_not_overwrite_a_choice` — meta `de` + chosen `'1'`; `set(5,'it',false)` → `['lang'=>'de','chosen'=>true]`, meta unchanged.
  - `test_choosing_sets_and_marks_it` — `set(5,'fr',true)` → `['lang'=>'fr','chosen'=>true]`.
  - `test_follow_clears_the_choice` — chosen `de`; `set(5,'it',false,true)` → `['lang'=>'it','chosen'=>false]`, chosen meta deleted.
  - `test_put_rejects_an_unknown_language` — handler with `lang=xx` → `WP_Error` status `400`, code `invalid_language`.
  - `test_get_answers_lang_and_chosen` — `{lang:'pt', chosen:false}` for meta `pt`.
- [ ] **Step 2: Run** `cd wordpress/themes/cdcf-headless && php8.3 vendor/bin/phpunit --filter ReaderLanguageTest` — Expected: FAIL, functions undefined.
- [ ] **Step 3: Implement** the file (`defined('ABSPATH') || exit;` guard), require it in `functions.php` and `tests/bootstrap.php`, register the route next to `/notifications` with `$signed_in`.
- [ ] **Step 4: Run** the same command — Expected: PASS; then the whole theme suite `php8.3 vendor/bin/phpunit` — OK.
- [ ] **Step 5: Commit** `feat: store each reader's language for notices`.

### Task 2: `cdcf_notify()` writes in batches and reports ids

**Files:**

- Modify: `wordpress/themes/cdcf-headless/includes/activity/notifications.php:60-83`
- Test: `wordpress/themes/cdcf-headless/tests/NotificationsTest.php`

**Interfaces:**

- Produces: `cdcf_notify(array $user_ids, string $kind, int $post_id, array $data): int`
  (unchanged signature and return: rows written) and the action
  `do_action('cdcf_notification_written', string $kind, int $post_id, list<int> $user_ids, array<int,int> $ids_by_user)`.
- Ids are read back after each batch with one
  `SELECT id, user_id FROM {table} WHERE kind = %s AND post_id = %d AND created_at = %s AND user_id IN (…)`
  (one `created_at` per call), never derived from `insert_id`.

- [ ] **Step 1: Write the failing tests:**
  - `test_rows_are_written_in_batches_of_500` — 1,201 user ids → 3 `INSERT` queries in `FakeWpdb::$queries`, return `1201`.
  - `test_the_action_reports_the_ids_by_user` — 2 users, `FakeWpdb` returns `[{id:7,user_id:3},{id:8,user_id:4}]` for the read-back → action called with `[3=>7, 4=>8]` as 4th argument.
  - Existing tests on the action's first three arguments keep passing.
- [ ] **Step 2: Run** `php8.3 vendor/bin/phpunit --filter NotificationsTest` — Expected: FAIL.
- [ ] **Step 3: Implement** a multi-row `INSERT … VALUES (%d,%s,%d,%s,%s),…` per 500 (prepared), then the read-back.
- [ ] **Step 4: Run** the filter, then the whole theme suite — Expected: OK.
- [ ] **Step 5: Commit** `refactor: write notices in batches and report their ids`.

### Task 3: New-article notices

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/notices/new-article.php`,
  `wordpress/themes/cdcf-headless/includes/notices/notice-job.php`
  (class `CDCF_Notice_Job`, loaded like `includes/review/email-job.php`)
- Modify: `functions.php` (requires; `add_action('transition_post_status', 'cdcf_new_article_on_publish', 20, 3)`; `add_filter('redis_queue_create_job', 'cdcf_notice_create_job', 10, 3)`; upgrade on `init`), `tests/bootstrap.php`
- Test: `wordpress/themes/cdcf-headless/tests/NewArticleNoticeTest.php`

**Interfaces:**

- Consumes: `cdcf_reader_language()`, `cdcf_reader_languages()` (Task 1); `cdcf_notify()` (Task 2).
- Produces:
  - `const CDCF_NOTICE_JOB = 'cdcf_notice';`
  - `cdcf_notice_enqueue(array $payload): bool` (false without the queue)
  - `cdcf_new_article_maybe_upgrade(): void` — sets `cdcf_new_article_notices_since` once (`add_option`, current UTC time).
  - `cdcf_new_article_on_publish(string $new, string $old, WP_Post $post): void`
  - `cdcf_new_article_original_id(int $post_id): int` — itself when `get_field('translated_from', $id) === ''`, else the Polylang sibling with an empty `translated_from`.
  - `cdcf_new_article_recipients(int $post_id, string $lang): array` (list of user ids)
  - `cdcf_new_article_deliver(int $post_id): int` (rows written)
  - `CDCF_Notice_Job::execute()` dispatching `article` → `cdcf_new_article_deliver`, `push` → `cdcf_push_deliver_notice` (Task 4; guard with `function_exists`).

- [ ] **Step 1: Write the failing tests:**
  - `test_a_first_publish_queues_one_job` — `('publish','draft',post)` → enqueue called once with `['article'=>['post_id'=>10]]`; meta `_cdcf_new_article_noticed` set.
  - `test_new_to_publish_counts` — `('publish','new',post)` → queued.
  - `test_a_republish_is_not_announced_again` — meta present → nothing queued.
  - `test_publish_to_publish_is_ignored` — `('publish','publish',post)` → nothing.
  - `test_only_articles` — `post_type = page` → nothing.
  - `test_an_article_older_than_the_launch_stays_silent` — original `post_date_gmt` before the option → nothing queued, no meta.
  - `test_a_new_translation_of_an_old_article_stays_silent` — translation whose original predates the option → nothing.
  - `test_without_the_queue_it_delivers_inline` — `cdcf_notice_enqueue` false → `cdcf_notify` called.
  - `test_readers_of_the_language_are_told` — users 2 (`it`), 3 (no meta), 4 (`it`), post lang `it` → recipients `[2,4]`; lang `en` → includes 3.
  - `test_the_author_and_the_originals_author_are_not_told` — post author 2, original author 4, both `it` → `[]`.
  - `test_the_notice_carries_title_lang_and_link` — `cdcf_notify` data `['title'=>'Titolo','lang'=>'it','link'=>'https://site.test/it/blog/titolo']`.
  - `test_a_substack_original_links_to_substack` — `substack_url` meta set and no `translated_from` → `link` is the Substack address.
  - `test_an_unpublished_post_is_not_delivered` — status `draft` at run time → `0`, no `cdcf_notify`.
- [ ] **Step 2: Run** `php8.3 vendor/bin/phpunit --filter NewArticleNoticeTest` — Expected: FAIL.
- [ ] **Step 3: Implement.** Recipients query: users `LEFT JOIN usermeta` on `cdcf_reader_lang`, matching `lang`, or meta null when `lang = 'en'`; exclude the two authors. Language of the post: `pll_get_post_language($id, 'slug')`.
- [ ] **Step 4: Run** the filter, then the whole theme suite — Expected: OK.
- [ ] **Step 5: Commit** `feat: tell readers when an article is published in their language`.

### Task 4: Phone notifications for general notices

**Files:**

- Modify: `includes/push/send.php` (new functions), `includes/push/strings.php`
  (`cdcf_push_notice_labels()`), `functions.php` (POST `/push/subscriptions`
  permission → `cdcf_rest_review_permission_signed_in`;
  `add_action('cdcf_notification_written', 'cdcf_push_send_notices', 10, 4)`)
- Test: `tests/PushSendTest.php`, `tests/PushEndpointTest.php`

**Interfaces:**

- Consumes: action arguments from Task 2; `CDCF_Notice_Job`, `cdcf_notice_enqueue()` (Task 3); `cdcf_reader_language()` (Task 1).
- Produces:
  - `cdcf_push_notice_labels(): array` — language → kind → title:
    `new_article` "New article", `translation_complete` "Translation finished",
    `translation_failed` "Translation failed" (and the five other languages).
  - `cdcf_push_notice_payload(int $user_id, int $notice_id): ?array{title, body, url, tag}` — null when the row is not that user's or its kind has no label; `body` = data title; `url` = data `link` unless it is outside the site (a Substack address), then the path `/notifications` prefixed by `/{lang}` for non-English; `tag` = `notice-{post_id}`.
  - `cdcf_push_deliver_notice(int $user_id, int $notice_id): string` — like `cdcf_push_deliver_review` (extract the shared device loop into `cdcf_push_deliver_json(int $user_id, string $json): string` and use it from both).
  - `cdcf_push_send_notices(string $kind, int $post_id, array $user_ids, array $ids_by_user = []): void` — per user with a device: queue `['push'=>['user_id'=>…, 'notice_id'=>…]]`, inline delivery when not queued.

- [ ] **Step 1: Write the failing tests:**
  - `test_any_signed_in_user_may_register_a_device` (endpoint test) — subscriber, not a council member → `201`.
  - `test_notices_are_pushed_only_to_users_with_devices` — users 3 (device) and 4 (none) → one enqueue, for 3, with its notice id.
  - `test_nothing_is_queued_when_push_is_off` — no VAPID keys → no enqueue.
  - `test_review_kinds_are_not_pushed_here` — kind `review_x` → nothing.
  - `test_a_new_article_push_reads_in_the_readers_language` — reader `it` → title `Nuovo articolo`, body the title, url the link.
  - `test_a_substack_link_opens_the_notifications_page` — link `https://example.substack.com/p/x`, reader `it` → url `/it/notifications`; reader `en` → `/notifications`.
  - `test_someone_elses_notice_is_not_pushed` — row user 9, asked for 3 → null.
  - Existing review push tests still pass after the extraction.
- [ ] **Step 2: Run** `php8.3 vendor/bin/phpunit --filter 'PushSendTest|PushEndpointTest'` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the filter, then the whole theme suite — Expected: OK.
- [ ] **Step 5: Commit** `feat: send every bell notice to phones that turned notifications on`.

### Task 5: Reader language on the website

**Files:**

- Create: `app/api/me/reader-language/route.ts` (GET, PUT), `lib/reader-language.ts` (client), `components/ReaderLanguageChoice.tsx` (`'use client'`)
- Modify: `lib/activity-api.ts` (server calls), `components/AuthButton.tsx` (effect + menu entry), `messages/*.json` (`Auth.noticesIn`, `Auth.noticesFollow`)
- Test: `app/api/me/reader-language/route.test.ts`, `lib/reader-language.test.ts`, `components/ReaderLanguageChoice.test.tsx`

**Interfaces:**

- Consumes: WordPress route from Task 1.
- Produces:
  - `fetchReaderLanguage(session): Promise<{lang:string; chosen:boolean}>`, `saveReaderLanguage(session, body: {lang:string; chosen:boolean; follow?:boolean})` in `lib/activity-api.ts` (same error type as `fetchNotificationCount`).
  - `recordBrowsingLanguage(locale: string, userKey?: string): Promise<void>` — sends `PUT /api/me/reader-language {lang, chosen:false}` only when local storage `cdcf_reader_lang_sent` differs from `${fingerprint}:${locale}`; stores it after a `2xx`; swallows errors.
  - `<ReaderLanguageChoice />` — a `select` labelled `Auth.noticesIn` ("Notices in"), first option `Auth.noticesFollow` ("The language I browse in"), then the six languages by their own names (`English, Italiano, Español, Français, Português, Deutsch`).

- [ ] **Step 1: Write the failing tests:**
  - route: `401` signed out; PUT forwards `{lang,chosen,follow}`; WordPress `400` passed through.
  - `recordBrowsingLanguage`: first call PUTs `{lang:'it',chosen:false}`; second with same locale and user → no request; other locale → PUT; failed PUT → next call retries.
  - `ReaderLanguageChoice`: shows the chosen language selected; choosing `de` PUTs `{lang:'de',chosen:true}`; choosing the first entry PUTs `{lang:<page locale>,chosen:false,follow:true}`.
  - `AuthButton`: signed in → `recordBrowsingLanguage` called with the locale.
- [ ] **Step 2: Run** `npx vitest run app/api/me lib/reader-language.test.ts components/ReaderLanguageChoice.test.tsx components/AuthButton.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement**; move the push fingerprint helper out of `lib/push-client.ts` into a shared `lib/user-fingerprint.ts` (`fingerprint(userKey?: string): Promise<string>`) and import it in both.
- [ ] **Step 4: Run** the same, then `npx vitest run`, `npx tsc --noEmit`, `npm run lint`, `npm run format:check` — Expected: all pass.
- [ ] **Step 5: Commit** `feat: record each reader's language and let them choose it`.

### Task 6: The bell and the phone switch for everyone, and the new notice

**Files:**

- Modify: `components/AuthButton.tsx` (bell for every signed-in user, `notices` always true), `components/review/NotificationBell.tsx` (`refreshPushSubscription` and `PushToggle` without `review`), `components/notifications/NoticeItem.tsx` (`new_article`), `messages/*.json` (`Notices.newArticle`, `Notices.intro`), `AGENTS.md`, `docs/push-notifications.md`, `docs/translation-activity.md`
- Test: `components/AuthButton.test.tsx`, `components/review/NotificationBell.test.tsx`, `components/notifications/NoticeItem.test.tsx`

**Interfaces:**

- Consumes: notice `data` `{title, lang, link}` (Task 3).
- Produces: `Notices.newArticle` = `New article: "{title}"` (and five translations); `Notices.intro` mentions new articles.

- [ ] **Step 1: Write the failing tests:**
  - `AuthButton`: a signed-in subscriber (activity role `none`, no review access) sees the bell with `notices`.
  - `NotificationBell`: `review={false}` still renders `PushToggle` and calls `refreshPushSubscription`.
  - `NoticeItem`: `new_article` with title `X` → text `New article: "X"`, link to `data.link`.
- [ ] **Step 2: Run** `npx vitest run components/AuthButton.test.tsx components/review/NotificationBell.test.tsx components/notifications/NoticeItem.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement**; update the three docs (routes table: `/me/reader-language`; push for all signed-in users; `new_article` kind).
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run format:md`, `npm run lint:md` — Expected: all pass, no diff.
- [ ] **Step 5: Commit** `feat: the bell and phone notifications for every signed-in reader`.
