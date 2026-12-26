# Events editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Authors write, publish and later update events at `/my-events`, in any language, with the details right in all six.

**Architecture:** The article handlers and React hooks become shared code that takes the kind of item. An event adds one thing to them: a `details` object, validated and written to every language version by a new PHP module, `includes/event-details.php`. Translations of events get the `translated_from` mark, and take the details when they are created. The public event pages do not change.

**Tech Stack:** WordPress theme (PHP 8, ACF, Polylang; PHPUnit, Brain Monkey), Next.js App Router, next-intl, TipTap, Vitest with happy-dom.

**Spec:** `docs/superpowers/specs/2026-12-26-events-editor-design.md`

## Global Constraints

- Tasks 1–9 are PR 1 (`feat/events-editor`), tasks 10–12 PR 2 (`feat/events-follow-up`, stacked on it). No production deploy with only PR 1 in `main`; every deploy needs the user's approval.
- Articles behave exactly as before. The existing assertions in `MyArticlesTest.php`, `ArticleEditor.test.tsx`, `ArticleGate.test.tsx` and `app/api/my-articles/routes.test.ts` are not changed.
- Request fields get their `sanitize_callback` at route registration, not in the handler.
- Wall times are stored and sent as `YYYY-MM-DD HH:MM:SS`, at the venue, never converted.
- Every text exists in en, it, es, fr, pt, de. New PHP files start with `defined('ABSPATH') || exit;`.
- Error codes of the shared code stay `article_*`; new ones: `event_incomplete`, `invalid_event` (both 400, `data.field` names the detail), `event_copies_failed` (500), `event_locked` (403).
- A trashed version is never written to. The lock is `cdcf_with_article_lock($original_id, …)`.
- Checks for every task: `bash chk.sh` from the session's scratchpad, or the commands in `AGENTS.md`.
- Commits end with the two attribution lines the repository's session uses. `.serena/`, `.codacy/`, `.semgrep/` are not committed.

## Review Focus

1. A stored series, organizer or press article that is no longer published or offered: saving something else keeps it and is not refused (Task 2).
2. An event from wp-admin with details never filled in (no price, no attendance): it opens with the defaults and saves (Task 2).
3. A price typed with a comma, `12,50`: read as 12.5, not refused or cut to 12 (Task 7).
4. The title "Series" in any language: never gets the slug `series`, also when a translation makes it (Task 4).
5. Unsaved changes restored after a reload include date, place and price, not only the texts (Task 7).

---

## PR 1: write and publish

### Task 1: Mark which version of an event is the original

**Files:**

- Modify: `wordpress/themes/cdcf-headless/includes/translation-origin.php`, `functions.php` (beside the page group, about 2360)
- Test: `tests/TranslationOriginTest.php`

**Interfaces:**

- Produces: `cdcf_origin_field_key(string $post_type, string $field): string` (`$field` is `translated_from` or `translation_reviewed`), replacing the page/post ternaries; `cdcf_records_translation_origin('event') === true`; `cdcf_original_language(int $id): string` answers for unmarked events too.

- [ ] **Step 1: Failing tests**
  - `test_event_translations_keep_their_origin`: `cdcf_record_translation_origin(9, 'it')` on an event calls `update_field('field_event_translated_from', 'it', 9)` and `update_field('field_event_translation_reviewed', 0, 9)`.
  - `test_unmarked_event_group_has_english_as_original`: group `['en' => 1, 'it' => 2]`, no marks: `cdcf_original_language(2) === 'en'`; `cdcf_refuse_unless_original(2)` has code `not_the_original`; `cdcf_refuse_unless_original(1) === null`.
  - `test_unmarked_event_without_english_is_its_own_original`: group `['it' => 2]`: `cdcf_refuse_unless_original(2) === null`.
  - `test_marked_italian_event_is_the_source`: English marked `it`: refused for the English id, allowed for the Italian one, and `cdcf_translation_source_id(1, 'en')` is the Italian id.
