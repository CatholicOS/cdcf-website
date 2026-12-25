# Notification settings and removal: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each user chooses which kinds of notification reach their phone and
email, and can remove a notification from their own list.

**Architecture:** Choices are one user-meta array holding only what differs
from the defaults in code. Every push and email asks one function,
`cdcf_notification_wants()`, when it is queued and again when it is sent.
Removal is a nullable `hidden_at` column on both notification tables.

**Tech Stack:** WordPress theme (PHP 8.3, PHPUnit, Brain Monkey), Next.js 15,
next-intl, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-notification-settings-design.md`

## Global Constraints

- With nothing stored, recipients are exactly those of #486.
- No review or discussion text in an email or push; no address or exception
  text in a log or a queue record.
- Queued work uses the Redis queue, never WP-Cron.
- Six languages for every string: en, it, es, fr, pt, de.
- Route fields are sanitized in the `args` block of `functions.php`.
- Two PRs: tasks 1 to 3 (settings, on #486), then tasks 4 and 5 (removal).

## Review Focus

- A stored value that is malformed or names an old kind: reads as the
  defaults (task 1).
- A choice turned off while a message waits in the queue: not sent (task 2).
- The queue is down when an article goes to many email readers: publishing is
  held up for at most about 5 seconds, and the rest are counted in the log
  (task 2).
- A save that fails: the form keeps the reader's choices and says so (task 3).
- A council member loses the seat: the review rows go, and saving the rest
  keeps what was stored for them (task 1).

---

### Task 1: The choices and their endpoint

**Files:** create `includes/notices/preferences.php`,
`tests/NotificationPreferencesTest.php`; modify `functions.php`,
`tests/bootstrap.php` (all in the theme).

**Interfaces, produced:**

- `cdcf_notification_defaults(): array<string, array{push:bool,email:bool}>`,
  in the order of the spec's table
- `cdcf_notification_kind(string $type, bool $to_me = false): ?string`
- `cdcf_notification_wants(int $user_id, string $kind, string $channel): bool`
- `cdcf_notification_settings(int $user_id): array`, visible kinds only
- `cdcf_save_notification_settings(int $user_id, array $settings): array|WP_Error|false`
- `GET`/`PUT /cdcf/v1/me/notification-settings`, body and answer
  `{ settings: { <kind>: { push, email } } }`

- [ ] Failing tests: defaults equal the spec's table; every event type maps to
      its kind and an unknown one to `null`; a malformed value reads as defaults;
      only differences are stored, and none removes the meta; an unknown kind,
      unknown channel or non-boolean is a `400` and stores nothing; a known kind
      the caller cannot see is ignored and keeps its stored value; a write that
      does not hold answers `500`; non-members see no review kinds, and
      `translations` needs an activity role.
- [ ] Implement, run the theme suite, commit.

### Task 2: Pushes and emails follow the choices

**Files:** modify `includes/review/member-emails.php`,
`includes/review/member-email-strings.php`, `includes/review/email-job.php`,
`includes/push/send.php`; create `includes/notices/notice-emails.php`; tests
beside each.

**Interfaces, consumed:** task 1. **Produced:**

- `cdcf_review_event_to_user(array $event, int $user_id): bool`, whether a
  reply answers this user's review
- `cdcf_notice_send_emails(string $kind, int $post_id, array $user_ids, array $ids_by_user = []): void`
  on `cdcf_notification_written`
- `cdcf_notice_deliver_email(int $user_id, int $notice_id): string`
  (`sent`, `skipped`, `failed`), run by `CDCF_Review_Email_Job` for the payload
  `['notice' => ['user_id' => …, 'notice_id' => …]]`
- `cdcf_notification_settings_url(string $lang): string`

- [ ] Failing tests: with nothing stored, recipients per event type are those
      of #486; a turned-off kind is left out per channel, at queue and at send
      time; a turned-on one is emailed; a reply to someone else's review uses the
      `discussion` choice and its own wording; every email ends with the settings
      link; general emails go only to those who opted in, hold only ids in the
      queue, link to `/notifications` instead of a CMS address, and without the
      queue stop once the 5-second budget is spent.
- [ ] Implement, run the theme suite, commit.

### Task 3: The settings page

**Files:** create `lib/notification-settings.ts`,
`app/api/me/notification-settings/route.ts` and its test,
`app/[lang]/notifications/settings/page.tsx`,
`components/notifications/NotificationSettingsForm.tsx` and its test; modify
`lib/activity-api.ts`, `components/AuthButton.tsx`,
`components/review/NotificationBell.tsx`, `components/review/PushToggle.tsx`,
`app/[lang]/notifications/page.tsx`, `messages/*.json`, the docs.

**Interfaces, produced:** `NotificationSettings = Partial<Record<NotificationKind, { push: boolean; email: boolean }>>`,
`fetchNotificationSettings(session)`, `saveNotificationSettings(session, settings)`.

- [ ] Failing tests: the route refuses signed-out callers and malformed bodies
      and passes WordPress errors on; the form shows only the kinds it is given,
      labels each checkbox by kind and channel, saves all of them at once, and on
      failure keeps the choices and shows an error.
- [ ] Implement, run Vitest, the linters and `next build`, commit, open PR 1.

### Task 4: Hiding rows

**Files:** modify `includes/activity/notifications.php`,
`includes/review/schema.php`, `includes/review/inbox.php`, both handlers,
`functions.php`; tests beside each.

**Interfaces, produced:**

- `cdcf_notifications_hide(int $user_id, array $ids): int|false`
- `cdcf_review_hide_notifications(int $user_id, array $event_ids): int|false`
- `POST /notifications/remove` (`ids`), `POST /review/inbox/remove`
  (`event_ids`), both answering `{ unread }`

- [ ] Failing tests: hiding sets `hidden_at` and `read_at` for the caller's
      rows only; lists leave hidden rows out; more than 200 or no ids is a `400`;
      a failed update is a `500`; the schema version is stored only once the
      column exists; a catch-up does not bring a hidden row back.
- [ ] Implement, run the theme suite, commit.

### Task 5: The Remove button

**Files:** create `components/notifications/RemoveNotification.tsx` and its
test, `app/api/notifications/remove/route.ts`,
`app/api/review/inbox/remove/route.ts` and their tests; modify
`lib/activity-api.ts`, `lib/review-api.ts`, both list pages, `messages/*.json`,
the docs.

- [ ] Failing tests: the button names the notification it removes, calls the
      right route, refreshes the list and the bell, and on failure shows a message
      and leaves the row.
- [ ] Implement, run Vitest, the linters and `next build`, commit, open PR 2.
