<?php
/**
 * Publishing activity events to Redis, for the website's live indicator.
 * The website listens on one channel; WordPress only ever publishes.
 * Publishing is best effort: it never throws into its caller, because the
 * status setters run inside translation jobs.
 * Design: docs/superpowers/specs/2026-12-18-translation-activity-design.md.
 */

defined('ABSPATH') || exit;

const CDCF_ACTIVITY_CHANNEL = 'cdcf:activity';

/**
 * The queue plugin's Redis connection, or null when unavailable.
 *
 * soderlind/redis-queue 2.0.1 keeps the connection private in
 * Redis_Queue_Manager::$redis and exposes it through
 * `redis_queue()->queue_manager->get_redis_connection()` (a phpredis `Redis`
 * or a Predis client; both have publish()).
 *
 * @return object|null
 */
function cdcf_activity_redis(): ?object {
    $conn = null;
    try {
        if (function_exists('redis_queue')) {
            $manager = redis_queue()->queue_manager ?? null;
            if (is_object($manager) && method_exists($manager, 'get_redis_connection')) {
                $found = $manager->get_redis_connection();
                $conn  = is_object($found) ? $found : null;
            }
        }
    } catch (\Throwable $e) {
        $conn = null;
    }
    $conn = apply_filters('cdcf_activity_redis', $conn);
    return is_object($conn) ? $conn : null;
}

/**
 * Whether publishing is suspended for the rest of this request; pass a value
 * to set it. A failed publish suspends it: soderlind/redis-queue 2.0.1
 * connects once per request (Redis_Queue_Manager::connect(), 2.5 s timeout)
 * and get_redis_connection() returns that client whatever its state, so a
 * connection lost mid-request can make every further command wait for a
 * reconnect. Events are informative and the next snapshot covers the gap.
 */
function cdcf_activity_publish_suspended(?bool $set = null): bool {
    static $suspended = false;
    if ($set !== null) {
        $suspended = $set;
    }
    return $suspended;
}

/**
 * Publish one event, stamped with the time in (fractional) seconds, so that
 * the website can tell events older than a snapshot from newer ones. False
 * on any failure.
 *
 * @param array<string, mixed> $event
 */
function cdcf_activity_publish(array $event): bool {
    if (cdcf_activity_publish_suspended()) {
        return false;
    }
    try {
        $conn = cdcf_activity_redis();
        if ($conn === null) {
            return false;
        }
        $event['at'] = microtime(true);
        $json        = wp_json_encode($event);
        if (!is_string($json)) {
            return false;
        }
        $conn->publish(CDCF_ACTIVITY_CHANNEL, $json);
        return true;
    } catch (\Throwable $e) {
        // A fixed message: exception text could carry connection details.
        error_log('[cdcf-activity] publish failed; no more events in this request');
        cdcf_activity_publish_suspended(true);
        return false;
    }
}

/**
 * Users to whom the content belongs: an article's or event's author, or the users whose
 * linked bio is any version of this one. Pages and other content have none.
 *
 * @return list<int>
 */
function cdcf_activity_owner_ids(int $original_id): array {
    $type = get_post_type($original_id);
    if (in_array($type, CDCF_AUTHORED_TYPES, true)) {
        $author = (int) get_post_field('post_author', $original_id);
        return $author > 0 ? [$author] : [];
    }
    if ($type !== 'team_member') {
        return [];
    }
    $group = function_exists('pll_get_post_translations') ? pll_get_post_translations($original_id) : [];
    $ids   = array_map('intval', array_values((array) $group));
    $ids[] = $original_id;
    $owners = [];
    foreach (get_users(['meta_key' => 'author_team_member', 'fields' => 'ID']) as $uid) {
        $linked = array_map('intval', (array) get_user_meta((int) $uid, 'author_team_member', true));
        if (array_intersect($linked, $ids) !== []) {
            $owners[] = (int) $uid;
        }
    }
    return $owners;
}

/**
 * The event describing a translation target, read from its meta.
 *
 * @return array<string, mixed>
 */
function cdcf_activity_translation_event(int $target_id): array {
    $original_id = (int) get_post_meta($target_id, '_cdcf_translation_source', true);
    if ($original_id <= 0 && function_exists('pll_get_post') && function_exists('pll_default_language')) {
        $original_id = (int) pll_get_post($target_id, (string) pll_default_language('slug'));
        if ($original_id === $target_id) {
            $original_id = 0;
        }
    }
    $status = (string) get_post_meta($target_id, CDCF_TRANSLATION_STATUS_META_KEY, true);
    return [
        'type'        => 'translation',
        'post_id'     => $target_id,
        'original_id' => $original_id,
        'post_type'   => (string) get_post_type($target_id),
        'lang'        => function_exists('pll_get_post_language') ? (string) pll_get_post_language($target_id) : '',
        'status'      => $status !== '' ? $status : 'unknown',
        'step'        => (int) get_post_meta($target_id, '_cdcf_translation_step', true),
        'steps'       => (int) get_post_meta($target_id, '_cdcf_translation_steps', true),
        'step_at'     => (int) get_post_meta($target_id, '_cdcf_translation_step_at', true),
        'attempt'     => (int) get_post_meta($target_id, '_cdcf_translation_attempt', true),
        'error'       => (string) get_post_meta($target_id, CDCF_TRANSLATION_ERROR_META_KEY, true),
        'owner_ids'   => $original_id > 0 ? cdcf_activity_owner_ids($original_id) : [],
    ];
}

/** Listener for `cdcf_translation_status_changed`. */
function cdcf_activity_on_status_changed(int $post_id, string $status): void {
    try {
        $event = cdcf_activity_translation_event($post_id);
    } catch (\Throwable $e) {
        return;
    }
    // The status just written wins over what the meta read back.
    $event['status'] = $status;
    cdcf_activity_publish($event);
}