- [ ] **Step 2:** Run `vendor/bin/phpunit --filter TranslationOriginTest`. Expected: the four fail.
- [ ] **Step 3: Implement.** Keys `field_event_translated_from`, `field_event_translation_reviewed`, in an ACF group located on `event`, copied from the page group, `show_in_graphql` off. `cdcf_refuse_unless_original()` and `cdcf_translation_source_id()` treat `event` as they treat `post`; the English rule for unmarked groups applies to events only.
- [ ] **Step 4:** Run the whole theme suite. Expected: OK.
- [ ] **Step 5:** Commit `feat: record which language an event was written in`.

### Task 2: Event details: read, check, write to every version

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/event-details.php` (required from `functions.php` after `includes/events.php`)
- Test: `tests/EventDetailsTest.php`

**Interfaces:**

- Consumes: `cdcf_event_end_error()`, `cdcf_event_is_wall_time()`, the `cdcf_event_*_choices()` lists.
- Produces:
  - `const CDCF_EVENT_SHARED = ['start' => 'event_start', 'end' => 'event_end', 'timezone' => 'event_timezone', 'attendance' => 'event_attendance', 'street_address' => 'event_street_address', 'postal_code' => 'event_postal_code', 'region' => 'event_region', 'country' => 'event_country', 'registration_url' => 'event_registration_url', 'price' => 'event_price', 'currency' => 'event_price_currency', 'series' => 'event_series', 'organizers' => 'event_organizers']`
  - `const CDCF_EVENT_TEXTS = ['venue_name' => 'event_venue_name', 'city' => 'event_city']`
  - `cdcf_event_versions(int $id): array<string,int>` (language to id, itself included, no trashed ones)
  - `cdcf_event_details(int $original_id): array` (request shape: strings; `price` float; `series` int, 0 for none; `organizers` list of ints)
  - `cdcf_event_details_error(array $details, array $stored, bool $complete): ?WP_Error`
  - `cdcf_write_event_details(int $original_id, array $details, array $before): bool`
  - `cdcf_copy_event_shared(int $from, int $to): bool`

- [ ] **Step 1: Failing tests for reading**
  - Shared details come from the published English version; from the original when English is a draft or missing. Texts always come from the original.
  - With nothing stored: `timezone` `Europe/Rome`, `attendance` `in_person`, `currency` `USD`, `price` `0.0`, `series` `0`, `organizers` `[]`.
- [ ] **Step 2: Failing tests for checking** (data provider: change, expected code, expected `field`)
  - `end` before `start` → `invalid_event`, `end`; `start` `2026-02-30 10:00:00` → `invalid_event`, `start`; `registration_url` `javascript:alert(1)` → `invalid_event`, `registration_url`; `price` `-1` → `price`; unknown `timezone`, `attendance`, `country`, `currency` → that field; `organizers` holding a page's id → `organizers`.
  - `$complete` with no `start` → `event_incomplete`, `start`; with no `country` and `in_person` → `event_incomplete`, `country`; the same with `online` → null. Not complete: both null.
  - A `series`, organizer or choice equal to the stored one is accepted even when unpublished or no longer listed.
- [ ] **Step 3: Failing tests for writing**
  - Six versions: each shared field is written to all six, and an emptied `end` is written as `''` to all six.
  - Changed `venue_name` is written to all six; unchanged, only the original's is.
  - `online` empties `venue_name`, `city`, `street_address`, `postal_code`, `region` and `country` everywhere.
  - A value that does not read back in one version → `false`.
- [ ] **Step 4:** Run `--filter EventDetailsTest`. Expected: fail, functions undefined.
- [ ] **Step 5: Implement.** Write with `update_field()` by ACF field key (`field_event_event_start`, …), and compare with `get_field($key, $id, false)` afterwards, since `update_field()` also returns false for an unchanged value.
- [ ] **Step 6:** Run the filter, then the suite. Expected: OK. Commit `feat: keep an event's details the same in every language`.

