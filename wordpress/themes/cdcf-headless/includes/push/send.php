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

/** Event type => title in a language; null for a type that is not notified. */
function cdcf_push_review_label(string $type, string $lang): ?string {
    $labels = cdcf_push_review_labels();
    return $labels[$lang][$type] ?? $labels['en'][$type] ?? null;
}

/**
 * @return array{title:string, body:string, url:string, tag:string}|null
 *   null when the event or project is gone, its type is not notified, or
 *   the user is no longer a member.
 */
function cdcf_push_review_payload(int $user_id, int $event_id): ?array {
    $event = cdcf_review_get_event($event_id);
    if (!$event || !get_post($event['project_id']) || !cdcf_review_can($user_id, 'view')) {
        return null;
    }
    $lang  = cdcf_review_user_language($user_id);
    $type  = $event['type'] === 'submission_received' && cdcf_review_is_referral($event['project_id'])
        ? 'referral_received'
        : $event['type'];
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
function cdcf_push_transmit(array $subscription, string $json): int {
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
        ], ['TTL' => CDCF_PUSH_TTL, 'urgency' => 'high'], 10, ['allow_redirects' => false]);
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
 * Push one event to every device of one member now.
 *
 * @return 'sent'|'skipped'|'failed' 'sent' when any device got it.
 */
function cdcf_push_deliver_review(int $user_id, int $event_id): string {
    // Keys removed after the job was queued: not a device failure.
    if (!cdcf_push_enabled()) {
        return 'skipped';
    }
    $payload = cdcf_push_review_payload($user_id, $event_id);
    if ($payload === null) {
        return 'skipped';
    }
    $json = (string) wp_json_encode($payload);
    $any_sent = false;
    $any_failed = false;
    $cutoff = time() - CDCF_PUSH_STALE_DAYS * DAY_IN_SECONDS;
    foreach (cdcf_push_user_subscriptions($user_id) as $sub) {
        $refreshed = strtotime($sub['refreshed_at'] . ' UTC');
        if ($refreshed === false || $refreshed < $cutoff) {
            cdcf_push_delete_if_stale($sub['id'], gmdate('Y-m-d H:i:s', $cutoff));
            continue;
        }
        $status = cdcf_push_transmit($sub, $json);
        if ($status >= 200 && $status < 300) {
            cdcf_push_record_result($sub['id'], true);
            $any_sent = true;
        } elseif ($status === 404 || $status === 410) {
            cdcf_push_delete_by_id($sub['id']);
        } else {
            cdcf_push_record_result($sub['id'], false);
            $any_failed = true;
        }
    }
    return $any_sent ? 'sent' : ($any_failed ? 'failed' : 'skipped');
}

/**
 * Queue (or, without the queue, run) one member's push for an event.
 *
 * @return 'queued'|'sent'|'skipped'|'failed'
 */
function cdcf_push_send_review(int $user_id, int $event_id): string {
    // No devices: nothing to send, so no queue record either.
    if (!cdcf_push_enabled() || cdcf_push_user_subscriptions($user_id) === []) {
        return 'skipped';
    }
    if (cdcf_review_enqueue_email(['push' => ['user_id' => $user_id, 'event_id' => $event_id]])) {
        return 'queued';
    }
    return cdcf_push_deliver_review($user_id, $event_id);
}
