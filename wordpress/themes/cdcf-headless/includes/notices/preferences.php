<?php
/**
 * Which kinds of notification reach a user's phone and email. The bell always
 * shows everything. Only choices that differ from the defaults below are
 * stored, in user meta, so a kind added later starts at its default for
 * everyone. Every push and email asks cdcf_notification_wants(), when it is
 * queued and again when it is sent.
 * Design: docs/superpowers/specs/2026-12-24-notification-settings-design.md.
 *
 *   GET /cdcf/v1/me/notification-settings   { settings: { <kind>: { push, email } } }
 *   PUT /cdcf/v1/me/notification-settings   the same; kinds and channels left out keep their choice
 */

defined('ABSPATH') || exit;

const CDCF_NOTIFICATION_PREFS_META = 'cdcf_notification_prefs';

/** @return array<string, array{push: bool, email: bool}> kind => default, in display order */
function cdcf_notification_defaults(): array {
    return [
        'comments_waiting' => ['push' => true, 'email' => true],
        'comments'         => ['push' => true, 'email' => false],
        'comment_replies'  => ['push' => true, 'email' => true],
        'decisions'        => ['push' => true, 'email' => true],
        'answers'          => ['push' => true, 'email' => true],
        'replies_to_me'    => ['push' => true, 'email' => true],
        'discussion'       => ['push' => true, 'email' => false],
        'reviews'          => ['push' => true, 'email' => false],
        'attachments'      => ['push' => true, 'email' => false],
        'articles'         => ['push' => true, 'email' => false],
        'translations'     => ['push' => true, 'email' => false],
    ];
}

/**
 * The setting that governs an event or notice type; null for a type that is
 * never pushed or emailed.
 *
 * @param bool $to_me The event is a reply to this user's own review.
 */
function cdcf_notification_kind(string $type, bool $to_me = false): ?string {
    return match ($type) {
        'submission_received', 'decision_recorded', 'admin_override' => 'decisions',
        'submitter_answered'                                         => 'answers',
        'reply_posted'                                               => $to_me ? 'replies_to_me' : 'discussion',
        'discussion_posted'                                          => 'discussion',
        'review_posted', 'review_edited', 'vote_changed'             => 'reviews',
        'attachment_added', 'question_sent'                          => 'attachments',
        'comment_waiting'                                            => 'comments_waiting',
        'comment_posted'                                             => 'comments',
        'comment_reply', 'comment_approved'                          => 'comment_replies',
        'new_article'                                                => 'articles',
        'translation_complete', 'translation_failed'                 => 'translations',
        default                                                      => null,
    };
}

/**
 * The stored choices, without anything that is not a known kind, channel and
 * boolean.
 *
 * @return array<string, array<string, bool>>
 */
function cdcf_notification_stored_choices(int $user_id): array {
    $raw = get_user_meta($user_id, CDCF_NOTIFICATION_PREFS_META, true);
    $out = [];
    foreach (cdcf_notification_defaults() as $kind => $channels) {
        foreach (array_keys($channels) as $channel) {
            $choice = is_array($raw) && is_array($raw[$kind] ?? null) ? ($raw[$kind][$channel] ?? null) : null;
            if (is_bool($choice)) {
                $out[$kind][$channel] = $choice;
            }
        }
    }
    return $out;
}

/** @param string $channel `push` or `email` */
function cdcf_notification_wants(int $user_id, string $kind, string $channel): bool {
    $default = cdcf_notification_defaults()[$kind][$channel] ?? null;
    if ($default === null) {
        return false;
    }
    return cdcf_notification_stored_choices($user_id)[$kind][$channel] ?? $default;
}

/** @return list<string> The kinds this user can receive. */
function cdcf_notification_visible_kinds(int $user_id): array {
    $member     = cdcf_review_can($user_id, 'view');
    $translates = cdcf_activity_role($user_id) !== 'none';
    // Comments on their articles reach authors who may no longer write, too.
    $writes     = user_can($user_id, 'edit_posts') || (int) count_user_posts($user_id, 'post', true) > 0;
    return array_values(array_filter(
        array_keys(cdcf_notification_defaults()),
        static fn(string $kind): bool => match ($kind) {
            'articles', 'comment_replies'  => true,
            'comments_waiting', 'comments' => $writes,
            'translations'                 => $translates,
            default                        => $member,
        }
    ));
}

