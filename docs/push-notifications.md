# Push notifications

Council and Board members can receive a notification on their phone when a
review event happens. Notifications use Web Push (VAPID) and need no
third-party account. Design:
`docs/superpowers/specs/2026-12-03-push-notifications-design.md`.

## What is sent

Every review event shown in the bell can reach every member except the one who
acted, unless they turned that kind off: submissions and referrals, reviews and their edits, vote changes,
replies, discussion posts, attachments, questions to the submitter and their
answers, decisions and administrator overrides. Events recorded by the DB migration
(`backfill`) send nothing.

The payload is `{ title, body, url, tag }`: an event label in the member's
language, the project title, the workspace link and `review-<project id>`.
Nothing from a review or the discussion is ever sent. A notification replaces
an earlier one about the same project still on the screen, and alerts again.

Sending goes through the Redis queue (`CDCF_Review_Email_Job`, `push`
payload) and runs inline when the queue is unavailable, never through
WP-Cron. A push failure never affects the email and a push job is never
retried.

## Notification settings

Each signed-in user chooses, on `/notifications/settings`, which kinds of
notification reach their phone and which reach their email. The bell always
shows everything. Design:
`docs/superpowers/specs/2026-12-24-notification-settings-design.md`.

- `includes/notices/preferences.php` holds the kinds, their defaults and which
  event belongs to which kind. By default everything is pushed, and only
  submissions, decisions, submitters' answers and replies to one's own review
  are emailed.
- Only what differs from the defaults is stored, in the user meta
  `cdcf_notification_prefs`.
- `cdcf_notification_wants()` is asked when a message is queued and again when
  it is sent, so turning a kind off also stops what is already waiting.
- A new event or notice type needs a kind in `cdcf_notification_kind()`,
  otherwise it is shown in the bell only.
- General notices are emailed from `includes/notices/notice-emails.php`,
  through the review email job, which retries. Without the queue they are sent
  inline until `CDCF_PUSH_INLINE_BUDGET_SECONDS` have passed, a slow mail
  server included, and the rest are counted in the log.

The choices belong to the account; the phone switch belongs to the device. A
push needs both.

## Removing a notification

A user can remove a notification from their own list, on `/notifications` or
`/review/inbox`. It disappears from the bell too, and there is no undo. The
review, discussion or article is not affected, and other members still see
theirs. The row is kept with `hidden_at` set and marked read, never deleted:
review notifications a member lacks are added again when the council roster
changes, and the notice jobs read the rows to see who has been told.

## Notices for every signed-in reader

Any signed-in user can turn notifications on at the bottom of the bell, not
only council and Board members. Their devices receive the general notices
(`new_article`, `translation_complete`, `translation_failed`), and the
website refreshes the device's subscription for them too. Review events keep
their own recipients and path.

The switch covers every bell notice on that device; which kinds are pushed is
chosen in the notification settings (above). A device a member turned on for review notices before general notices
existed receives them too, without being asked again: the product owner chose
this, and the design records it
(`docs/superpowers/specs/2026-12-21-new-article-notices-design.md`). Turning
the switch off stops all of them.

A phone notice opens the website only when its link is on the website's own
host (`CDCF_FRONTEND_URL`); a link to the CMS, Substack or any other host opens
`/notifications` instead. Its tag is `notice-<kind>-<post id>`, so a notice of
one kind never replaces another's. Notice jobs are not retried, and after one
failed enqueue the rest of the request delivers inline without trying the queue
again.

Each user keeps at most 10 devices (`CDCF_PUSH_MAX_DEVICES_PER_USER`). Saving
another removes the user's devices refreshed longest ago; registering an
endpoint already stored only refreshes it. When that removal fails after the
save added a device, the save fails (500) and that device is removed again, so
a new device never takes a user over the limit. When it fails after an
endpoint already stored was refreshed, or moved to the caller with its own
keys (below), the failure is only logged and the save succeeds: the change is
already made, and the next save that succeeds removes the oldest devices. A
new device removed again still shows its switch as on, since the browser
checks its own subscription: it is registered again by its next daily refresh,
which in turn removes the device refreshed longest ago.

An endpoint already stored for another account moves to the caller only when
the submitted keys (`p256dh`, `auth`) equal the stored ones, which only the
browser holding that subscription has: a shared browser whose previous member
did not sign out cleanly. Otherwise nothing changes and the save answers 409.
After a send, a gone device (404/410) is deleted and failures are counted only
while the row still holds the endpoint and `p256dh` that were sent, so a
registration that replaced it is not touched.

