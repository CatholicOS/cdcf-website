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

/** Seconds, for the inline budget. */
function cdcf_push_clock(): float {
    return microtime(true);
}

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
 * Send one JSON payload to every device of one user now, dropping devices
 * that are stale or gone.
 *
 * @return 'sent'|'skipped'|'failed' 'sent' when any device got it.
 */
function cdcf_push_deliver_json(int $user_id, string $json): string {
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
function cdcf_push_deliver_review(int $user_id, int $event_id): string {
    // Keys removed after the job was queued: not a device failure.
    if (!cdcf_push_enabled()) {
        return 'skipped';
    }
    $payload = cdcf_push_review_payload($user_id, $event_id);
    if ($payload === null) {
        return 'skipped';
    }
    return cdcf_push_deliver_json($user_id, (string) wp_json_encode($payload));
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

/** Notice kinds that are pushed here, in every language. */
function cdcf_push_notice_kinds(): array {
    return ['new_article', 'translation_complete', 'translation_failed'];
}

/**
 * @return array{title:string, body:string, url:string, tag:string}|null
 *   null when the row is not that user's, is gone, or its kind has no label.
 */
function cdcf_push_notice_payload(int $user_id, int $notice_id): ?array {
    global $wpdb;
    $table = cdcf_notifications_table();
    $row   = $wpdb->get_row(
        $wpdb->prepare("SELECT id, user_id, kind, post_id, data FROM {$table} WHERE id = %d", $notice_id),
        ARRAY_A
    );
    if (!is_array($row) || (int) $row['user_id'] !== $user_id) {
        return null;
    }
    $lang   = cdcf_reader_language($user_id);
    $labels = cdcf_push_notice_labels();
    $kind   = (string) $row['kind'];
    $title  = $labels[$lang][$kind] ?? $labels['en'][$kind] ?? null;
    if ($title === null) {
        return null;
    }
    $data = json_decode((string) $row['data'], true);
    $data = is_array($data) ? $data : [];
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
        'tag'   => 'notice-' . $kind . '-' . (int) $row['post_id'],
    ];
}

/**
 * Push one general notice to every device of its recipient now.
 *
 * @return 'sent'|'skipped'|'failed'
 */
function cdcf_push_deliver_notice(int $user_id, int $notice_id): string {
    if (!cdcf_push_enabled()) {
        return 'skipped';
    }
    $payload = cdcf_push_notice_payload($user_id, $notice_id);
    if ($payload === null) {
        return 'skipped';
    }
    return cdcf_push_deliver_json($user_id, (string) wp_json_encode($payload));
}

/**
 * Queue (or, without the queue, deliver now) a push of a general notice to
 * each recipient who has a device. Hooked on `cdcf_notification_written`.
 * Inline delivery stops after CDCF_PUSH_INLINE_BUDGET_SECONDS.
 *
 * @param list<int>        $user_ids
 * @param array<int, int>  $ids_by_user user id => notice id
 */
function cdcf_push_send_notices(string $kind, int $post_id, array $user_ids, array $ids_by_user = []): void {
    unset($post_id);
    if (!in_array($kind, cdcf_push_notice_kinds(), true) || !cdcf_push_enabled()) {
        return;
    }
    $started = null;
    $skipped = 0;
    foreach (array_unique(array_map('intval', $user_ids)) as $user_id) {
        $notice_id = (int) ($ids_by_user[$user_id] ?? 0);
        if ($user_id <= 0 || $notice_id <= 0 || cdcf_push_user_subscriptions($user_id) === []) {
            continue;
        }
        if (cdcf_notice_enqueue(['push' => ['user_id' => $user_id, 'notice_id' => $notice_id]])) {
            continue;
        }
        $started ??= cdcf_push_clock();
        if (cdcf_push_clock() - $started >= CDCF_PUSH_INLINE_BUDGET_SECONDS) {
            $skipped++;
            continue;
        }
        try {
            cdcf_push_deliver_notice($user_id, $notice_id);
        } catch (\Throwable $e) {
            // Fixed message: exception text can carry the endpoint.
            error_log('[cdcf-push] inline notice raised an error');
        }
    }
    if ($skipped > 0) {
        error_log(sprintf('[cdcf-push] inline push time budget spent; %d pushes skipped', $skipped));
    }
}