### Task 3: New translations of an event take its details

**Files:**

- Modify: `includes/handlers/translate-all.php` (link step of `cdcf_enqueue_all_translations()`), `includes/handlers/translate.php` (where `cdcf_enqueue_post_translation()` creates and links a post)
- Test: `tests/TranslateAllHandlerTest.php`, `tests/TranslateHandlerTest.php`

**Interfaces:**

- Consumes: `cdcf_copy_event_shared()`, `cdcf_with_article_lock()`.

- [ ] **Step 1: Failing tests**
  - An Italian event at `America/New_York`, `cancelled`, `EUR`: every created version holds these three before its job is queued.
  - Linking and copying happen between `GET_LOCK` and `RELEASE_LOCK` of the original's id.
  - Lock not free: `WP_Error` `article_busy` (409), nothing queued, and the drafts created in this call are deleted.
  - An article: no lock taken and nothing copied.
  - Existing versions are not copied to: a hand-made change on English survives Translate All.
- [ ] **Step 2:** Run both filters. Expected: the new tests fail.
- [ ] **Step 3: Implement** for `event` only. The lock may already be held by this request (publishing takes it); MariaDB lets the same connection take it again.
- [ ] **Step 4:** Suite OK. Commit `feat: give new translations of an event its details`.

### Task 4: The website's event endpoints

**Files:**

- Modify: `includes/handlers/my-articles.php` (shared functions take the post type), `functions.php` (routes, after the `/my-articles` ones)
- Create: `includes/handlers/my-events.php`
- Test: `tests/MyEventsTest.php`

**Interfaces:**

- Produces, in `my-articles.php`, each defaulting to articles: `cdcf_get_my_article(int $id, string $type = 'post')`, `cdcf_new_my_article(string $lang, string $type = 'post')` (from the create handler), `cdcf_save_my_article(WP_REST_Request $request, string $type = 'post')`, `cdcf_trash_my_draft(int $id, string $version, string $type = 'post')`, `cdcf_store_my_article_image(WP_REST_Request $request, string $type = 'post')`.
- Produces, in `my-events.php`: `cdcf_rest_my_events_{list,create,get,update,delete,image,options}`.
- `GET /my-events` answers `{ events, has_more, can: { publish, upload, all } }`; `scope` is `mine` (default) or `all`, which needs `edit_others_posts` (else 403). Each entry is an article's plus `author_name`, `start`, `timezone`.
- `GET /my-events/{id}` answers an article's full form plus `details`, `author_name`, `locked` (bool). `author` is the signed-in user's id: it names the browser backup's owner. `web_edited` is as for articles.
- `PATCH` takes an article's fields plus `details` (object). Its answer has `requeued` (bool): translations under way were queued again.
- `GET /my-events/options?lang=` answers `{ series: [{id,title}], organizers: [{id,title}], timezones: [{id,title}], countries: string[], currencies: string[] }`, published items only, titles in `lang` when translated.

- [ ] **Step 1: Failing tests: who**
  - Another author's event is 404 for an author, and opens for an editor. A translation answers 409 `not_the_original`. An id of an article is 404 at `/my-events`, and an event's is 404 at `/my-articles`.
  - A version the caller may not edit: `locked` true on GET, and PATCH answers 403 `event_locked` with nothing written.
- [ ] **Step 2: Failing tests: saving**
  - A draft without a start saves. Publishing it answers 400 `event_incomplete` with field `start`, and stores nothing.
  - The details are stored in every version before the status changes.
  - When `wp_update_post()` fails, the earlier details, cover and translation request are put back.
  - A changed English `event_start` between GET and PATCH gives 409 `article_changed`.
  - A new cover is set on every version, by its translated media id where there is one; a removed cover is removed from all.
  - An emptied summary, venue or city is emptied in every version.
  - Text changed while a version is `enqueued` or `processing`: all languages are queued, though `translate` was false, and `requeued` is true. Details alone: not.
  - `cdcf_write_event_details()` false → 500 `event_copies_failed`.
