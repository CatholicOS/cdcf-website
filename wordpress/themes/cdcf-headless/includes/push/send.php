<?php
/**
 * Web Push — sending review notifications to members' devices.
 *
 * Recipients are exactly those of the member emails; the payload holds
 * only a label, the project title and the workspace link. Endpoints and
 * keys are never logged. Design:
 * docs/superpowers/specs/2026-12-03-push-notifications-design.md.
 */

defined('ABSPATH') || exit;

const CDCF_PUSH_TTL = 86400;
/**
 * Seconds one fanout may spend pushing inline when the queue is down. The
 * bell notices are already written; pushes past the budget are skipped, so
 * that a queue outage never holds up publishing or a translation round.
 */
const CDCF_PUSH_INLINE_BUDGET_SECONDS = 5;
/** Seconds one push request may take. */
const CDCF_PUSH_REQUEST_TIMEOUT_SECONDS = 10.0;
/** Under an inline budget, a device is skipped when less than this is left. */
const CDCF_PUSH_MIN_REQUEST_SECONDS = 1.0;

/** Seconds, for the inline budget. */
function cdcf_push_clock(): float {
    return microtime(true);
}

/**
 * The time left to one inline fanout, shared by every recipient and device
 * it reaches, and how many device pushes it skipped. Queued delivery has none.
 */
final class CDCF_Push_Inline_Budget {
    public float $deadline;
    public int $skipped = 0;

    public function __construct(float $deadline) {
        $this->deadline = $deadline;
    }

    public function remaining(): float {
        return $this->deadline - cdcf_push_clock();
    }
}

/** A budget that ends CDCF_PUSH_INLINE_BUDGET_SECONDS from now. */
function cdcf_push_inline_budget_start(): CDCF_Push_Inline_Budget {
    return new CDCF_Push_Inline_Budget(cdcf_push_clock() + CDCF_PUSH_INLINE_BUDGET_SECONDS);
}

/** Event type => title in a language; null for a type that is not notified. */
function cdcf_push_review_label(string $type, string $lang): ?string {
    $labels = cdcf_push_review_labels();
    return $labels[$lang][$type] ?? $labels['en'][$type] ?? null;
}

/**
 * @return array{title:string, body:string, url:string, tag:string}|null
 *   null when the event or project is gone, its type is not notified, or
 *   the user is no longer a member or turned it off.
 */
function cdcf_push_review_payload(int $user_id, int $event_id): ?array {
    $event = cdcf_review_get_event($event_id);
    if (!$event || !get_post($event['project_id']) || !cdcf_review_can($user_id, 'view')
        || !cdcf_review_member_wants($event['type'], cdcf_review_event_to_user($event, $user_id), $user_id, 'push')) {
        return null;
    }
    $lang  = cdcf_review_user_language($user_id);
    $type  = cdcf_review_event_wording($event, $user_id);
    $label = cdcf_push_review_label($type, $lang);
    if ($label === null) {
        return null;
    }
    return [
        'title' => $label,
        // Raw title, as in the member emails.
        'body'  => (string) get_post_field('post_title', $event['project_id']),
        'url'   => cdcf_review_workspace_url($event['project_id'], $lang) . cdcf_review_event_fragment($event),
        'tag'   => 'review-' . $event['project_id'],
    ];
}

/**
 * The library subscription for a stored row. aes128gcm (RFC 8291) is
 * required: the library's legacy aesgcm default is rejected by Apple.
 *
 * @param array{endpoint:string, p256dh:string, auth:string} $row
 */
function cdcf_push_build_subscription(array $row): \Minishlink\WebPush\Subscription {
    return \Minishlink\WebPush\Subscription::create([
        'endpoint'        => $row['endpoint'],
        'keys'            => ['p256dh' => $row['p256dh'], 'auth' => $row['auth']],
        'contentEncoding' => 'aes128gcm',
    ]);
}

/**
 * The only function that touches minishlink/web-push. Returns the push
 * service's HTTP status, 0 on a transport error or when the library or
 * keys are absent.
 *
 * @param array{endpoint:string, p256dh:string, auth:string} $subscription
 */
