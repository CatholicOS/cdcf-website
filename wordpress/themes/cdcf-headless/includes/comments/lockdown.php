<?php
/**
 * WordPress's own ways to comment are closed.
 *
 * Its form, REST and GraphQL mutations, XML-RPC, pingbacks and the replies on
 * wp-admin's Comments screen store the writer's email and network addresses.
 * They all ask wp_allow_comment(), whose filter refuses them here.
 * wp_insert_comment(), for the website's own routes, does not ask it. Approving
 * and marking as spam on the Comments screen is not affected. A comment is not
 * changed once written, except by a moderator in wp-admin: WPGraphQL would let
 * its writer replace an approved text.
 *
 * The public lists show an address made from the writer's email, so they are
 * for moderators only.
 * Design: docs/superpowers/specs/2026-12-26-article-comments-design.md.
 */

defined('ABSPATH') || exit;

/** `pre_comment_approved`. */
function cdcf_refuse_wp_comment(): WP_Error {
    return new WP_Error('comments_on_website', 'Comments are written on the website.', ['status' => 403]);
}

/**
 * `wp_update_comment_data`. Nothing about the writer is stored with a comment.
 *
 * @param array<string,mixed>|WP_Error $data
 * @return array<string,mixed>|WP_Error
 */
function cdcf_guard_comment_change($data) {
    if (is_wp_error($data)) {
        return $data;
    }
    if (!current_user_can('moderate_comments')) {
        return cdcf_refuse_wp_comment();
    }
    return array_merge($data, ['comment_author' => '', 'comment_author_email' => '', 'comment_author_url' => '', 'comment_author_IP' => '']);
}

/**
 * `graphql_excluded_mutations`.
 *
 * @param list<string> $names
 * @return list<string>
 */
function cdcf_exclude_comment_mutations(array $names): array {
    return [...$names, 'createComment', 'updateComment', 'deleteComment', 'restoreComment'];
}

/**
 * `rest_pre_dispatch`: WordPress's comment routes write nothing, and only
 * moderators read them. WordPress finds a route in any letter case, takes an
 * empty earlier result for none, and in a batch needs a response, not an error.
 */
function cdcf_guard_comment_routes($result, $server, WP_REST_Request $request) {
    unset($server);
    if (!empty($result) || !preg_match('~^/wp/v2/comments(/|$)~i', $request->get_route())) {
        return $result;
    }
    if (!in_array($request->get_method(), ['GET', 'HEAD', 'OPTIONS'], true)) {
        return rest_convert_error_to_response(cdcf_refuse_wp_comment());
    }
    if (current_user_can('moderate_comments')) {
        return $result;
    }
    return rest_convert_error_to_response(
        new WP_Error('rest_forbidden', 'Sorry, you are not allowed to do that.', ['status' => is_user_logged_in() ? 403 : 401])
    );
}

/** `graphql_data_is_private`. */
function cdcf_hide_graphql_comment($is_private, $model): bool {
    return (bool) $is_private || ($model === 'CommentObject' && !current_user_can('moderate_comments'));
}

/** `graphql_connection_should_execute`: otherwise a list would still tell how many there are. */
function cdcf_run_comment_connection($should_execute, $resolver): bool {
    return (bool) $should_execute
        && (!$resolver instanceof \WPGraphQL\Data\Connection\CommentConnectionResolver || current_user_can('moderate_comments'));
}

/** `xmlrpc_methods`: pingbacks, and every method about comments; one lists the approved ones to any account. */
function cdcf_remove_comment_methods(array $methods): array {
    return array_filter($methods, static fn(string $name): bool => !preg_match('/^pingback\.|comment/i', $name), ARRAY_FILTER_USE_KEY);
}

/** `wp_headers`. */
function cdcf_remove_pingback_header(array $headers): array {
    return array_diff_key($headers, ['X-Pingback' => 1]);
}

/** `template_redirect`: a feed shows the name stored with a comment, also after its account is deleted. */
function cdcf_close_comment_feeds(): void {
    if (is_comment_feed()) {
        wp_die('Comments are read on the website.', 'Not found', ['response' => 404]);
    }
}
