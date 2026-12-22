<?php
/**
 * REST handlers for Web Push device subscriptions.
 *
 *   GET    /cdcf/v1/push/key             the VAPID public key ('' when off)
 *   POST   /cdcf/v1/push/subscriptions   register the caller's device
 *   DELETE /cdcf/v1/push/subscriptions   remove the caller's device
 *
 * Fields arrive sanitized by the route's args block; endpoints and keys
 * are never logged.
 */

defined('ABSPATH') || exit;

const CDCF_PUSH_LANGS = ['en', 'it', 'es', 'fr', 'pt', 'de'];

function cdcf_rest_push_key(WP_REST_Request $request) {
    unset($request);
    return rest_ensure_response(['key' => cdcf_push_enabled() ? cdcf_push_public_key() : '']);
}

function cdcf_rest_push_subscribe(WP_REST_Request $request) {
    if (!cdcf_push_enabled()) {
        return new WP_Error('push_disabled', 'Push notifications are not configured.', ['status' => 503]);
    }
    $endpoint = (string) $request->get_param('endpoint');
    $p256dh   = (string) $request->get_param('p256dh');
    $auth     = (string) $request->get_param('auth');
    $lang     = (string) $request->get_param('lang');

    if (!cdcf_push_endpoint_allowed($endpoint)) {
        return new WP_Error('invalid_endpoint', 'The push endpoint must be an https:// URL of a browser push service.', ['status' => 400]);
    }
    if ($p256dh === '' || $auth === '') {
        return new WP_Error('invalid_keys', 'The subscription keys are required.', ['status' => 400]);
    }
    if (!in_array($lang, CDCF_PUSH_LANGS, true)) {
        $lang = 'en';
    }
    $saved = cdcf_push_save_subscription(get_current_user_id(), $endpoint, $p256dh, $auth, $lang);
    if ($saved === 'conflict') {
        // Another account's device; nothing was changed.
        return new WP_Error('push_endpoint_taken', 'This device is registered to another account.', ['status' => 409]);
    }
    if ($saved !== 'saved') {
        return new WP_Error('push_save_failed', 'The subscription could not be saved.', ['status' => 500]);
    }
    return new WP_REST_Response(['saved' => true], 201);
}

function cdcf_rest_push_unsubscribe(WP_REST_Request $request) {
    $endpoint = (string) $request->get_param('endpoint');
    return rest_ensure_response([
        'deleted' => $endpoint !== '' && cdcf_push_delete_subscription(get_current_user_id(), $endpoint),
    ]);
}