- [ ] **Step 3: Failing tests: life of a draft**
  - A new event has `_cdcf_was_public` `0`, its publication sets `1` (`cdcf_remember_public_article()` covers events), and only a never-public draft is deletable.
  - An event titled "Series" gets the slug `series-event` (filter `wp_unique_post_slug`, type `event`).
- [ ] **Step 4:** Run `--filter MyEventsTest`. Expected: fail.
- [ ] **Step 5: Implement.** The `version` of an event also hashes `cdcf_event_details()`. Extend the refusal, extras and presentation by `$post->post_type`; do not copy the save. `details` is registered as an object with a `sanitize_callback` per property: `sanitize_text_field`, `esc_url_raw` for the link, `absint` for ids.
- [ ] **Step 6:** Suite OK, `MyArticlesTest.php` unchanged. Commit `feat: save events from the website`.

### Task 5: Translation activity covers events

**Files:**

- Modify: `includes/activity/publish.php:96`, `includes/activity/rounds.php:278,281`, `includes/handlers/activity.php:90` and its author scope
- Test: the activity and rounds tests beside the existing article cases

- [ ] **Step 1: Failing tests:** an event's author owns its activity, sees it in `/activity`, and receives `translation_complete` and `translation_failed`; an editor sees every event; another author sees none.
- [ ] **Step 2:** Run; fail. **Step 3:** Implement with one shared constant `CDCF_AUTHORED_TYPES = ['post', 'event']`.
- [ ] **Step 4:** Suite OK. Commit `feat: show authors the translations of their events`.

### Task 6: Website server side

**Files:**

- Create: `lib/my-events.ts`, `lib/my-events-api.ts`, `app/api/my-events/route.ts`, `app/api/my-events/check/route.ts`, `app/api/my-events/[id]/{route.ts,images/route.ts,preview/route.ts}`
- Modify: `app/api/my-articles/[id]/preview/route.ts` (its cookie code moves to a shared `lib/start-preview.ts`)
- Test: `lib/my-events.test.ts`, `app/api/my-events/routes.test.ts`

**Interfaces:**

- Produces:

```ts
export interface EventDetails {
  start: string;
  end: string;
  timezone: string;
  attendance: "in_person" | "online" | "hybrid";
  venue_name: string;
  street_address: string;
  postal_code: string;
  city: string;
  region: string;
  country: string;
  registration_url: string;
  price: number;
  currency: string;
  series: number;
  organizers: number[];
}
export interface MyEventFull extends MyArticleFull {
  details: EventDetails;
  author_name: string;
  locked: boolean;
}
export interface EventSave extends ArticleSave {
  details: EventDetails;
}
export function isEventDetails(value: unknown): value is EventDetails;
export function parseEventSave(
  body: Record<string, unknown>,
): EventSave | string;
export function missingForPublishing(
  title: string,
  content: string,
  details: EventDetails,
): ("title" | "text" | "start" | "country")[];
export function startPreview(item: {
  id: number;
  type: "post" | "event";
  lang: string;
}): Promise<never>;
```

- [ ] **Step 1: Failing tests:** `parseEventSave` answers `'details'` for a missing or malformed object and otherwise passes it on; `missingForPublishing` for each field, and no `country` when online; each route answers 401 signed out and 400 for a bad id; preview of an Italian event redirects to `/it/events/{id}` with an `event` cookie; an event refused by WordPress sets no cookie.
- [ ] **Step 2:** Run `npx vitest run lib/my-events.test.ts app/api/my-events`. Expected: fail.
- [ ] **Step 3:** Implement, reusing `parseArticleSave`, `wpRequest` and `reviewErrorResponse`. **Step 4:** All tests OK. Commit `feat: add the website's routes for events`.

