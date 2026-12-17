<?php

/**
 * REST route handler for /cdcf/v1/import-substack.
 */

defined('ABSPATH') || exit;

/** It publishes articles, under the names of their authors. */
function cdcf_can_import_substack(): bool {
    return current_user_can('manage_options');
}

/**
 * Run the import; see cdcf_import_substack().
 *
 * @return WP_REST_Response|WP_Error
 */
function cdcf_rest_import_substack() {
    if (function_exists('set_time_limit')) {
        set_time_limit(300);
    }
    $result = cdcf_import_substack();
    if (!is_wp_error($result)) {
        return new WP_REST_Response($result, 200);
    }
    // A connection error comes without a status, and would count as ours.
    return isset($result->get_error_data()['status'])
        ? $result
        : new WP_Error($result->get_error_code(), $result->get_error_message(), ['status' => 502]);
}
