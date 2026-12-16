<?php

/**
 * The `substack_handle` ACF field on user profiles.
 *
 * It says which Substack bylines belong to a WordPress user, and makes that
 * user an author on the public website. ACF shows user fields on everyone's
 * own profile and saves them with no capability check, so without a guard any
 * signed-in person could claim someone else's articles. As in
 * author-profile-guard.php, one filter hides the field and another refuses
 * the write.
 *
 * functions.php registers the filters.
 */

defined('ABSPATH') || exit;

/** ACF field key of `substack_handle`, as registered in functions.php. */
const CDCF_SUBSTACK_HANDLE_FIELD_KEY = 'field_substack_handle';

/**
 * A handle as Substack writes it: lowercase, without the "@". Accepts a
 * handle or a profile address; empty when the value is neither.
 */
function cdcf_normalize_substack_handle(string $value): string {
    $handle = strtolower(trim($value));
    $handle = (string) preg_replace('#^(https?://)?(www\.)?substack\.com/@([^/?\#]+).*$#', '$3', $handle);
    $handle = ltrim($handle, '@');
    return preg_match('/^[a-z0-9_-]+$/', $handle) === 1 ? $handle : '';
}

/**
 * Filter for `acf/prepare_field/key=field_substack_handle`: false keeps ACF
 * from rendering the field.
 *
 * @param array<string,mixed>|false $field
 * @return array<string,mixed>|false
 */
function cdcf_guard_substack_handle_field($field) {
    return current_user_can('manage_options') ? $field : false;
}

/**
 * Filter for the bare `acf/pre_update_value` (ACF has no `/key=` form of it):
 * anything but null stops the write. An earlier filter's decision stands.
 *
 * @param mixed               $check
 * @param mixed               $value   Unused.
 * @param int|string          $post_id Unused.
 * @param array<string,mixed> $field
 * @return mixed
 */
function cdcf_guard_substack_handle_update($check, $value, $post_id, $field) {
    unset($value, $post_id);
    $key = is_array($field) ? ($field['key'] ?? '') : '';
    if ($check !== null || $key !== CDCF_SUBSTACK_HANDLE_FIELD_KEY) {
        return $check;
    }
    return current_user_can('manage_options') ? null : false;
}

/**
 * Filter for `acf/validate_value/key=field_substack_handle`: true, or the
 * message shown beside the field.
 *
 * @param bool|string         $valid
 * @param mixed               $value
 * @param array<string,mixed> $field Unused.
 * @param string              $input Unused.
 * @return bool|string
 */
function cdcf_validate_substack_handle($valid, $value, $field, $input) {
    unset($field, $input);
    if ($valid !== true || trim((string) $value) === '') {
        return $valid;
    }
    $handle = cdcf_normalize_substack_handle((string) $value);
    if ($handle === '') {
        return 'Enter the Substack handle, for example johnrdorazio.';
    }
    $owners = get_users([
        'meta_key'   => 'substack_handle',
        'meta_value' => $handle,
        'fields'     => 'ID',
    ]);
    // ACF has already checked the form's nonce; this only names the profile.
    $editing = absint(wp_unslash($_POST['user_id'] ?? 0));
    foreach ($owners as $owner) {
        if (absint($owner) !== $editing) {
            return 'Another user already has this Substack handle.';
        }
    }
    return $valid;
}

/**
 * Filter for `acf/update_value/key=field_substack_handle`.
 *
 * @param mixed $value
 */
function cdcf_save_substack_handle($value): string {
    return cdcf_normalize_substack_handle((string) $value);
}