/** @return array<string, array{push: bool, email: bool}> The kinds this user can receive, with their choices. */
function cdcf_notification_settings(int $user_id): array {
    $all = array_replace_recursive(cdcf_notification_defaults(), cdcf_notification_stored_choices($user_id));
    return array_intersect_key($all, array_flip(cdcf_notification_visible_kinds($user_id)));
}

/**
 * Store choices already checked by the caller. Kinds this user cannot receive
 * keep what is stored: a member who loses the seat may get it back.
 *
 * The read and the write hold a per-user lock, so that two saves at the same
 * time cannot undo each other's choices.
 *
 * @param array<string, array<string, bool>> $settings
 * @return bool Whether the choices are stored as asked, read back.
 */
function cdcf_save_notification_settings(int $user_id, array $settings): bool {
    global $wpdb;
    $lock = 'cdcf_notification_prefs_' . $user_id;
    if ((string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $lock, 2)) !== '1') {
        error_log('[cdcf-notice] notification settings lock busy');
        return false;
    }
    try {
        // Read the database, not what this request cached before the lock.
        wp_cache_delete($user_id, 'user_meta');
        $choices = array_replace_recursive(
            cdcf_notification_stored_choices($user_id),
            array_intersect_key($settings, array_flip(cdcf_notification_visible_kinds($user_id)))
        );
        $changed = [];
        foreach (cdcf_notification_defaults() as $kind => $channels) {
            foreach ($channels as $channel => $default) {
                if (($choices[$kind][$channel] ?? $default) !== $default) {
                    $changed[$kind][$channel] = !$default;
                }
            }
        }
        if ($changed === []) {
            delete_user_meta($user_id, CDCF_NOTIFICATION_PREFS_META);
        } else {
            update_user_meta($user_id, CDCF_NOTIFICATION_PREFS_META, $changed);
        }
        // Both answer false for "nothing to change" as well, so read it back.
        wp_cache_delete($user_id, 'user_meta');
        return cdcf_notification_stored_choices($user_id) === $changed;
    } finally {
        $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
    }
}

/** The frontend's notifications page; English has no locale prefix. */
function cdcf_notifications_url(string $lang): string {
    $frontend = defined('CDCF_FRONTEND_URL') ? (string) CDCF_FRONTEND_URL : 'http://localhost:3000';
    return rtrim($frontend, '/') . ($lang === 'en' ? '' : '/' . $lang) . '/notifications';
}

function cdcf_notification_settings_url(string $lang): string {
    return cdcf_notifications_url($lang) . '/settings';
}

/** Args-block sanitizer: clean keys; the values are checked by the handler. */
function cdcf_sanitize_notification_settings($value): array {
    $out = [];
    foreach (is_array($value) ? $value : [] as $kind => $channels) {
        $clean = false;
        if (is_array($channels)) {
            $clean = [];
            foreach ($channels as $channel => $on) {
                $clean[sanitize_key($channel)] = is_bool($on) ? $on : null;
            }
        }
        $out[sanitize_key($kind)] = $clean;
    }
    return $out;
}

function cdcf_rest_notification_settings_get(WP_REST_Request $request) {
    unset($request);
    return rest_ensure_response(['settings' => cdcf_notification_settings(get_current_user_id())]);
}

function cdcf_rest_notification_settings_put(WP_REST_Request $request) {
    $settings = (array) $request['settings'];
    $defaults = cdcf_notification_defaults();
    $valid    = $settings !== [];
    foreach ($settings as $kind => $channels) {
        $valid = $valid && isset($defaults[$kind]) && is_array($channels);
        foreach (is_array($channels) ? $channels : [] as $channel => $on) {
            $valid = $valid && isset($defaults[$kind][$channel]) && is_bool($on);
        }
    }
    if (!$valid) {
        return new WP_Error('invalid_settings', 'Unknown kind or channel, or a choice that is not true or false.', ['status' => 400]);
    }
    $uid = get_current_user_id();
    if (!cdcf_save_notification_settings($uid, $settings)) {
        return new WP_Error('settings_not_saved', 'The settings could not be saved.', ['status' => 500]);
    }
    return rest_ensure_response(['settings' => cdcf_notification_settings($uid)]);
}
