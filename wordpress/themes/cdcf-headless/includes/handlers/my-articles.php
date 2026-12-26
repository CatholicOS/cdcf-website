<?php
/**
 * Articles written on the website (/my-articles), for users who may write
 * articles in WordPress. WordPress's own capabilities decide what each user
 * can do: an author publishes, a contributor submits for review.
 *
 * An article from wp-admin may hold blocks and markup the website's editor
 * would lose. The hash of the content as saved here (CDCF_WEB_EDITOR_META)
 * tells them apart; any other is saved only when the editor says it checked
 * that nothing is lost (`lossless`). One imported from Substack is edited there.
 *
 * Events are written the same way (my-events.php): the functions here that
 * take a `$type` serve both, and an event brings its details along.
 *
 *   GET   /cdcf/v1/my-articles               the caller's own originals, newest first
 *   POST  /cdcf/v1/my-articles               a new draft { lang }
 *   GET   /cdcf/v1/my-articles/{id}          one article, to edit
 *   PATCH /cdcf/v1/my-articles/{id}          save, and publish, schedule or take back to draft
 *   DELETE /cdcf/v1/my-articles/{id}         move a draft that was never public to the trash { version }
 *   POST  /cdcf/v1/my-articles/{id}/images   multipart `file`, `alt`
 */

defined('ABSPATH') || exit;

const CDCF_WEB_EDITOR_META = '_cdcf_web_editor';
/** '1' once an article has been public, '0' for one begun here that has not; absent when unknown. */
const CDCF_ARTICLE_WAS_PUBLIC_META = '_cdcf_was_public';
const CDCF_MY_ARTICLES_PER_PAGE = 20;
/** save: keep the status. draft: withdraw a scheduled or submitted article. */
const CDCF_MY_ARTICLE_ACTIONS = ['save', 'publish', 'schedule', 'draft'];
const CDCF_ARTICLE_IMAGE_MAX_BYTES = 5242880;
const CDCF_ARTICLE_IMAGE_TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];

function cdcf_my_articles_permission(): bool {
    return current_user_can('edit_posts');
}

/** What the caller may do with their articles. */
function cdcf_my_articles_can(): array {
    return ['publish' => current_user_can('publish_posts'), 'upload' => current_user_can('upload_files')];
}

function cdcf_article_hash(string $content): string {
    return hash('sha256', $content);
}

/** Whether the content is as the website's editor saved it. */
function cdcf_article_is_web_edited(WP_Post $post): bool {
    return hash_equals(cdcf_article_hash($post->post_content), (string) get_post_meta($post->ID, CDCF_WEB_EDITOR_META, true));
}

/** Whether it is our copy of a Substack post, which the import would overwrite. */
function cdcf_article_is_from_substack(int $post_id): bool {
    return (string) get_post_meta($post_id, 'substack_url', true) !== '';
}

/** Changes whenever anything edited here changes, wherever it was changed. */
function cdcf_article_version(WP_Post $post): string {
    $details = $post->post_type === 'event' ? [cdcf_event_details($post->ID)] : [];
    return cdcf_article_hash((string) wp_json_encode([
        $post->post_title,
        $post->post_content,
        $post->post_excerpt,
        $post->post_status,
        cdcf_article_scheduled_at($post),
        (int) get_post_thumbnail_id($post->ID),
        cdcf_article_asks_for_translation($post),
        // One given to another author is not saved or deleted from an editor opened before.
        (int) $post->post_author,
        ...$details,
    ]));
}

/** Whether it will be translated when it goes public. */
function cdcf_article_asks_for_translation(WP_Post $post): bool {
    return $post->post_status !== 'publish'
        && (string) get_post_meta($post->ID, CDCF_TRANSLATE_ON_PUBLISH_META, true) === '1';
}

/** `transition_post_status`: remember that an article is, or until now was, public. */
function cdcf_remember_public_article(string $new, string $old, WP_Post $post): void {
    if (($new === 'publish') !== ($old === 'publish') && in_array($post->post_type, CDCF_AUTHORED_TYPES, true)) {
        update_post_meta($post->ID, CDCF_ARTICLE_WAS_PUBLIC_META, '1');
    }
}

/**
 * Whether it is known that an article was never public. Without
 * CDCF_ARTICLE_WAS_PUBLIC_META, only a post never given a date is: WordPress
 * dates it when it is published or scheduled, and keeps the date.
 */
