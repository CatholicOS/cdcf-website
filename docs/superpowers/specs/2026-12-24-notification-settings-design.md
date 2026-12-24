# Notification settings and removing notifications: design

Date: 2026-12-24. Builds on PR #486 (every review event is pushed).

## Why

The bell shows everything and interrupts nobody. Phone notifications and
emails do interrupt, and today nobody can choose which they get: the phone
switch is all or nothing, and emails cannot be turned off. The bell also only
grows: a notification can be marked read but never cleared away.

## Goals

- Each signed-in user chooses, per kind of notification, whether it reaches
  their phone and whether it reaches their email.
- A user can remove a notification from their own list.
- The site explains both, for anyone who asks.

## Non-goals

- Turning off bell notifications. The page says the bell always shows
  everything.
- Different choices per device, daily digests, or choices per project.
- Removing in bulk, undoing a removal, or purging old rows.
- Emails to submitters, donors or the admin inbox. They are not affected.

## Anti-goals

- Anyone getting more or less than before without having changed a setting.
- A removed notification coming back.
- An email or push carrying review or discussion text.

## The settings

| Setting (key)                               | Events                                                                       | Phone | Email | Shown to                    |
| ------------------------------------------- | ---------------------------------------------------------------------------- | ----- | ----- | --------------------------- |
| Submissions and decisions (`decisions`)     | `submission_received` (and referrals), `decision_recorded`, `admin_override` | on    | on    | council and Board           |
| Submitter's answers (`answers`)             | `submitter_answered`                                                         | on    | on    | council and Board           |
| Replies to my reviews (`replies_to_me`)     | `reply_posted` on the user's own review                                      | on    | on    | council and Board           |
| Discussion and other replies (`discussion`) | `discussion_posted`, any other `reply_posted`                                | on    | off   | council and Board           |
| Reviews and votes (`reviews`)               | `review_posted`, `review_edited`, `vote_changed`                             | on    | off   | council and Board           |
| Attachments and questions (`attachments`)   | `attachment_added`, `question_sent`                                          | on    | off   | council and Board           |
| New articles (`articles`)                   | `new_article`                                                                | on    | off   | everyone                    |
| My translations (`translations`)            | `translation_complete`, `translation_failed`                                 | on    | off   | users with an activity role |

The columns are the defaults: what people receive once #486 is live.

## Approaches

1. **One user-meta record with only the changed choices (chosen).** Defaults
   live in code, so a kind added later works for everyone at once, and users
   who never open the page store nothing.
2. A settings table with a row per user, kind and channel. Easier to query in
   bulk, but adds a schema and migration for a value always read per user.
3. Choices kept on each device. Fits the phone switch, but cannot govern email
   and would have to be repeated on every device.

For removal, **hiding the row** was chosen over deleting it. When council
membership changes, `cdcf_review_catch_up_notifications()` adds back every
review notification a member lacks, so a deleted one would return. The
new-article job likewise reads existing rows to see who has been told.

## Design

### Choices (WordPress)

- `includes/notices/preferences.php` holds the kinds, their defaults, the map
  from event to kind, and `cdcf_notification_wants($user_id, $kind, $channel)`.
- Stored in user meta `cdcf_notification_prefs`. A missing or malformed value
  reads as the defaults.
- `GET /cdcf/v1/me/notification-settings` returns the kinds the caller may see,
  with both choices. `PUT` takes the same shape and refuses unknown kinds,
  unknown channels and non-boolean values with `400`. Any signed-in user, own
  settings only. A kind the caller cannot see is left as stored.
- Checked when queuing and again when sending, so a choice made in between
  counts.

### Emails

- Review emails go to every member except the actor who wants that kind by
  email. The kinds without an email today get a short one in all six languages:
  who did what, the project title and a link.
- `new_article`, `translation_complete` and `translation_failed` get emails in
  the reader's language, to those who turned them on.
- General notice emails use the retrying email job, holding only the user and
  notice ids. The notice job stays without retries.
- Every email covered by the settings ends with a link to the settings page.
- Migrated and backfilled events behave as now.

### Removing a notification

- Both notification tables get a nullable `hidden_at` column through their
  versioned upgrades. Lists leave out hidden rows. Removing also marks the row
  read, so unread counts need no change.
- `POST /cdcf/v1/notifications/remove` (`ids`) and
  `POST /cdcf/v1/review/inbox/remove` (`event_ids`), at most 200, for the
  caller's own rows only.

### Website

- New page `/[lang]/notifications/settings`: the table above, one Save button,
  and the phone switch for this device. It is linked from the account menu, the
  bell and the notifications page. Where phone notifications are off or
  unavailable on this device, the page says so, and the choices still save.
- A Remove button on each row of `/notifications` and `/review/inbox`, beside
  the link and not inside it, usable by keyboard. The row goes once the server
  confirms; on failure it stays, with a message. The bell's short list has no
  Remove button, but a removed notification disappears from it too.
- Help text on the notifications page: "Removing a notification only clears it
  from your list. The review, discussion or article is not affected, and other
  members still see theirs."
- All text in `messages/*.json`, six languages.

### Documentation

`docs/push-notifications.md`, `AGENTS.md`, and the privacy section, since the
choices are stored with the account.

## Tests

- Defaults reproduce the recipients of #486 for every event type.
- A choice is honoured at queue time and at send time, per channel.
- A reply counts as "to me" only for the review's author.
- A removed review notification stays removed after a membership change.
- No user can read or change another user's settings or rows.
- Page, Remove button and API routes: success, failure and expired session.

## Left to the builder

Exact wording, layout details, and splitting the work into commits. Delivery is
two PRs: settings first, then removal.
