# Phone Notifications (Part 1: council reviews) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Council and Board members can turn on Web Push per device from the header bell and get a notification for each key review event, in their language, that opens the project's review workspace; emails are unchanged.

**Architecture:** WordPress stores device subscriptions in its own table, exposes three `cdcf/v1/push/*` routes, and sends with `minishlink/web-push` from the same place the member emails are queued (a `push` branch of the existing review email job, never retried). Next.js proxies the routes with the user's bearer token, registers a notification-only service worker, and puts a per-device switch in the bell.

**Tech Stack:** WordPress theme PHP 8.3 + `minishlink/web-push` (Composer, bundled at deploy), PHPUnit/Brain Monkey/Patchwork; Next.js 15 route handlers + client components, Vitest (happy-dom); Web Push API + a plain-JS service worker.

**Spec:** `docs/superpowers/specs/2026-12-03-push-notifications-design.md`

## Global Constraints

- Events notified: exactly the member-email recipients of `cdcf_review_member_email_recipients()` (submission/referral received, submitter answered, decision recorded, admin override to all members but the actor; reply posted to the parent review's author). Events whose data has `backfill` send nothing.
- Payload JSON: `{ "title": <label>, "body": <raw project title>, "url": <workspace URL + event fragment>, "tag": "review-<project_id>" }`. Nothing from reviews or discussion.
- Title labels (keys = event type after the referral mapping used by member emails):
  - en: `submission_received` "New submission", `referral_received` "New referral", `submitter_answered` "Submitter answered", `decision_recorded` "Decision recorded", `admin_override` "Published by an administrator", `reply_posted` "New reply to your review".
  - it: "Nuova proposta", "Nuova segnalazione", "Il proponente ha risposto", "Decisione registrata", "Pubblicato da un amministratore", "Nuova risposta alla tua revisione".
  - es: "Nueva propuesta", "Nueva recomendación", "El proponente respondió", "Decisión registrada", "Publicado por un administrador", "Nueva respuesta a su revisión".
  - fr: "Nouvelle proposition", "Nouvelle recommandation", "Le proposant a répondu", "Décision enregistrée", "Publié par un administrateur", "Nouvelle réponse à votre évaluation".
  - pt: "Nova proposta", "Nova indicação", "O proponente respondeu", "Decisão registada", "Publicado por um administrador", "Nova resposta à sua avaliação".
  - de: "Neuer Vorschlag", "Neue Empfehlung", "Antwort des Einreichenden", "Entscheidung erfasst", "Von einem Administrator veröffentlicht", "Neue Antwort auf Ihre Bewertung".
- Language: `cdcf_review_user_language($user_id)` at send time.
- Membership re-checked at send: `cdcf_review_can($user_id, 'view')`.
- Keys: constants `CDCF_PUSH_VAPID_PUBLIC_KEY`, `CDCF_PUSH_VAPID_PRIVATE_KEY`, optional `CDCF_PUSH_VAPID_SUBJECT` (default `mailto:info@catholicdigitalcommons.org`). Either key unset → feature off: nothing is sent, `GET /push/key` returns `{ "key": "" }`, the switch is not shown.
- Subscription lifetime: re-saved by the client at most once per 24 h while on; a row not refreshed for 60 days (`CDCF_PUSH_STALE_DAYS = 60`) is skipped and deleted by the next send reaching it; 5 consecutive failures (`CDCF_PUSH_MAX_FAILURES = 5`) delete it; a `404`/`410` deletes it at once.
- Push options: TTL 86400 s, urgency `high`. Endpoint must start with `https://`; never log endpoints or keys.
- Push failures never throw out of the event hook, never affect the email, and the push job branch is never retried.
- Async via the redis queue (`CDCF_Review_Email_Job`), inline when the queue is unavailable; never WP-Cron.
- Route args declare `sanitize_callback`s (repo convention); validation stays in handlers.
- Service worker: no `fetch` handler; `notificationclick` opens only same-origin URLs.
- New handler/include files start with `defined('ABSPATH') || exit;`.

## Review Focus

1. A member removed from the council keeps a subscription → nothing is sent to them (Task 2 test).
2. One device's endpoint is gone (`410`) while the member has a second device → the gone one is deleted, the other still gets it (Task 2 test).
3. Keys not configured on a server → no send attempt, no error log flood, switch hidden (Tasks 1, 2, 4 tests).
4. Browser without `PushManager`/`Notification` (iPhone not installed to Home Screen) → the switch shows the hint, nothing throws (Task 4 test).
5. A second person subscribes the same device endpoint → the row moves to them; the first person's DELETE cannot remove it (Task 1 test).

---

### Task 1: Subscriptions table and REST routes (WordPress)

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/push/subscriptions.php`, `wordpress/themes/cdcf-headless/includes/handlers/push.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (requires, `admin_init`/`rest_api_init` upgrade hooks next to the review ones at :799-800, route registration), `wordpress/themes/cdcf-headless/tests/bootstrap.php` (require the two files), `AGENTS.md` (REST table rows)
- Test: `wordpress/themes/cdcf-headless/tests/PushSubscriptionsTest.php`, `tests/PushHandlerTest.php`

**Interfaces:**

- Produces (PHP):
  - `CDCF_PUSH_DB_VERSION = '1'`, option `cdcf_push_db_version`; `cdcf_push_maybe_upgrade(): void` (dbDelta, same pattern as `cdcf_review_maybe_upgrade`).
  - `cdcf_push_table(): string` → `{$wpdb->prefix}cdcf_push_subscriptions`. Columns: `id`, `user_id` (nullable bigint), `endpoint` (text), `endpoint_hash` (char(64), unique, sha256 of endpoint), `p256dh`, `auth`, `lang` (varchar 5), `created_at`, `refreshed_at`, `last_success_at` (nullable), `failures` (int, 0).
  - `cdcf_push_save_subscription(int $user_id, string $endpoint, string $p256dh, string $auth, string $lang): bool` — upsert by hash; on conflict sets `user_id`, keys, `lang`, `refreshed_at`, resets `failures`.
  - `cdcf_push_delete_subscription(int $user_id, string $endpoint): bool` — only the caller's row.
  - `cdcf_push_user_subscriptions(int $user_id): array` — `list<array{id:int, endpoint:string, p256dh:string, auth:string, refreshed_at:string, failures:int}>`.
  - `cdcf_push_delete_by_id(int $id): void`, `cdcf_push_record_result(int $id, bool $ok): void` (ok → `last_success_at`, `failures=0`; else `failures+1`, delete at `CDCF_PUSH_MAX_FAILURES`).
  - `cdcf_push_public_key(): string` (constant or ''), `cdcf_push_enabled(): bool` (both keys non-empty).
  - REST: `GET /cdcf/v1/push/key` → `cdcf_rest_push_key` (`__return_true`) → `{ key }`; `POST /cdcf/v1/push/subscriptions` → `cdcf_rest_push_subscribe` (permission `cdcf_rest_review_permission_view`; args `endpoint` `esc_url_raw`, `p256dh` and `auth` `sanitize_text_field`, `lang` `sanitize_key`) → `201 { saved: true }`; `DELETE /cdcf/v1/push/subscriptions` → `cdcf_rest_push_unsubscribe` (permission `cdcf_rest_review_permission_signed_in`; arg `endpoint`) → `{ deleted: bool }`.

- [ ] **Step 1: Failing tests.** `PushSubscriptionsTest` (mock `$wpdb` as the review repository tests do): save then list returns the row; saving the same endpoint as another user moves `user_id` and resets failures (Review Focus 5); delete by a different user leaves the row; `record_result(false)` five times deletes; `cdcf_push_enabled()` false when either constant is missing. `PushHandlerTest`: key route returns `''` when disabled and the constant when set; subscribe rejects a non-`https://` endpoint (400 `invalid_endpoint`), an empty `p256dh`/`auth` (400), returns 503 `push_disabled` when keys are unset, and passes `lang` through `in_array` of the six languages (else `en`); unsubscribe returns `deleted:false` for another user's endpoint.
- [ ] **Step 2:** `composer test --working-dir=wordpress/themes/cdcf-headless -- --filter Push` → FAIL (functions undefined).
- [ ] **Step 3:** Implement the two files, wire `functions.php` (routes registered in their own `rest_api_init` closure with an `args` block), add the bootstrap requires.
- [ ] **Step 4:** Same command → PASS; full `composer test` → PASS.
- [ ] **Step 5:** Add the three routes to the `AGENTS.md` REST table (one line each, capability noted). Commit `feat(push): device subscriptions and cdcf/v1/push routes`.

### Task 2: Sending review notifications (WordPress)

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/push/send.php`, `wordpress/themes/cdcf-headless/includes/push/strings.php`, `docs/push-notifications.md`
- Modify: `wordpress/themes/cdcf-headless/composer.json` (+ lock), `functions.php` (require files; load `vendor/autoload.php` when present), `includes/review/member-emails.php` (`cdcf_review_email_members_on_event`), `includes/review/email-job.php` (`push` branch), `.github/workflows/deploy.yml` (theme `composer install --no-dev` before the theme tar), `tests/bootstrap.php`
- Test: `tests/PushSendTest.php`, extend `tests/ReviewMemberEmailsTest.php`

**Interfaces:**

- Consumes: Task 1's repository functions and `cdcf_push_enabled()`.
- Produces:
  - `cdcf_push_review_label(string $type, string $lang): ?string` (labels from Global Constraints; null for any other type).
  - `cdcf_push_review_payload(int $user_id, int $event_id): ?array` → `{title, body, url, tag}` or null (event/project gone, type not notified, not a member).
  - `cdcf_push_transmit(array $subscription, string $json): int` — the only function that touches `minishlink/web-push` (one `sendOneNotification` with TTL 86400, urgency `high`, VAPID from constants); returns the HTTP status (0 on transport error). Tests replace it with Patchwork.
  - `cdcf_push_deliver_review(int $user_id, int $event_id): string` → `'sent'|'skipped'|'failed'`: payload; for each subscription: stale (> 60 days since `refreshed_at`) → delete, skip; else transmit; 2xx → record ok; 404/410 → delete; other → record failure. `'sent'` if any device got it.
  - `cdcf_push_send_review(int $user_id, int $event_id): string` → enqueue `['push' => ['user_id'=>…, 'event_id'=>…]]` via `cdcf_review_enqueue_email`, else deliver inline; returns `'queued'` or the deliver result. No-op `'skipped'` when `!cdcf_push_enabled()`.
  - `CDCF_Review_Email_Job::execute()` gains a `push` branch that calls `cdcf_push_deliver_review` and always returns `$this->success()`.

- [ ] **Step 1: Failing tests.** `PushSendTest`: labels exist for all 6 types × 6 languages; payload has `tag` `review-42`, URL from `cdcf_review_workspace_url` + fragment, raw title, and is null for `vote_changed` and for a non-member (Review Focus 1); two devices where the first transmits `410` and the second `201` → first deleted, second recorded ok, result `'sent'` (Review Focus 2); a row refreshed 61 days ago is deleted without a transmit; status 500 → failure recorded, result `'failed'`; `cdcf_push_send_review` with keys unset never calls transmit (Review Focus 3). Member-email test: the event hook calls `cdcf_push_send_review` once per recipient, a throwing push still sends the email to every recipient, and a `backfill` event calls neither.
- [ ] **Step 2:** `composer test … -- --filter 'Push|MemberEmail'` → FAIL.
- [ ] **Step 3:** `composer require minishlink/web-push:^9 --working-dir=wordpress/themes/cdcf-headless` (commit `composer.lock`); implement; in `functions.php` `if (is_readable(__DIR__ . '/vendor/autoload.php')) require_once …` before the push includes, and guard `cdcf_push_transmit` with `class_exists(\Minishlink\WebPush\WebPush::class)` (returns 0 when absent); deploy step: `composer install --no-dev --no-interaction --no-progress --working-dir=wordpress/themes/cdcf-headless` before the theme `tar`.
- [ ] **Step 4:** Same command → PASS; full `composer test` → PASS.
- [ ] **Step 5:** `docs/push-notifications.md`: generating keys (`php -r 'require "vendor/autoload.php"; print_r(Minishlink\WebPush\VAPID::createVapidKeys());'` in the theme dir), the three constants in `wp-config.php`, testing on Android and on an iPhone with the site on the Home Screen, and the privacy-policy line from the spec. `npm run format:md` and `npm run lint:md` pass. Commit `feat(push): notify members of key review events`.

### Task 3: Next.js routes

**Files:**

- Create: `app/api/push/key/route.ts`, `app/api/push/subscriptions/route.ts`, their `route.test.ts`
- Modify: `lib/review-api.ts`

**Interfaces:**

- Consumes: Task 1's REST shapes.
- Produces: `fetchPushKey(): Promise<{ key: string }>` (no session, `wpRequest(null, '/cdcf/v1/push/key')`), `savePushSubscription(session, body: { endpoint: string; keys: { p256dh: string; auth: string }; lang: string })` (POST, flattened to `endpoint`, `p256dh`, `auth`, `lang`), `deletePushSubscription(session, endpoint: string)` (DELETE with JSON body). Routes: `GET /api/push/key` (public, `Cache-Control: public, max-age=3600`), `POST` and `DELETE /api/push/subscriptions` (401 without session; errors through `reviewErrorResponse`).

- [ ] **Step 1: Failing tests** modelled on `app/api/review/inbox/count/route.test.ts`: key route returns the key without a session; POST 401 without session; POST forwards the flattened body with the bearer; DELETE forwards `endpoint`; a WordPress 400 comes back as 400.
- [ ] **Step 2:** `npx vitest run app/api/push` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same → PASS; `npx tsc --noEmit -p .` clean.
- [ ] **Step 5:** Commit `feat(push): Next.js routes for the push key and subscriptions`.

### Task 4: Service worker, switch in the bell, sign-out

**Files:**

- Create: `public/sw.js`, `lib/push-client.ts`, `components/review/PushToggle.tsx`, tests `lib/push-client.test.ts`, `lib/push-sw.test.ts`, `components/review/PushToggle.test.tsx`
- Modify: `components/review/NotificationBell.tsx` (render `<PushToggle />` at the bottom of the dropdown; call `refreshPushSubscription()` once on mount), `components/AuthButton.tsx` (sign-out form `onSubmit`: `preventDefault`, `await removeThisDevice()` bounded to 2 s, then `form.submit()`), `messages/{en,it,es,fr,pt,de}.json` (`Review.inbox.push*`), `AGENTS.md` (one paragraph in the council review section)

**Interfaces:**

- Consumes: Task 3's routes.
- Produces (`lib/push-client.ts`):
  - `type PushState = 'unsupported' | 'disabled' | 'denied' | 'off' | 'on'`
  - `pushState(): Promise<PushState>` — `unsupported` without `serviceWorker`/`PushManager`/`Notification`; `disabled` when `/api/push/key` returns `''`; `denied` when `Notification.permission === 'denied'`; `on` when a registration has a subscription; else `off`.
  - `enablePush(lang: string): Promise<PushState>` — register `/sw.js` (scope `/`), request permission, subscribe (`userVisibleOnly: true`, key via `urlBase64ToUint8Array`), POST, store `cdcf_push_saved_at` in `localStorage`.
  - `disablePush(): Promise<PushState>` and `removeThisDevice(): Promise<void>` — DELETE then `unsubscribe()`; never throw.
  - `refreshPushSubscription(lang: string): Promise<void>` — when on and `cdcf_push_saved_at` older than 24 h, re-POST.
  - `urlBase64ToUint8Array(base64: string): Uint8Array`.
- `public/sw.js`: `push` → `self.registration.showNotification(title, { body, tag, data: { url }, icon: '/icon-192.png', badge: '/icon-192.png' })` (ignores malformed data); `notificationclick` → close; resolve `url` against `self.location.origin`, ignore if another origin; focus a client already at that URL or `clients.openWindow(url)`.
- Messages (`Review.inbox`): `pushLabel` "Phone notifications" ("Notifiche sul telefono", "Notificaciones en el teléfono", "Notifications sur le téléphone", "Notificações no telemóvel", "Benachrichtigungen auf dem Telefon"); `pushUnsupported` "Not available in this browser. On an iPhone, add the site to the Home Screen first." (translate); `pushDenied` "Blocked in this browser. Allow notifications for this site in the browser's site settings." (translate).

- [ ] **Step 1: Failing tests.** `push-sw.test.ts` (load `public/sw.js` into a fake `self` with `vm`): a push event shows the title, body, tag and url; malformed JSON shows nothing; a click on a same-origin URL opens it, a click on `https://evil.example/` opens nothing. `push-client.test.ts`: `unsupported` without `PushManager` (Review Focus 4); `disabled` when the key is `''` (Review Focus 3); `enablePush` posts endpoint and keys and returns `on`; denied permission returns `denied` without posting; `refreshPushSubscription` re-posts only after 24 h; `removeThisDevice` swallows a network error. `PushToggle.test.tsx`: renders nothing for `disabled`, the hint for `unsupported`/`denied`, a switch (`role="switch"`, `aria-checked`) that calls `enablePush`/`disablePush`.
- [ ] **Step 2:** `npx vitest run lib/push-client.test.ts lib/push-sw.test.ts components/review/PushToggle.test.tsx` → FAIL.
- [ ] **Step 3:** Implement; messages in six locales inserted as text (no JSON re-dump).
- [ ] **Step 4:** Same → PASS; full `npx vitest run`, `npm run lint`, `npm run format:check`, `npx tsc --noEmit -p .` pass.
- [ ] **Step 5:** Local check: with keys in the local `wp-config`, sign in (local Zitadel), turn the switch on in the bell, trigger a `submission_received` from another member account or a test event, and see the notification; sign out and confirm the row is gone. Commit `feat(push): service worker and per-device switch in the bell`.