### Task 7: The event form

**Files:**

- Create: `components/articles/EditorKind.tsx`, `components/events/editor/{EventEditor,EventGate,WhenFields,WhereFields,RegistrationFields,LinkFields}.tsx`, `components/events/editor/useEventForm.ts`
- Modify: `components/articles/{ImageUpload,DeleteDraft,ArticleActions,ArticleStatusLine,CoverField,TextField,PublishPanel}.tsx`, `useArticleSave.ts`, `useUnsavedChanges.ts`, `lib/article-backup.ts`
- Test: `components/events/editor/EventEditor.test.tsx`, `EventGate.test.tsx`

**Interfaces:**

- Consumes: Task 6's types.
- Produces: `EditorKind = { api: '/api/my-articles' | '/api/my-events'; list: '/my-articles' | '/my-events'; messages: 'ArticleEditor' | 'EventEditor' }`, `EditorKindProvider`, `useEditorKind()` (articles without a provider). `ArticleBackup` gains `details?: EventDetails`. `useArticleSave` sends whatever `form.read()` returns besides the texts. `useEventForm(initial, labelId, onEdit)` returns an `ArticleForm` plus `details` and `editDetails(change: Partial<EventDetails>)`.

- [ ] **Step 1: Failing tests**
  - A new event starts with the browser's zone when offered, else `Europe/Rome`; that alone is not an unsaved change.
  - Choosing online hides venue, address and country; choosing in person again before saving brings back what was typed.
  - `datetime-local` `2027-05-03T18:30` is sent as `2027-05-03 18:30:00`; an emptied end as `''`.
  - `12,50` is sent as `12.5`; `abc` shows an error beside the field and does not save.
  - Publishing with no start or country opens no panel, and marks each missing field with `aria-invalid` and a message.
  - Preview is disabled without a start, with the reason in its description.
  - A start in the past shows the reminder in the publish panel, and can be published.
  - Unsaved date, place and price are restored after a remount; a backup from another version is offered as a conflict.
  - Changing any text of a published event ticks "Translate again"; changing the date does not; an unticked box stays unticked.
  - A `locked` event, or one whose text would lose something, shows a notice with links and no form.
- [ ] **Step 2:** Run `npx vitest run components/events/editor`. Expected: fail.
- [ ] **Step 3: Implement.** Country names from `Intl.DisplayNames` in the page's language, sorted by it. Keep a price as text in the form and parse it on save. Styles and field markup as in `ArticleEditor.tsx`.
- [ ] **Step 4:** All tests OK, the article tests unchanged. Commit `feat: add the event form`.

### Task 8: Pages, menu and texts

**Files:**

- Create: `app/[lang]/my-events/page.tsx`, `app/[lang]/my-events/[id]/page.tsx`
- Modify: `components/AuthButton.tsx` (one check answers for both links), `components/articles/NewArticle.tsx` (uses the kind), `messages/*.json` (`MyEvents`, `EventEditor`, the menu entry)
- Test: `components/AuthButton.test.tsx`, a new `messages/events-editor.test.ts`

- [ ] **Step 1: Failing tests:** the menu shows "My events" exactly when it shows "My articles"; "Mine" and "Everyone's" appear only with `can.all`; `EventEditor` has every key of `ArticleEditor` in all six languages, and none of its English texts contains "article".
- [ ] **Step 2:** Run; fail. **Step 3:** Implement. Italian, Spanish, French, Portuguese and German follow the tone of the `ArticleEditor` texts.
- [ ] **Step 4:** `npm run build` and all checks pass. Commit `feat: add My events`.

### Task 9: Check PR 1 for real, document, open it

