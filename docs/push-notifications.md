# Push notifications

Council and Board members can receive a notification on their phone when a
review event happens. Notifications use Web Push (VAPID) and need no
third-party account. Design:
`docs/superpowers/specs/2026-12-03-push-notifications-design.md`.

## What is sent

The recipients are exactly those of the member emails: a new submission or
referral, the submitter's answer, a recorded decision and an administrator
override reach every member except the one who acted, and a reply reaches
the author of the review it answers. Events recorded by the DB migration
(`backfill`) send nothing.

The payload is `{ title, body, url, tag }`: an event label in the member's
language, the project title, the workspace link and `review-<project id>`.
Nothing from a review or the discussion is ever sent.

Sending goes through the Redis queue (`CDCF_Review_Email_Job`, `push`
payload) and runs inline when the queue is unavailable, never through
WP-Cron. A push failure never affects the email and a push job is never
retried.

## Notices for every signed-in reader

Any signed-in user can turn notifications on at the bottom of the bell, not
only council and Board members. Their devices receive the general notices
(`new_article`, `translation_complete`, `translation_failed`), and the
website refreshes the device's subscription for them too. Review events keep
their own recipients and path.

A phone notice opens the website only when its link is on the website's own
host (`CDCF_FRONTEND_URL`); a link to the CMS, Substack or any other host opens
`/notifications` instead. Its tag is `notice-<kind>-<post id>`, so a notice of
one kind never replaces another's. Notice jobs are not retried, and after one
failed enqueue the rest of the request delivers inline without trying the queue
again.

Each user keeps at most 10 devices (`CDCF_PUSH_MAX_DEVICES_PER_USER`). Saving
another removes the user's devices refreshed longest ago; registering an
endpoint already stored only refreshes it.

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

For the privacy policy: a device's push address is stored to send review
notifications and deleted on sign-out or when the device turns them off.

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
