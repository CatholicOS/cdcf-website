<?php
/**
 * Council review — email and push to members (spec: Notifications).
 * The bell shows every event. Which ones are also pushed or emailed is each
 * member's choice (includes/notices/preferences.php), one message each,
 * through the Redis queue when it is available. A queued job holds only the
 * user and event ids: the address and the text are worked out when it runs,
 * after checking membership and the choice again.
 */

defined('ABSPATH') || exit;

const CDCF_REVIEW_LANGUAGES = ['en', 'it', 'es', 'fr', 'pt', 'de'];

/** cdcf_review_event_recorded listener. */
function cdcf_review_email_members_on_event($event_id, $project_id, $type, $actor_user_id, $entry_id = null, $data = []): void {
    unset($project_id);
    if (is_array($data) && !empty($data['backfill'])) {
        // The DB v2 migration's record of earlier publishes: bell only.
        return;
    }
    $actor      = $actor_user_id === null ? null : (int) $actor_user_id;
    $entry      = $entry_id === null ? null : (int) $entry_id;
    $recipients = cdcf_review_member_recipients((string) $type, $actor, $entry, 'email');
    foreach ($recipients as $uid) {
        // Sent inline when the queue is unavailable: a mailer that throws
        // must not fail the request that recorded the event (it has already
        // been applied) nor stop the other recipients' emails.
        try {
            cdcf_review_send_member_email($uid, (int) $event_id);
        } catch (\Throwable $e) {
            // A fixed message: exception text can carry addresses or SMTP details.
            error_log('[cdcf-review] member email raised an error: ' . (string) $type);
        }
    }
    // Pushes go out after every email: a push never delays or affects an
    // email, and its failure is only logged. Pushes sent inline (the queue is down) share one time
    // budget, so that they never hold up the request that recorded the event.
    $push_to = cdcf_review_member_recipients((string) $type, $actor, $entry, 'push');
    $budget  = $push_to === [] ? null : cdcf_push_inline_budget_start();
    foreach ($push_to as $uid) {
        try {
            cdcf_push_send_review($uid, (int) $event_id, $budget);
        } catch (\Throwable $e) {
            error_log('[cdcf-push] notification raised an error: ' . (string) $type);
        }
    }
    if ($budget !== null && $budget->skipped > 0) {
        error_log(sprintf('[cdcf-push] inline push time budget spent; %d pushes skipped', $budget->skipped));
    }
}

/**
 * Every member but the actor who wants this event on this channel.
 *
 * @param string $channel `push` or `email`
 * @return list<int>
 */
function cdcf_review_member_recipients(string $type, ?int $actor, ?int $entry_id, string $channel): array {
    $answered = $type === 'reply_posted' && $entry_id !== null ? cdcf_review_reply_parent_author($entry_id) : null;
    return array_values(array_filter(
        cdcf_review_member_user_ids(),
        static fn(int $uid): bool => $uid !== $actor && cdcf_review_member_wants($type, $uid === $answered, $uid, $channel)
    ));
}

/** @param bool $to_me The event is a reply to this member's own review. */
function cdcf_review_member_wants(string $type, bool $to_me, int $user_id, string $channel): bool {
    $kind = cdcf_notification_kind($type, $to_me);
    return $kind !== null && cdcf_notification_wants($user_id, $kind, $channel);
}

/** Whether the event is a reply to this member's own review. */
function cdcf_review_event_to_user(array $event, int $user_id): bool {
    return $event['type'] === 'reply_posted' && $event['entry_id'] !== null
        && cdcf_review_reply_parent_author((int) $event['entry_id']) === $user_id;
}

/** The key of the event's push title and email text, as this member reads it. */
function cdcf_review_event_wording(array $event, int $user_id): string {
    if ($event['type'] === 'submission_received' && cdcf_review_is_referral($event['project_id'])) {
        return 'referral_received';
    }
    return cdcf_review_event_to_user($event, $user_id) ? 'reply_posted_to_you' : $event['type'];
}

/** @return 'queued'|'sent'|'failed'|'skipped' */
function cdcf_review_send_member_email(int $user_id, int $event_id): string {
    if (cdcf_review_enqueue_email(['member' => ['user_id' => $user_id, 'event_id' => $event_id]])) {
        return 'queued';
    }
    return cdcf_review_deliver_member_email($user_id, $event_id);
}

/**
 * Build and send one member email now. 'skipped' (not a failure, so the
 * queue does not retry) when the event is gone, its type is not emailed,
 * the project is gone, or the user is no longer a member, turned these
 * emails off, or has no valid address.
 *
 * @return 'sent'|'failed'|'skipped'
 */
function cdcf_review_deliver_member_email(int $user_id, int $event_id): string {
    $event = cdcf_review_get_event($event_id);
    $user  = get_userdata($user_id);
    if (!$event || !get_post($event['project_id']) || !$user || !is_email((string) $user->user_email)
        || !cdcf_review_can($user_id, 'view')
        || !cdcf_review_member_wants($event['type'], cdcf_review_event_to_user($event, $user_id), $user_id, 'email')) {
        return 'skipped';
    }
    $lang  = cdcf_review_user_language($user_id);
    $actor = $event['actor_user_id'] !== null ? get_userdata($event['actor_user_id']) : null;
    $mail  = cdcf_review_render_member_email(cdcf_review_event_wording($event, $user_id), $lang, [
        // Raw title: get_the_title() would HTML-escape it for a text email.
        'title'   => (string) get_post_field('post_title', $event['project_id']),
        'actor'   => $actor ? (string) $actor->display_name : cdcf_review_member_email_someone($lang),
        'outcome' => (string) ($event['data']['decision'] ?? ''),
        'link'    => cdcf_review_workspace_url($event['project_id'], $lang)
            . cdcf_review_event_fragment($event),
        'settings' => cdcf_notification_settings_url($lang),
    ]);
    if ($mail === null) {
        return 'skipped';
    }
    if (!wp_mail((string) $user->user_email, $mail['subject'], $mail['body'])) {
        // Never log the address.
        error_log('[cdcf-review] member email could not be sent: ' . $event['type']);
        return 'failed';
    }
    return 'sent';
}

function cdcf_review_user_language(int $user_id): string {
    $lang = substr((string) get_user_locale($user_id), 0, 2);
    return in_array($lang, CDCF_REVIEW_LANGUAGES, true) ? $lang : 'en';
}

/**
 * Where in the workspace an event's link lands, matching inboxHref() in
 * lib/review-inbox.ts: the entry when the event has one (a reply, the
 * submitter's answer), the decision card for a decision, else the top.
 */
function cdcf_review_event_fragment(array $event): string {
    if (!empty($event['entry_id'])) {
        return '#entry-' . (int) $event['entry_id'];
    }
    return in_array($event['type'], ['decision_recorded', 'admin_override'], true) ? '#decision' : '';
}

/** The workspace on the frontend; English has no locale prefix. */
function cdcf_review_workspace_url(int $project_id, string $lang, ?int $entry_id = null): string {
    $frontend = defined('CDCF_FRONTEND_URL') ? (string) CDCF_FRONTEND_URL : 'http://localhost:3000';
    return rtrim($frontend, '/') . ($lang === 'en' ? '' : '/' . $lang) . '/review/' . $project_id
        . ($entry_id ? '#entry-' . $entry_id : '');
}