function cdcf_push_transmit(array $subscription, string $json, float $timeout = CDCF_PUSH_REQUEST_TIMEOUT_SECONDS): int {
    if (!class_exists(\Minishlink\WebPush\WebPush::class) || !cdcf_push_enabled()) {
        return 0;
    }
    // Checked again here: rows saved before the allowlist existed.
    if (!cdcf_push_endpoint_allowed((string) ($subscription['endpoint'] ?? ''))) {
        return 0;
    }
    try {
        $webPush = new \Minishlink\WebPush\WebPush([
            'VAPID' => [
                'subject'    => defined('CDCF_PUSH_VAPID_SUBJECT') ? (string) CDCF_PUSH_VAPID_SUBJECT : 'mailto:info@catholicdigitalcommons.org',
                'publicKey'  => cdcf_push_public_key(),
                'privateKey' => (string) CDCF_PUSH_VAPID_PRIVATE_KEY,
            ],
        ], ['TTL' => CDCF_PUSH_TTL, 'urgency' => 'high'], null, ['allow_redirects' => false, 'timeout' => $timeout]);
        $report = $webPush->sendOneNotification(
            cdcf_push_build_subscription($subscription),
            $json
        );
        $response = $report->getResponse();
        return $response ? (int) $response->getStatusCode() : 0;
    } catch (\Throwable $e) {
        // Fixed message: exception text can carry the endpoint.
        error_log('[cdcf-push] transmit raised an error');
        return 0;
    }
}

/**
 * Send one JSON payload to every device of one user now, dropping devices
 * that are stale or gone. Under an inline budget each request gets at most
 * the time left, and a device is skipped (and counted) once less than
 * CDCF_PUSH_MIN_REQUEST_SECONDS is left.
 *
 * @return 'sent'|'skipped'|'failed' 'sent' when any device got it.
 */
function cdcf_push_deliver_json(int $user_id, string $json, ?CDCF_Push_Inline_Budget $budget = null): string {
    $any_sent = false;
    $any_failed = false;
    $cutoff = time() - CDCF_PUSH_STALE_DAYS * DAY_IN_SECONDS;
    foreach (cdcf_push_user_subscriptions($user_id) as $sub) {
        $refreshed = strtotime($sub['refreshed_at'] . ' UTC');
        if ($refreshed === false || $refreshed < $cutoff) {
            cdcf_push_delete_if_stale($sub['id'], gmdate('Y-m-d H:i:s', $cutoff));
            continue;
        }
        $timeout = CDCF_PUSH_REQUEST_TIMEOUT_SECONDS;
        if ($budget !== null) {
            $remaining = $budget->remaining();
            if ($remaining < CDCF_PUSH_MIN_REQUEST_SECONDS) {
                $budget->skipped++;
                continue;
            }
            $timeout = min($timeout, $remaining);
        }
        $status = cdcf_push_transmit($sub, $json, $timeout);
        if ($status >= 200 && $status < 300) {
            cdcf_push_record_result($sub, true);
            $any_sent = true;
        } elseif ($status === 404 || $status === 410) {
            cdcf_push_delete_by_id($sub);
        } else {
            cdcf_push_record_result($sub, false);
            $any_failed = true;
        }
    }
    return $any_sent ? 'sent' : ($any_failed ? 'failed' : 'skipped');
}

/**
 * Push one event to every device of one member now.
 *
 * @return 'sent'|'skipped'|'failed' 'sent' when any device got it.
 */
function cdcf_push_deliver_review(int $user_id, int $event_id, ?CDCF_Push_Inline_Budget $budget = null): string {
    // Keys removed after the job was queued: not a device failure.
    if (!cdcf_push_enabled()) {
        return 'skipped';
    }
    $payload = cdcf_push_review_payload($user_id, $event_id);
    if ($payload === null) {
        return 'skipped';
    }
    return cdcf_push_deliver_json($user_id, (string) wp_json_encode($payload), $budget);
}

/**
 * Queue (or, without the queue, run) one member's push for an event. An
 * inline push spends the given budget, shared by the event's recipients.
 *
 * @return 'queued'|'sent'|'skipped'|'failed'
 */
function cdcf_push_send_review(int $user_id, int $event_id, ?CDCF_Push_Inline_Budget $budget = null): string {
    // No devices: nothing to send, so no queue record either.
    $subscriptions = cdcf_push_enabled() ? cdcf_push_user_subscriptions($user_id) : [];
    if ($subscriptions === []) {
        return 'skipped';
    }
    if (cdcf_review_enqueue_email(['push' => ['user_id' => $user_id, 'event_id' => $event_id]])) {
        return 'queued';
    }
    if ($budget !== null && $budget->remaining() <= 0) {
        $budget->skipped += count($subscriptions);
        return 'skipped';
    }
    return cdcf_push_deliver_review($user_id, $event_id, $budget);
}