Without the queue, a notice's pushes run inline, and stop once
`CDCF_PUSH_INLINE_BUDGET_SECONDS` (5) have passed; the number skipped is
logged, and the bell notices are already written. When the ids of written
notices cannot be read back after a second try, those readers get no push,
and the count is logged.

## Configuration

Generate a VAPID key pair once, in the theme directory (after
`composer install`):

```bash
cd wordpress/themes/cdcf-headless
php -r 'require "vendor/autoload.php"; print_r(Minishlink\WebPush\VAPID::createVapidKeys());'
```

Define the keys in `wp-config.php`:

```php
define('CDCF_PUSH_VAPID_PUBLIC_KEY', '<publicKey>');
define('CDCF_PUSH_VAPID_PRIVATE_KEY', '<privateKey>');
// Optional; defaults to mailto:info@catholicdigitalcommons.org
define('CDCF_PUSH_VAPID_SUBJECT', 'mailto:info@catholicdigitalcommons.org');
```

If either key is unset the feature is off and nothing is sent. Keep the
private key out of the repository. The PHP extensions `openssl`, `curl` and
`mbstring` must be available. Either `gmp` or `bcmath` is recommended: the
library works without both, but encryption is slower.

Rotating the VAPID keys invalidates every existing subscription (a browser
subscription is bound to the key it was created with). Members must turn the
switch off and on again.

Staging shares the WordPress backend, so a device subscribed on staging
receives the same notifications, and tapping one opens the page on the site
the device was installed from.

## Subscription lifetime

- A row not refreshed for 60 days is skipped and deleted by the next send
  that reaches it.
- Five consecutive failures delete a row.
- A `404` or `410` from the push service deletes it at once.
- Only endpoints on the browsers' push services are accepted (Google FCM,
  Mozilla, Apple, Windows; `CDCF_PUSH_SERVICE_HOSTS` in
  `includes/push/subscriptions.php`), https with no port, so a member
  cannot make WordPress send requests to another host. Sends do not follow
  redirects. A new browser whose push service is not listed is refused with
  `invalid_endpoint` until its host is added.

## Testing

On Android:

1. Sign in on Chrome and turn notifications on from the switch in the header bell's dropdown.
2. Have another member record an event, for example a reply to your review.
3. The notification appears with the event label and project title;
   tapping it opens the workspace at the event.

On an iPhone (iOS 16.4 or later), Web Push works only for a site added to
the Home Screen:

1. Open the site in Safari, tap Share, then Add to Home Screen.
2. Open the app from the Home Screen icon and sign in.
3. Turn notifications on from the header bell's dropdown and accept the prompt.
4. Trigger an event as above, with the app closed.

## Privacy

For the privacy policy: a user's notification choices are stored with their
account. A device's push address is stored to send review
notifications and general notices (a new article in the reader's language,
`new_article`, and the outcome of their translations, `translation_complete`
and `translation_failed`), and deleted on sign-out or when the device turns
them off. Sign-out waits only briefly for that cleanup: when both the browser's
unsubscribe and the server's removal fail, the device can still receive notices
until it is next saved by another member, turned off, or dropped as stale.

The device keeps only a SHA-256 fingerprint of the member who turned them on
(`cdcf_push_wanted_by` in local storage), so that the same member signing in
again gets them back without touching the switch; turning the switch off
removes it, and a different member signing in does not get them. A browser
that will not subscribe without a tap (iPhone) shows "Turned off when you
signed out. Tap to turn them on again." under the switch instead.

Two more keys hold nothing about the member: `cdcf_push_action`, a random id
written by the latest action in any tab (on, off, sign-out), so that it wins
over earlier ones still running, and `cdcf_push_signed_out`, the sign-in time
of the session that signed out last (0 when it had none), so that a tab left
open from before the sign-out does not turn notifications on again. Both times
are the server's, kept in the session cookie, and the browser's clock is never
compared. A session signed in later clears it and gets them back. The mark is
cleared only once that session has saved the device again, so a failed attempt
leaves stale tabs held back.

`cdcf_push_saved_endpoint` holds the device's push address as last saved here,
with a random id written by each save, so that a save that fails in one tab
does not remove a subscription another tab has saved meanwhile. Turning the
switch off and signing out remove it.