function cdcf_article_was_never_public(WP_Post $post): bool {
    $known = (string) get_post_meta($post->ID, CDCF_ARTICLE_WAS_PUBLIC_META, true);
    return $known === '0' || ($known === '' && $post->post_date_gmt === '0000-00-00 00:00:00');
}

/**
 * Whether its author may delete it here: a draft that was never public. Only
 * where the trash keeps it for the 30 days that the website promises; turned
 * off, WordPress would delete it for good.
 */
function cdcf_article_is_deletable(WP_Post $post): bool {
    return EMPTY_TRASH_DAYS >= 30
        && $post->post_status === 'draft'
        && cdcf_article_was_never_public($post)
        && current_user_can('delete_post', $post->ID);
}

/** When a scheduled article goes public, in ISO 8601; '' for any other. */
function cdcf_article_scheduled_at(WP_Post $post): string {
    return $post->post_status === 'future' ? str_replace(' ', 'T', $post->post_date_gmt) . 'Z' : '';
}

/** WordPress stores `&` as an entity for users without `unfiltered_html`. */
function cdcf_article_plain(string $text): string {
    return html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

/**
 * What to store for a title or excerpt sent back by the editor, which only
 * holds plain text: one that was not changed there keeps the formatting it has
 * in WordPress. `$clean` is what the request's own field was cleaned with.
 */
function cdcf_article_kept_plain(string $sent, string $stored, callable $clean): string {
    return trim($sent) === trim($clean(cdcf_article_plain($stored))) ? $stored : $sent;
}

function cdcf_present_my_article(WP_Post $post): array {
    return [
        'id'         => $post->ID,
        'title'      => cdcf_article_plain($post->post_title),
        'status'     => $post->post_status,
        'lang'       => cdcf_new_article_language($post->ID),
        'modified'   => (string) get_post_modified_time('c', false, $post),
        'publish_at' => cdcf_article_scheduled_at($post),
        'link'       => $post->post_status === 'publish' ? (string) get_permalink($post) : '',
        'substack'   => cdcf_article_is_from_substack($post->ID),
        'editable'   => !cdcf_article_is_from_substack($post->ID) && current_user_can('edit_post', $post->ID),
    ];
}

function cdcf_present_my_article_full(WP_Post $post): array {
    $cover = (int) get_post_thumbnail_id($post->ID);
    return cdcf_present_my_article($post) + [
        'content'   => $post->post_content,
        'excerpt'   => cdcf_article_plain($post->post_excerpt),
        'cover'     => $cover > 0 ? cdcf_present_article_image($cover) : null,
        'version'   => cdcf_article_version($post),
        'web_edited' => cdcf_article_is_web_edited($post),
        'edit_url'  => (string) get_edit_post_link($post->ID, 'raw'),
        'author'    => (int) $post->post_author,
        'translate' => cdcf_article_asks_for_translation($post),
        'deletable' => cdcf_article_is_deletable($post),
        'can'       => cdcf_my_articles_can(),
    ];
}

function cdcf_present_article_image(int $id): array {
    return [
        'id'  => $id,
        'url' => (string) (wp_get_attachment_image_url($id, 'large') ?: wp_get_attachment_url($id)),
        'alt' => (string) get_post_meta($id, '_wp_attachment_image_alt', true),
    ];
}

/** Whether it is the caller's own, or an event, which editors manage together. */
function cdcf_is_mine_to_edit(WP_Post $post): bool {
    return (int) $post->post_author === get_current_user_id()
        || ($post->post_type === 'event' && current_user_can('edit_others_posts'));
}

/**
 * The caller's own article (or event), editable here.
 *
 * @return WP_Post|WP_Error
 */
function cdcf_get_my_article(int $id, string $type = 'post') {
    $post = $id > 0 ? get_post($id) : null;
    if (!$post instanceof WP_Post || $post->post_type !== $type || $post->post_status === 'trash'
        || !cdcf_is_mine_to_edit($post)) {
        return new WP_Error('article_not_found', 'No such article.', ['status' => 404]);
    }
    if (!current_user_can('edit_post', $id)) {
        return new WP_Error('article_forbidden', 'You may no longer edit this article.', ['status' => 403]);
    }
    if (cdcf_article_is_from_substack($id)) {
        return new WP_Error('edit_on_substack', 'This article is a copy of a Substack post, and is edited there.', ['status' => 409]);
    }
    if ($type === 'event') {
        return cdcf_refuse_unless_original($id) ?? $post;
    }
    return $post;
}

/** The query for a page of originals, newest change first; the caller says whose. */
function cdcf_my_articles_query(string $type, int $page): array {
    return [
        'post_type'      => $type,
        'post_status'    => ['draft', 'pending', 'future', 'publish'],
        'orderby'        => 'modified',
        'order'          => 'DESC',
        'posts_per_page' => CDCF_MY_ARTICLES_PER_PAGE,
        'paged'          => $page,
        // Every language; Polylang would otherwise pick one.
        'lang'           => '',
        // Originals only: translations are made by the translation job.
        'meta_query'     => [
            'relation' => 'OR',
            ['key' => 'translated_from', 'compare' => 'NOT EXISTS'],
            ['key' => 'translated_from', 'value' => ''],
        ],
    ];
}

function cdcf_rest_my_articles_list(WP_REST_Request $request) {
    $query = new WP_Query(
        cdcf_my_articles_query('post', max(1, (int) $request['page'])) + ['author' => get_current_user_id()]
    );
    return rest_ensure_response([
        'articles' => array_map('cdcf_present_my_article', $query->posts),
        'has_more' => max(1, (int) $request['page']) < (int) $query->max_num_pages,
        'can'      => cdcf_my_articles_can(),
    ]);
}

function cdcf_rest_my_articles_create(WP_REST_Request $request) {
    return cdcf_new_my_article((string) $request['lang']);
}

/** @return WP_REST_Response|WP_Error A new empty draft's id. */
function cdcf_new_my_article(string $lang, string $type = 'post') {
    if (!function_exists('pll_languages_list') || !function_exists('pll_set_post_language')) {
        return new WP_Error('polylang_missing', 'Polylang is not active.', ['status' => 500]);
    }
    if (!in_array($lang, (array) pll_languages_list(['fields' => 'slug']), true)) {
        return new WP_Error('invalid_lang', 'Unknown language.', ['status' => 400]);
    }
    // WordPress refuses a post with no title, content and excerpt.
    add_filter('wp_insert_post_empty_content', '__return_false', 99);
    $id = wp_insert_post([
        'post_type'   => $type,
        'post_status' => 'draft',
        'post_author' => get_current_user_id(),
    ], true);
    remove_filter('wp_insert_post_empty_content', '__return_false', 99);
    if (is_wp_error($id)) {
        return new WP_Error('article_not_saved', 'The article could not be created.', ['status' => 500]);
    }
    pll_set_post_language($id, $lang);
    update_post_meta($id, CDCF_WEB_EDITOR_META, cdcf_article_hash(''));
    // Never over the '1' of one that wp-admin published meanwhile.
    add_post_meta($id, CDCF_ARTICLE_WAS_PUBLIC_META, '0', true);
    return new WP_REST_Response(['id' => $id], 201);
}

function cdcf_rest_my_articles_get(WP_REST_Request $request) {
    $post = cdcf_get_my_article((int) $request['id']);
    return is_wp_error($post) ? $post : rest_ensure_response(cdcf_present_my_article_full($post));
}

/**
 * Save, and optionally change the status, under a per-article lock: two saves at the
 * same time cannot both pass the version check.
 */
function cdcf_rest_my_articles_update(WP_REST_Request $request) {
    return cdcf_with_article_lock((int) $request['id'], 2, static function () use ($request) {
        $saved = cdcf_save_my_article($request);
        return is_wp_error($saved) ? $saved : rest_ensure_response(
            cdcf_present_my_article_full($saved) + cdcf_translate_saved_article($saved, (bool) $request['translate'])
        );
    }) ?? new WP_Error('article_busy', 'The article is being saved by another request.', ['status' => 409]);
}

/**
 * `wp_insert_post_empty_content`: WordPress would refuse to move a draft with
 * no title, content and excerpt to the trash, or to restore it from there.
 */
function cdcf_allow_empty_draft(bool $refuse, array $data): bool {
    return $refuse && !(
        in_array($data['post_status'] ?? '', ['draft', 'trash'], true)
        && (string) get_post_meta((int) ($data['ID'] ?? 0), CDCF_ARTICLE_WAS_PUBLIC_META, true) === '0'
    );
}

/**
 * Move the caller's draft to the trash, if it is still theirs, never public and
 * as they saw it. wp-admin does not take the article lock, so everything is
 * checked while the row is locked: a change made there first is seen, and one
 * made meanwhile waits.
 *
 * @return true|WP_Error
 */
function cdcf_trash_my_draft(int $post_id, string $version, string $type = 'post') {
    global $wpdb;
    if ($wpdb->query('START TRANSACTION') === false) {
        return new WP_Error('article_not_deleted', 'The article could not be deleted.', ['status' => 500]);
    }
    try {
        // First of all: what is read after it is what was there once it was locked.
        if ((int) $wpdb->get_var($wpdb->prepare("SELECT ID FROM {$wpdb->posts} WHERE ID = %d FOR UPDATE", $post_id)) !== $post_id) {
            return new WP_Error('article_busy', 'The article could not be locked.', ['status' => 409]);
        }
        clean_post_cache($post_id);
        $post = cdcf_get_my_article($post_id, $type);
        if (is_wp_error($post)) {
            return $post;
        }
        if (!hash_equals(cdcf_article_version($post), $version)) {
            return new WP_Error('article_changed', 'The article was changed elsewhere since you opened it.', ['status' => 409]);
        }
        if (!cdcf_article_is_deletable($post)) {
            return new WP_Error('article_not_deletable', 'Only a draft that was never published can be deleted here.', ['status' => 409]);
        }
        // The trash gives it a date, which would leave this unknown once restored.
        update_post_meta($post_id, CDCF_ARTICLE_WAS_PUBLIC_META, '0');
        if (wp_trash_post($post_id)) {
            if ($wpdb->query('COMMIT') !== false) {
                return true;
            }
            $wpdb->query('ROLLBACK');
            clean_post_cache($post_id);
            return new WP_Error('article_not_deleted', 'The article could not be deleted.', ['status' => 500]);
        }
        // Stored before the update that failed. A time left behind would later
        // have WordPress empty the draft from the trash too early.
        delete_post_meta($post_id, '_wp_trash_meta_status');
        delete_post_meta($post_id, '_wp_trash_meta_time');
        return new WP_Error('article_not_deleted', 'The article could not be deleted.', ['status' => 500]);
    } finally {
        $wpdb->query('COMMIT');
    }
}

function cdcf_rest_my_articles_delete(WP_REST_Request $request) {
    return cdcf_delete_my_draft($request);
}

/** Move a draft to the trash, where an administrator can restore it. */
function cdcf_delete_my_draft(WP_REST_Request $request, string $type = 'post') {
    return cdcf_with_article_lock((int) $request['id'], 2, static function () use ($request, $type) {
        $post = cdcf_get_my_article((int) $request['id'], $type);
        if (is_wp_error($post)) {
            return $post;
        }
        $trashed = cdcf_trash_my_draft($post->ID, (string) $request['version'], $type);
        return is_wp_error($trashed) ? $trashed : rest_ensure_response(['deleted' => true]);
    }) ?? new WP_Error('article_busy', 'The article is being saved by another request.', ['status' => 409]);
}

/**
 * Queue the translations asked for with a save, and have the queue try again
 * those it did not accept. One not yet public is translated when it goes public.
 *
 * @return array{queued: list<string>, translation_failed: bool}
 */
function cdcf_translate_saved_article(WP_Post $saved, bool $translate): array {
    if (!$translate || $saved->post_status !== 'publish') {
        return ['queued' => [], 'translation_failed' => false];
    }
    if (cdcf_translate_all_caller_denied($saved->ID) !== null) {
        return ['queued' => [], 'translation_failed' => true];
    }
    update_post_meta($saved->ID, CDCF_TRANSLATE_ON_PUBLISH_META, '1');
    cdcf_queue_publish_job(['post_id' => $saved->ID, 'translate' => true], CDCF_TRANSLATE_CHECK_DELAY);
    $queued = [];
    $done   = cdcf_queue_missing_translations($saved->ID, $queued);
    return ['queued' => $queued, 'translation_failed' => !$done];
}

/** The post dates for a publication time; WordPress ignores a draft's without `edit_date`. */
function cdcf_article_dates(int $time): array {
    $gmt = gmdate('Y-m-d H:i:s', $time);
    return ['post_date_gmt' => $gmt, 'post_date' => get_date_from_gmt($gmt), 'edit_date' => true];
}

/**
 * The status, and the dates that go with it, that a save gives an article.
 *
 * @return array{0: string, 1: array<string, mixed>}|WP_Error
 */
function cdcf_article_next_status(WP_Post $post, string $action, string $publish_at) {
    $status = $post->post_status;
    if ($action === 'draft') {
        return $status === 'publish'
            ? new WP_Error('article_published', 'A published article is withdrawn in WordPress.', ['status' => 409])
            : ['draft', []];
    }
    if ($action === 'publish' && $status !== 'publish') {
        // Now, also for one that was scheduled.
        return [current_user_can('publish_post', $post->ID) ? 'publish' : 'pending', cdcf_article_dates(time())];
    }
    if ($action !== 'schedule') {
        // WordPress would publish it at once, before its time; with a margin,
        // as for a new time below.
        if ($status === 'future' && $post->post_date_gmt <= gmdate('Y-m-d H:i:s', time() + 2 * MINUTE_IN_SECONDS)) {
            return new WP_Error('invalid_date', 'The article is about to be published: choose another time, or publish it now.', ['status' => 400]);
        }
        return [$status, []];
    }
    if ($status === 'publish') {
        return new WP_Error('article_published', 'The article is already published.', ['status' => 409]);
    }
    if (!current_user_can('publish_post', $post->ID)) {
        return new WP_Error('article_forbidden', 'You may not publish articles.', ['status' => 403]);
    }
    // WordPress publishes at once what is less than a minute ahead.
    $at = rest_parse_date($publish_at);
    if ($at === false || $at < time() + 2 * MINUTE_IN_SECONDS || $at > time() + YEAR_IN_SECONDS) {
        return new WP_Error('invalid_date', 'Choose a time at least two minutes from now, within a year.', ['status' => 400]);
    }
    return ['future', cdcf_article_dates($at)];
}

/** Why this text and cover cannot be saved with this status, or null. */
function cdcf_article_refusal(WP_Post $post, string $status, string $title, string $content, int $cover): ?WP_Error {
    if ($status !== 'draft'
        && (trim($title) === '' || (trim(wp_strip_all_tags($content)) === '' && !str_contains($content, '<img')))) {
        return new WP_Error('article_incomplete', 'A published, scheduled or submitted article needs a title and a text.', ['status' => 400]);
    }
    if ($cover > 0 && $cover !== (int) get_post_thumbnail_id($post->ID)
        && (!wp_attachment_is_image($cover) || !current_user_can('edit_post', $cover))) {
        return new WP_Error('invalid_cover', 'The cover must be an image you uploaded.', ['status' => 400]);
    }
    return null;
}

/** Store the cover and the request for translations ('' for none). */
function cdcf_store_article_extras(int $post_id, int $cover, string $translate): void {
    if ($cover > 0) {
        set_post_thumbnail($post_id, $cover);
    } else {
        delete_post_thumbnail($post_id);
    }
    if ($translate !== '') {
        update_post_meta($post_id, CDCF_TRANSLATE_ON_PUBLISH_META, $translate);
    } else {
        delete_post_meta($post_id, CDCF_TRANSLATE_ON_PUBLISH_META);
    }
}

/** @return WP_Post|WP_Error The article as stored. */
function cdcf_save_my_article(WP_REST_Request $request, string $type = 'post') {
    $post = cdcf_get_my_article((int) $request['id'], $type);
    if (is_wp_error($post)) {
        return $post;
    }
    if (!hash_equals(cdcf_article_version($post), (string) $request['version'])) {
        return new WP_Error('article_changed', 'The article was changed elsewhere since you opened it.', ['status' => 409]);
    }
    $web_edited = cdcf_article_is_web_edited($post)
        && ($type !== 'event' || cdcf_event_writeup_is_web_edited($post->ID));
    if (!$request['lossless'] && !$web_edited) {
        return new WP_Error('edit_in_wordpress', 'This article was last edited in WordPress, and can only be edited there.', ['status' => 409]);
    }
    $title   = (string) $request['title'];
    $content = (string) $request['content'];
    $cover   = (int) $request['cover_id'];
    $next    = cdcf_article_next_status($post, (string) $request['action'], (string) $request['publish_at']);
    if (is_wp_error($next)) {
        return $next;
    }
    [$status, $dates] = $next;
    $event   = $type === 'event' ? cdcf_event_changes($post, (array) $request['details'], (string) $request['change']) : null;
    $refusal = cdcf_article_refusal($post, $status, $title, $content, $cover)
        ?? ($event ? cdcf_event_refusal($post->ID, $event, $status) : null);
    if ($refusal !== null) {
        return $refusal;
    }

    $cover_before     = (int) get_post_thumbnail_id($post->ID);
    $translate_before = (string) get_post_meta($post->ID, CDCF_TRANSLATE_ON_PUBLISH_META, true);
    // Read by cdcf_translate_on_publish(); one published now is translated by
    // the caller, and one already public may still have languages to queue.
    $translate = $post->post_status === 'publish' ? $translate_before : '';
    if ($request['translate'] && in_array($status, ['future', 'pending'], true)) {
        $translate = '1';
    }
    $versions_before = $event ? cdcf_event_snapshot($post->ID) : [];
    if ($event && !cdcf_write_event_details($post->ID, $event['new'], $event['old'])) {
        cdcf_restore_event($versions_before);
        return new WP_Error('event_copies_failed', 'The details could not be saved in every language.', ['status' => 500]);
    }
    // Before publishing, whose hooks may already read them.
    cdcf_store_article_extras($post->ID, $cover, $translate);
    // WordPress refuses a post with no title, content and excerpt; a draft may be empty.
    if ($status === 'draft') {
        add_filter('wp_insert_post_empty_content', '__return_false', 99);
    }
    $id = wp_update_post(wp_slash([
        'ID'           => $post->ID,
        'post_title'   => cdcf_article_kept_plain($title, $post->post_title, 'sanitize_text_field'),
        'post_content' => $content,
        'post_excerpt' => cdcf_article_kept_plain((string) $request['excerpt'], $post->post_excerpt, 'sanitize_textarea_field'),
        'post_status'  => $status,
    ] + $dates), true);
    remove_filter('wp_insert_post_empty_content', '__return_false', 99);
    if (is_wp_error($id)) {
        cdcf_store_article_extras($post->ID, $cover_before, $translate_before);
        cdcf_restore_event($versions_before);
        return new WP_Error('article_not_saved', 'The article could not be saved.', ['status' => 500]);
    }
    $saved = get_post($post->ID);
    update_post_meta($post->ID, CDCF_WEB_EDITOR_META, cdcf_article_hash($saved->post_content));
    if ($event) {
        cdcf_event_follow_save($saved, $cover !== $cover_before, array_key_exists('writeup', (array) $request['details']));
    }
    return $saved;
}

function cdcf_rest_my_articles_image(WP_REST_Request $request) {
    return cdcf_store_my_article_image($request);
}

/** Store an uploaded image for the cover or text. */
function cdcf_store_my_article_image(WP_REST_Request $request, string $type = 'post') {
    $post = cdcf_get_my_article((int) $request['id'], $type);
    if (is_wp_error($post)) {
        return $post;
    }
    if (!current_user_can('upload_files')) {
        return new WP_Error('upload_forbidden', 'You may not upload images.', ['status' => 403]);
    }
    $file  = $request->get_file_params()['file'] ?? null;
    $error = is_array($file) ? (int) $file['error'] : UPLOAD_ERR_NO_FILE;
    if (in_array($error, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)
        || ($error === UPLOAD_ERR_OK && (int) $file['size'] > CDCF_ARTICLE_IMAGE_MAX_BYTES)) {
        return new WP_Error('file_too_large', 'The image is too large.', ['status' => 413]);
    }
    if ($error !== UPLOAD_ERR_OK || !cdcf_review_is_uploaded_file((string) $file['tmp_name'])) {
        return new WP_Error('upload_failed', 'The upload did not complete.', ['status' => 400]);
    }
    // The content decides, not the name; SVG is left out as it can hold scripts.
    $ext = CDCF_ARTICLE_IMAGE_TYPES[(string) wp_get_image_mime((string) $file['tmp_name'])] ?? null;
    if ($ext === null) {
        return new WP_Error('unsupported_type', 'Only PNG, JPEG, WebP and GIF images can be used.', ['status' => 400]);
    }
    if (!function_exists('media_handle_sideload')) {
        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/media.php';
        require_once ABSPATH . 'wp-admin/includes/image.php';
    }
    $base = sanitize_file_name(pathinfo((string) $file['name'], PATHINFO_FILENAME)) ?: 'image';
    $id   = media_handle_sideload(['name' => "{$base}.{$ext}", 'tmp_name' => (string) $file['tmp_name']], $post->ID);
    if (is_wp_error($id)) {
        return new WP_Error('store_failed', 'The image could not be saved.', ['status' => 500]);
    }
    update_post_meta($id, '_wp_attachment_image_alt', wp_slash((string) $request['alt']));
    return new WP_REST_Response(cdcf_present_article_image((int) $id), 201);
}