/** Notice kinds that are pushed here, in every language. */
function cdcf_push_notice_kinds(): array {
    return ['new_article', 'translation_complete', 'translation_failed', ...CDCF_COMMENT_NOTICES];
}

/**
 * @return array{title:string, body:string, url:string, tag:string}|null
 *   null when the row is not that user's, is gone, its kind has no label, or
 *   the user turned it off.
 */
function cdcf_push_notice_payload(int $user_id, int $notice_id): ?array {
    $notice  = cdcf_notification_get($user_id, $notice_id);
    $setting = $notice === null ? null : cdcf_notification_kind($notice['kind']);
    if ($setting === null || !cdcf_notification_wants($user_id, $setting, 'push')
        || !cdcf_comment_notice_still_true($notice['kind'], $notice['data'], $user_id)) {
        return null;
    }
    $lang   = cdcf_reader_language($user_id);
    $labels = cdcf_push_notice_labels();
    $kind   = $notice['kind'];
    $title  = $labels[$lang][$kind] ?? $labels['en'][$kind] ?? null;
    if ($title === null) {
        return null;
    }
    $data = $notice['data'];
    $link = (string) ($data['link'] ?? '');
    $host = strtolower((string) parse_url($link, PHP_URL_HOST));
    $site = strtolower((string) parse_url(
        defined('CDCF_FRONTEND_URL') ? (string) CDCF_FRONTEND_URL : 'http://localhost:3000',
        PHP_URL_HOST
    ));
    if ($host === '' || $host !== $site || !preg_match('~^https?://~i', $link)) {
        // The service worker puts only the path on the website's own origin,
        // so a link to the CMS, Substack or any other host would 404.
        $link = ($lang === 'en' ? '' : '/' . $lang) . '/notifications';
    }
    return [
        'title' => $title,
        'body'  => (string) ($data['title'] ?? ''),
        'url'   => $link,
        // A new one with the same tag replaces the last: comments each have their own.
        'tag'   => 'notice-' . $kind . '-' . $notice['post_id'] . (isset($data['comment']) ? '-' . (int) $data['comment'] : ''),
    ];
}

/**
 * Push one general notice to every device of its recipient now.
 *
 * @return 'sent'|'skipped'|'failed'
 */
function cdcf_push_deliver_notice(int $user_id, int $notice_id, ?CDCF_Push_Inline_Budget $budget = null): string {
    if (!cdcf_push_enabled()) {
        return 'skipped';
    }
    $payload = cdcf_push_notice_payload($user_id, $notice_id);
    if ($payload === null) {
        return 'skipped';
    }
    return cdcf_push_deliver_json($user_id, (string) wp_json_encode($payload), $budget);
}

/**
 * Queue (or, without the queue, deliver now) a push of a general notice to
 * each recipient who has a device. Hooked on `cdcf_notification_written`.
 * Inline delivery shares one CDCF_PUSH_INLINE_BUDGET_SECONDS budget across
 * every recipient and device.
 *
 * @param list<int>        $user_ids
 * @param array<int, int>  $ids_by_user user id => notice id
 */
function cdcf_push_send_notices(string $kind, int $post_id, array $user_ids, array $ids_by_user = []): void {
    unset($post_id);
    if (!in_array($kind, cdcf_push_notice_kinds(), true) || !cdcf_push_enabled()) {
        return;
    }
    $setting = (string) cdcf_notification_kind($kind);
    $budget  = null;
    foreach (array_unique(array_map('intval', $user_ids)) as $user_id) {
        $notice_id = (int) ($ids_by_user[$user_id] ?? 0);
        $subscriptions = $user_id > 0 && $notice_id > 0 && cdcf_notification_wants($user_id, $setting, 'push') ? cdcf_push_user_subscriptions($user_id) : [];
        if ($subscriptions === []) {
            continue;
        }
        if (cdcf_notice_enqueue(['push' => ['user_id' => $user_id, 'notice_id' => $notice_id]])) {
            continue;
        }
        $budget ??= cdcf_push_inline_budget_start();
        if ($budget->remaining() <= 0) {
            $budget->skipped += count($subscriptions);
            continue;
        }
        try {
            cdcf_push_deliver_notice($user_id, $notice_id, $budget);
        } catch (\Throwable $e) {
            // Fixed message: exception text can carry the endpoint.
            error_log('[cdcf-push] inline notice raised an error');
        }
    }
    if ($budget !== null && $budget->skipped > 0) {
        error_log(sprintf('[cdcf-push] inline push time budget spent; %d pushes skipped', $budget->skipped));
    }
}
