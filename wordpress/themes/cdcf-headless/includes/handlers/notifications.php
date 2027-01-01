<?php
/**
 * REST handlers for the caller's general notifications.
 *
 *   GET  /cdcf/v1/notifications?unread=&page=   the caller's notifications (paged)
 *   GET  /cdcf/v1/notifications/count           unread total
 *   POST /cdcf/v1/notifications/read            mark ids (at most 200), or all, read
 *   POST /cdcf/v1/notifications/remove          remove ids (at most 200) from the caller's list
 *
 * Request fields are sanitized by the args blocks in functions.php.
 */

defined('ABSPATH') || exit;

const CDCF_NOTIFICATIONS_READ_MAX = 200;

function cdcf_rest_notifications_permission(): bool {
    return is_user_logged_in();
}

function cdcf_rest_notifications_list(WP_REST_Request $request) {
    $page = max(1, (int) $request['page']);
    $out  = cdcf_notifications_list(get_current_user_id(), $page, (bool) $request['unread']);
    if ($out === null) {
        return new WP_Error('list_failed', 'The notifications could not be read.', ['status' => 500]);
    }
    return rest_ensure_response([
        'items'    => cdcf_comment_notice_names($out['items'], get_current_user_id()),
        'page'     => $page,
        'has_more' => $out['has_more'],
        'unread'   => $out['unread'],
    ]);
}

function cdcf_rest_notifications_count(WP_REST_Request $request) {
    unset($request);
    return rest_ensure_response(['unread' => cdcf_notifications_unread(get_current_user_id())]);
}

function cdcf_rest_notifications_read(WP_REST_Request $request) {
    $uid = get_current_user_id();
    $all = (bool) $request['all'];
    $ids = (array) $request['ids'];
    if (count($ids) > CDCF_NOTIFICATIONS_READ_MAX) {
        return new WP_Error('invalid_input', 'At most ' . CDCF_NOTIFICATIONS_READ_MAX . ' ids at once.', ['status' => 400]);
    }
    if (!$all && !$ids) {
        return new WP_Error('invalid_input', 'Pass ids or all.', ['status' => 400]);
    }
    if (cdcf_notifications_mark_read($uid, $ids, $all) === false) {
        return new WP_Error('mark_read_failed', 'The notifications could not be marked read.', ['status' => 500]);
    }
    return rest_ensure_response(['unread' => cdcf_notifications_unread($uid)]);
}

function cdcf_rest_notifications_remove(WP_REST_Request $request) {
    $uid = get_current_user_id();
    $ids = (array) $request['ids'];
    if (!$ids || count($ids) > CDCF_NOTIFICATIONS_READ_MAX) {
        return new WP_Error('invalid_input', 'Pass between 1 and ' . CDCF_NOTIFICATIONS_READ_MAX . ' ids.', ['status' => 400]);
    }
    if (cdcf_notifications_hide($uid, $ids) === false) {
        return new WP_Error('remove_failed', 'The notifications could not be removed.', ['status' => 500]);
    }
    return rest_ensure_response(['unread' => cdcf_notifications_unread($uid)]);
}
