<?php
/**
 * Each signed-in reader's language, kept in user meta so that WordPress can
 * tell who reads what: the last language they browsed in, or one they chose
 * in their account menu (a choice is not overwritten by browsing).
 *
 *   GET /cdcf/v1/me/reader-language   { lang, chosen }
 *   PUT /cdcf/v1/me/reader-language   body { lang, chosen, follow }
 *
 * Request fields are sanitized by the args blocks in functions.php.
 */

defined('ABSPATH') || exit;

const CDCF_READER_LANGUAGE_META        = 'cdcf_reader_lang';
const CDCF_READER_LANGUAGE_CHOSEN_META = 'cdcf_reader_lang_chosen';

/** The website's languages. */
function cdcf_reader_languages(): array {
    return ['en', 'it', 'es', 'fr', 'pt', 'de'];
}

/** The reader's language; `en` when unset or no longer supported. */
function cdcf_reader_language(int $user_id): string {
    $lang = (string) get_user_meta($user_id, CDCF_READER_LANGUAGE_META, true);
    return in_array($lang, cdcf_reader_languages(), true) ? $lang : 'en';
}

function cdcf_reader_language_is_chosen(int $user_id): bool {
    return (string) get_user_meta($user_id, CDCF_READER_LANGUAGE_CHOSEN_META, true) === '1';
}

/**
 * Record the reader's language. Browsing ($chosen false) never overwrites an
 * earlier choice unless $follow is set, which drops the choice and follows
 * browsing again.
 *
 * The check and the writes hold a per-user lock, so a browse that read "no
 * choice" cannot write after a choice saved meanwhile by another request.
 *
 * What is stored is read back afterwards, and the writes count only when it
 * is what they asked for: update_user_meta() also answers false for a value
 * it already holds, so its answer cannot tell.
 *
 * @return array{lang:string, chosen:bool}|false|null the state as read back;
 *   false when it is not what was asked (a write was lost); null when the
 *   lock could not be taken, and nothing was written.
 */
function cdcf_set_reader_language(int $user_id, string $lang, bool $chosen, bool $follow = false): array|false|null {
    global $wpdb;
    $lock = 'cdcf_reader_lang_' . $user_id;
    if ((string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $lock, 2)) !== '1') {
        error_log('[cdcf-notice] reader language lock busy');
        return null;
    }
    try {
        // Read the database, not what this request cached before the lock.
        wp_cache_delete($user_id, 'user_meta');
        $before_lang   = (string) get_user_meta($user_id, CDCF_READER_LANGUAGE_META, true);
        $before_chosen = cdcf_reader_language_is_chosen($user_id);
        if ($follow) {
            delete_user_meta($user_id, CDCF_READER_LANGUAGE_CHOSEN_META);
        }
        if ($chosen) {
            update_user_meta($user_id, CDCF_READER_LANGUAGE_META, $lang);
            update_user_meta($user_id, CDCF_READER_LANGUAGE_CHOSEN_META, '1');
        } elseif (!cdcf_reader_language_is_chosen($user_id)) {
            update_user_meta($user_id, CDCF_READER_LANGUAGE_META, $lang);
        }
        wp_cache_delete($user_id, 'user_meta');
        $saved = [
            'lang'   => cdcf_reader_language($user_id),
            'chosen' => cdcf_reader_language_is_chosen($user_id),
        ];
        // A choice, or a follow, must hold as asked; a browse holds its
        // language unless an earlier choice stays.
        $held = $chosen
            ? $saved === ['lang' => $lang, 'chosen' => true]
            : ($saved['chosen'] ? !$follow : $saved['lang'] === $lang);
        if (!$held) {
            error_log('[cdcf-notice] reader language not stored as asked');
            cdcf_restore_reader_language($user_id, $before_lang, $before_chosen);
            return false;
        }
        return $saved;
    } finally {
        $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
    }
}

/**
 * Put back what was stored before a save that did not hold, so that the
 * account matches the earlier state the browser goes back to (a follow
 * whose language write was lost would otherwise leave follow mode stored
 * under a selector that shows the old choice). Best effort.
 */
function cdcf_restore_reader_language(int $user_id, string $lang, bool $chosen): void {
    if ($lang !== '') {
        update_user_meta($user_id, CDCF_READER_LANGUAGE_META, $lang);
    } else {
        delete_user_meta($user_id, CDCF_READER_LANGUAGE_META);
    }
    if ($chosen) {
        update_user_meta($user_id, CDCF_READER_LANGUAGE_CHOSEN_META, '1');
    } else {
        delete_user_meta($user_id, CDCF_READER_LANGUAGE_CHOSEN_META);
    }
    wp_cache_delete($user_id, 'user_meta');
}

function cdcf_rest_reader_language_get(WP_REST_Request $request) {
    unset($request);
    $uid = get_current_user_id();
    return rest_ensure_response([
        'lang'   => cdcf_reader_language($uid),
        'chosen' => cdcf_reader_language_is_chosen($uid),
    ]);
}

function cdcf_rest_reader_language_put(WP_REST_Request $request) {
    $lang = (string) $request['lang'];
    if (!in_array($lang, cdcf_reader_languages(), true)) {
        return new WP_Error('invalid_language', 'Unknown language.', ['status' => 400]);
    }
    $saved = cdcf_set_reader_language(get_current_user_id(), $lang, (bool) $request['chosen'], (bool) $request['follow']);
    if ($saved === null) {
        return new WP_Error('reader_language_busy', 'The language could not be saved now; try again.', ['status' => 503]);
    }
    if ($saved === false) {
        return new WP_Error('reader_language_not_saved', 'The language could not be saved.', ['status' => 500]);
    }
    return rest_ensure_response($saved);
}
