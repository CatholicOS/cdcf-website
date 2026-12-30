<?php
/**
 * Who may write through the cdcf/v1 routes that change or create content.
 *
 * `edit_posts` only says that somebody may write posts of their own, so each
 * route also asks for the rights over the very items it changes, as core's
 * REST API does. A write that reaches every language version needs the right
 * over each of them, or it would be made in part.
 *
 * These run as permission callbacks, after the parameters were sanitized. An
 * item that does not exist is left to the handler, which answers 404 or 400.
 */

defined('ABSPATH') || exit;

/** May the caller edit each of these posts that exists? */
function cdcf_may_edit_posts(array $ids): bool {
    foreach (array_map('intval', $ids) as $id) {
        if (get_post($id) && !current_user_can('edit_post', $id)) {
            return false;
        }
    }
    return true;
}

/** The post and all its language versions. */
function cdcf_post_versions(int $id): array {
    $versions = function_exists('pll_get_post_translations') ? pll_get_post_translations($id) : [];
    return array_unique([$id, ...array_values($versions)]);
}

/** May the caller publish posts of this type? */
function cdcf_may_publish_type(string $post_type): bool {
    $type = get_post_type_object($post_type);
    return current_user_can('edit_posts')
        && current_user_can((string) ($type->cap->publish_posts ?? 'publish_posts'));
}

/** May the caller edit the site's own pages (About, Community)? */
function cdcf_may_edit_site_pages(): bool {
    return current_user_can('edit_others_pages') && current_user_can('edit_published_pages');
}

/** For routes that publish an item and list it on one of the site's pages. */
function cdcf_may_create_on_page(string $post_type): bool {
    return cdcf_may_publish_type($post_type) && cdcf_may_edit_site_pages();
}

/**
 * The About page's lists decide who sits on a council or the Board, and so who
 * may vote and decide in the project review.
 */
function cdcf_may_update_relationship(WP_REST_Request $request): bool {
    return current_user_can('edit_posts') && cdcf_may_edit_posts([$request['post_id']]);
}

function cdcf_may_update_project_status(WP_REST_Request $request): bool {
    return current_user_can('edit_posts')
        && cdcf_may_edit_posts(cdcf_post_versions((int) $request['post_id']));
}

/**
 * Linking a bio to a council member's would pass for being that member, whose
 * rights follow all language versions of the bio. The versions a post was linked
 * with until now count too, as they are detached from it.
 */
function cdcf_may_link_translations(WP_REST_Request $request): bool {
    if (!current_user_can('edit_posts')) {
        return false;
    }
    $translations = $request['translations'];
    foreach (is_array($translations) ? $translations : [] as $id) {
        if (!cdcf_may_edit_posts(cdcf_post_versions((int) $id))) {
            return false;
        }
    }
    return true;
}

function cdcf_may_link_term_translations(WP_REST_Request $request): bool {
    if (!current_user_can('edit_posts')) {
        return false;
    }
    $translations = $request['translations'];
    foreach (is_array($translations) ? $translations : [] as $id) {
        $term = get_term((int) $id);
        if ($term && !is_wp_error($term) && !current_user_can('edit_term', (int) $id)) {
            return false;
        }
    }
    return true;
}

function cdcf_may_create_team_member(WP_REST_Request $request): bool {
    if (!cdcf_may_publish_type('team_member')) {
        return false;
    }
    $council = (string) $request['council'];
    if ($council === '') {
        return true;
    }
    if ($council === 'academic_council') {
        $collaboration = (int) $request['collab_post_id'];
        return $collaboration <= 0 || cdcf_may_edit_posts(cdcf_post_versions($collaboration));
    }
    return cdcf_may_edit_site_pages();
}