- [ ] **Step 1:** On the local WordPress and MariaDB: an Italian event at a venue in Rome with zone `Europe/Rome`, scheduled, published by the job, with a stand-in for the AI call. Expected: `/it/events/…`, `/en…` and `/de/events/…` show the same date, address and link, also while English is still a draft; the page's JSON-LD has them too.
- [ ] **Step 2:** Two saves at once, and a save while the versions are being created. Expected: one 409; all six versions equal.
- [ ] **Step 3:** In a browser: write, reload, restore, preview, delete a draft, on a phone's width as well.
- [ ] **Step 4:** Update `docs/events.md` (writing an event on the website, which version is the original) and `AGENTS.md` (endpoint rows, a section "Events written on the website").
- [ ] **Step 5:** Push, open PR 1, wait for its review. Privacy policy PR (foundation-docs #107): "If you write articles or events on the website".

## PR 2: changes and follow-up

### Task 10: Status, press coverage and write-up in WordPress

**Files:**

- Modify: `includes/event-details.php`, `includes/handlers/my-events.php`, route arguments in `functions.php`
- Test: `tests/EventDetailsTest.php`, `tests/MyEventsTest.php`

**Interfaces:**

- Produces: shared details `status`, `previous_start`, `press` (ids); texts `highlights`, `writeup` (HTML, `wp_kses_post`). `change` on PATCH: `''`, `correction` or `rescheduled`. `press: [{id,title}]` in the options. Full event: `writeup_web_edited` (hash meta `_cdcf_web_writeup`).

- [ ] **Step 1: Failing tests**
  - Published event, new `start`, `change` empty → 400 `event_change_needed`, nothing written.
  - `rescheduled`: `status` `rescheduled`, `previous_start` is the start stored until now. Again: the last one shown, not the first. The client's own `previous_start` is ignored.
  - `correction`: status and `previous_start` stay.
  - A draft's or scheduled event's start changes with no question.
  - `cancelled`, `postponed`, and back to `scheduled` reach all six versions; back to `scheduled` empties `previous_start`.
  - A changed write-up is stored in the original alone; an emptied one is emptied in all.
- [ ] **Step 2:** Run; fail. **Step 3:** Implement. **Step 4:** Suite OK. Commit `feat: cancel, move and follow up events from the website`.

### Task 11: The section "Changes and follow-up"

**Files:**

- Create: `components/events/editor/{FollowUp,StartChange}.tsx`
- Modify: `useEventForm.ts`, `EventEditor.tsx`, `EventGate.tsx`, `lib/my-events.ts`, `messages/*.json`
- Test: `EventEditor.test.tsx`, `EventGate.test.tsx`

- [ ] **Step 1: Failing tests**
  - The section shows only for a published event.
  - Changing the start and saving asks "correction" or "new date"; nothing is sent until one is chosen. Changing it back removes the question.
  - Choosing cancelled asks for confirmation; refusing it sends nothing.
  - Highlights or write-up changed ticks "Translate again"; status or press alone does not.
  - A write-up from wp-admin that `keepsWholeText()` refuses gives the notice instead of the form.
  - The write-up is part of the unsaved changes kept and restored.
- [ ] **Step 2:** Run; fail. **Step 3:** Implement; the write-up is a second TipTap editor with the same toolbar and no image button. **Step 4:** All checks pass. Commit `feat: add changes and follow-up to the event form`.

### Task 12: Check PR 2 for real, document, open it

- [ ] **Step 1:** Locally: publish an Italian event, move it, cancel it, set it back, add a write-up. Expected after each: the right date, badge, register button and JSON-LD `eventStatus` in Italian, English and German, also when the English translation has failed.
- [ ] **Step 2:** Update `docs/events.md` (cancelling, rescheduling and write-ups on the website) and `AGENTS.md`.
- [ ] **Step 3:** Push, open PR 2, wait for its review.

## After both are merged

- [ ] Ask the user to approve one production deploy.
- [ ] Mark the five translations of the live event (1734–1738) as `translated_from` `en` right after it, and check that only 1732 is listed for its author and editors.
- [ ] Check `/events`, one event in three languages, `/my-events` signed out, and that the WordPress steps of the deploy ran.
