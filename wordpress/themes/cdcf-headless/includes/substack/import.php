<?php

/**
 * Bringing Substack posts into WordPress, to be translated.
 *
 * Each public post is stored once as an ordinary article, known by Substack's
 * number for it (`_cdcf_substack_id`) and its address in `substack_url`, and
 * queued for translation into the other
 * languages. The website lists the translations; for the original it goes on
 * linking to Substack.
 *
 * The fingerprint of a post's text is stored last, so a post without one was
 * left unfinished and the next run completes it. A finished article that is no
 * longer published was withdrawn by an editor, and is left alone. One that was
 * deleted is remembered, because WordPress empties the trash after 30 days.
 */

defined('ABSPATH') || exit;

const CDCF_SUBSTACK_URL_FIELD_KEY    = 'field_substack_url';
const CDCF_SUBSTACK_FINGERPRINT_META = '_cdcf_substack_fingerprint';

/** Set while a changed text has been saved but not yet queued in every language. */
const CDCF_SUBSTACK_CHANGED_META = '_cdcf_substack_changed';

/**
 * Deleted articles, each under its number ("substack:123") when known and
 * its address; "name (it)" for a translation.
 */
const CDCF_SUBSTACK_DELETED_OPTION = 'cdcf_substack_deleted';

/** Substack's number for a post, on our copy of the original. */
const CDCF_SUBSTACK_ID_META = '_cdcf_substack_id';

/** New posts stored per run: copying cover images is slow. */
const CDCF_SUBSTACK_IMPORTS_PER_RUN = 10;

/** How many of the newest posts are read again to see whether they changed. */
const CDCF_SUBSTACK_POSTS_CHECKED = 25;

/** Where a cover image may come from, as in the website's lib/substack.ts. */
const CDCF_SUBSTACK_IMAGE_HOSTS = [
    'substackcdn.com',
    'substack-post-media.s3.amazonaws.com',
    'images.unsplash.com',
];

/**
 * Store new posts, update changed ones, and queue the translations that are
 * missing, outdated or failed. Safe to run at any time, and again.
 *
 * @return array<string,mixed>|WP_Error What was done; see cdcf_import_substack_posts().
 */
function cdcf_import_substack() {
    global $wpdb;

    if ((int) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 0)', 'cdcf_substack_import')) !== 1) {
        return new WP_Error('import_running', 'Another import is under way.', ['status' => 409]);
    }
    try {
        $posts = cdcf_substack_archive();
        return is_wp_error($posts) ? $posts : cdcf_import_substack_posts($posts);
    } finally {
        $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', 'cdcf_substack_import'));
    }
}

/**
 * @param list<array<string,mixed>> $posts From cdcf_substack_archive(), newest first.
 * @return array{imported: list<string>, updated: list<string>, queued: list<string>,
 *               waiting: list<array{url: string, reason: string}>, reviewed: list<string>,
 *               remaining: int, errors: list<string>}
 */
function cdcf_import_substack_posts(array $posts): array {
    $result = [
        'imported'  => [],
        'updated'   => [],
        'queued'    => [],
        'retried'   => [],
        'waiting'   => [],
        'reviewed'  => [],
        'remaining' => 0,
        'errors'    => [],
    ];
    $stored  = 0;
    $deleted = (array) get_option(CDCF_SUBSTACK_DELETED_OPTION, []);
    foreach ($posts as $position => $post) {
        $number = (int) ($post['id'] ?? 0);
        cdcf_number_substack_deletions($post['url'], $number);
        $deleted = (array) get_option(CDCF_SUBSTACK_DELETED_OPTION, []);
        if (array_intersect(cdcf_substack_deletion_names($post['url'], $number), $deleted)) {
            continue;
        }
        $post_id = cdcf_substack_article_id($post['url'], $number);
        if ($post_id) {
            cdcf_note_substack_identity($post_id, $post['url'], $number);
        }
        $finished = $post_id && get_post_meta($post_id, CDCF_SUBSTACK_FINGERPRINT_META, true) !== '';

        if ($finished) {
            if (get_post_status($post_id) === 'publish') {
                cdcf_refresh_substack_article($post_id, $post, $position < CDCF_SUBSTACK_POSTS_CHECKED, $result);
            }
            continue;
        }

        $author = cdcf_substack_author_id($post['handles']);
        $reason = cdcf_substack_reason_to_wait($post, $author);
        if ($reason !== '') {
            $result['waiting'][] = ['url' => $post['url'], 'reason' => $reason];
        } elseif ($stored >= CDCF_SUBSTACK_IMPORTS_PER_RUN) {
            $result['remaining']++;
        } else {
            $stored++;
            cdcf_store_substack_article($post_id, $post, $author, $result);
        }
    }
    return $result;
}

/** Remember that an article from Substack was deleted, so that it stays so. */
function cdcf_remember_deleted_substack_article(int $post_id): void {
    if (get_post_type($post_id) !== 'post') {
        return;
    }
    // A translation gets the address when its first job succeeds; until then
    // the original has it. Only the original has the number.
    $url      = '';
    $number   = 0;
    $siblings = function_exists('pll_get_post_translations') ? pll_get_post_translations($post_id) : [];
    foreach ([$post_id, ...array_values($siblings)] as $id) {
        $url    = $url ?: (string) get_post_meta((int) $id, 'substack_url', true);
        $number = $number ?: (int) get_post_meta((int) $id, CDCF_SUBSTACK_ID_META, true);
    }
    if ($url === '') {
        return;
    }
    $suffix  = (string) get_field('translated_from', $post_id) === ''
        ? ''
        : ' (' . pll_get_post_language($post_id) . ')';
    $names = array_map(
        static fn(string $name): string => $name . $suffix,
        cdcf_substack_deletion_names($url, $number)
    );
    cdcf_change_substack_deletions(static fn(array $deleted): array => [...$deleted, ...$names]);
}

/**
 * Delete a translation that could not be finished, without remembering it:
 * nobody chose to withdraw it, so it may be made again.
 */
function cdcf_discard_unfinished_translation(int $post_id): void {
    $hooked = remove_action('before_delete_post', 'cdcf_remember_deleted_substack_article');
    try {
        wp_delete_post($post_id, true);
    } finally {
        if ($hooked) {
            add_action('before_delete_post', 'cdcf_remember_deleted_substack_article');
        }
    }
}

/**
 * Change the list of deleted posts from its stored state, one writer at a
 * time: an article deleted in wp-admin while the import gives deletions their
 * numbers would otherwise be lost by whichever wrote last.
 *
 * @param callable(list<string>): list<string> $change
 */
function cdcf_change_substack_deletions(callable $change): void {
    global $wpdb;

    $lock = 'cdcf_substack_deleted';
    // If the lock cannot be had, write anyway: a deletion must not be lost.
    $locked = (int) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $lock, 10)) === 1;
    try {
        wp_cache_delete(CDCF_SUBSTACK_DELETED_OPTION, 'options');
        $deleted = array_values((array) get_option(CDCF_SUBSTACK_DELETED_OPTION, []));
        $changed = array_values(array_unique($change($deleted)));
        if ($changed !== $deleted) {
            update_option(CDCF_SUBSTACK_DELETED_OPTION, $changed, false);
        }
    } finally {
        if ($locked) {
            $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
        }
    }
}

/**
 * The names under which a deleted post is remembered: its number, when
 * known, and its address, which is all that was kept before.
 *
 * @return list<string>
 */
function cdcf_substack_deletion_names(string $url, int $number): array {
    return $number > 0 ? ["substack:{$number}", $url] : [$url];
}

/**
 * Give deletions remembered only by this post's address its number too, so
 * that they hold once the address changes.
 */
function cdcf_number_substack_deletions(string $url, int $number): void {
    if ($number <= 0) {
        return;
    }
    $numbered = static function (array $deleted) use ($url, $number): array {
        foreach ($deleted as $name) {
            if ($name === $url || str_starts_with((string) $name, "{$url} (")) {
                $deleted[] = "substack:{$number}" . substr((string) $name, strlen($url));
            }
        }
        return $deleted;
    };
    // Most runs have nothing to add: look before taking the lock.
    $known = array_values(array_unique((array) get_option(CDCF_SUBSTACK_DELETED_OPTION, [])));
    if (array_values(array_unique($numbered($known))) !== $known) {
        cdcf_change_substack_deletions($numbered);
    }
}

/**
 * The stored original of a Substack post, in any status, found by Substack's
 * number for it, then by its address; 0 when there is none.
 */
function cdcf_substack_article_id(string $url, int $number = 0): int {
    if ($number > 0) {
        $found = cdcf_substack_original_where(CDCF_SUBSTACK_ID_META, $number);
        if ($found) {
            return $found;
        }
    }
    return cdcf_substack_original_where('substack_url', $url);
}

/** The first original article with this value in this field; 0 when none. */
function cdcf_substack_original_where(string $key, int|string $value): int {
    $ids = get_posts([
        'post_type'   => 'post',
        'post_status' => ['publish', 'draft', 'pending', 'private', 'future', 'trash'],
        'numberposts' => -1,
        'fields'      => 'ids',
        'orderby'     => 'ID',
        'order'       => 'ASC',
        'lang'        => '', // Polylang: every language.
        'meta_key'    => $key,
        'meta_value'  => $value,
    ]);
    foreach ($ids as $id) {
        // Its translations carry the same address.
        if ((string) get_field('translated_from', (int) $id) === '') {
            return (int) $id;
        }
    }
    return 0;
}

/**
 * Store Substack's number on an article imported before it was kept, and
 * follow a post whose address has changed.
 */
function cdcf_note_substack_identity(int $post_id, string $url, int $number): void {
    if ($number > 0 && (int) get_post_meta($post_id, CDCF_SUBSTACK_ID_META, true) !== $number) {
        update_post_meta($post_id, CDCF_SUBSTACK_ID_META, $number);
    }
    // Every run, so that a translation whose job wrote the old address while
    // the post was renamed is put right.
    cdcf_follow_substack_address($post_id, $url);
}

/**
 * Give the original and its translations the post's new address. A
 * translation still without one gets it from the original when its job
 * succeeds.
 */
function cdcf_follow_substack_address(int $post_id, string $url): void {
    if ((string) get_post_meta($post_id, 'substack_url', true) !== $url) {
        update_post_meta($post_id, 'substack_url', $url);
    }
    $siblings = function_exists('pll_get_post_translations') ? pll_get_post_translations($post_id) : [];
    foreach (array_values($siblings) as $id) {
        $current = (string) get_post_meta((int) $id, 'substack_url', true);
        if ((int) $id !== $post_id && $current !== '' && $current !== $url) {
            update_post_meta((int) $id, 'substack_url', $url);
        }
    }
}

/**
 * The WordPress user behind the first of these handles that has one; 0 when
 * none has.
 *
 * @param list<string> $handles
 */
function cdcf_substack_author_id(array $handles): int {
    foreach ($handles as $handle) {
        $ids = get_users([
            'meta_key'   => 'substack_handle',
            'meta_value' => $handle,
            'orderby'    => 'ID',
            'number'     => 1,
            'fields'     => 'ID',
        ]);
        if ($ids) {
            return (int) $ids[0];
        }
    }
    return 0;
}

/** Why a post cannot be stored yet, or ''. */
function cdcf_substack_reason_to_wait(array $post, int $author): string {
    if (!$author) {
        return 'No WordPress user has the Substack handle ' . (implode(' or ', $post['handles']) ?: '(none given)') . '.';
    }
    if (str_contains((string) get_userdata($author)->display_name, '@')) {
        return "The display name of user {$author} is an email address, which the article would show.";
    }
    if (!isset(CDCF_LOCALE_NAMES[$post['language']])) {
        return "The website has no such language: {$post['language']}.";
    }
    return strtotime($post['date']) === false ? 'Substack gives no usable date.' : '';
}

/**
 * Keep an author's email address private. WordPress shows everyone the
 * nicename of a user with published articles, and for an account made by
 * website sign-in that is the email address without its punctuation.
 *
 * @return true|WP_Error
 */
function cdcf_give_author_private_nicename(int $user_id) {
    $user = get_userdata($user_id);
    if (!str_contains((string) $user->user_login, '@')) {
        return true;
    }
    $nicename = sanitize_title((string) $user->display_name) ?: "author-{$user_id}";
    // WordPress adds a number when another user has the same one.
    if (preg_match('/^' . preg_quote($nicename, '/') . '(-\d+)?$/', (string) $user->user_nicename) === 1) {
        return true;
    }
    $saved = wp_update_user(['ID' => $user_id, 'user_nicename' => $nicename]);
    return is_wp_error($saved) ? $saved : true;
}

/** The fingerprint of an article's text as it is now in WordPress. */
function cdcf_stored_substack_fingerprint(int $post_id): string {
    $stored = get_post($post_id);
    return cdcf_substack_fingerprint($stored->post_title, $stored->post_excerpt, $stored->post_content);
}

/**
 * Store a post, or complete one left unfinished, and queue its translations.
 *
 * @param int                 $post_id 0 for a new article.
 * @param array<string,mixed> $result  Added to.
 */
function cdcf_store_substack_article(int $post_id, array $post, int $author, array &$result): void {
    $html = cdcf_substack_body($post['slug']);
    if (is_wp_error($html)) {
        $result['errors'][] = "{$post['url']}: {$html->get_error_message()}";
        return;
    }

    $private = cdcf_give_author_private_nicename($author);
    if (is_wp_error($private)) {
        $result['errors'][] = "{$post['url']}: {$private->get_error_message()}";
        return;
    }

    $date = gmdate('Y-m-d H:i:s', (int) strtotime($post['date']));
    $args = [
        'post_title'    => $post['title'],
        'post_excerpt'  => $post['subtitle'],
        'post_content'  => $html,
        'post_author'   => $author,
        'post_date'     => get_date_from_gmt($date),
        'post_date_gmt' => $date,
    ];
    // Some translations may exist already, made from the text of an earlier run.
    $changed = $post_id && (
        get_post_meta($post_id, CDCF_SUBSTACK_CHANGED_META, true) !== ''
        || cdcf_stored_substack_fingerprint($post_id)
            !== cdcf_substack_fingerprint($post['title'], $post['subtitle'], $html)
    );
    if ($changed) {
        // Saving the text below hides the change from the next run.
        update_post_meta($post_id, CDCF_SUBSTACK_CHANGED_META, 1);
    }
    $saved = $post_id
        ? wp_update_post(wp_slash(['ID' => $post_id] + $args), true)
        : wp_insert_post(wp_slash($args + [
            'post_type'   => 'post',
            'post_status' => 'draft',
            // With the post itself, so that an interrupted run can find it.
            'meta_input'  => [
                'substack_url'  => $post['url'],
                '_substack_url' => CDCF_SUBSTACK_URL_FIELD_KEY,
            ] + (($post['id'] ?? 0) > 0 ? [CDCF_SUBSTACK_ID_META => (int) $post['id']] : []),
        ]), true);
    if (is_wp_error($saved) || !$saved) {
        $reason = is_wp_error($saved) ? $saved->get_error_message() : 'it could not be saved.';
        $result['errors'][] = "{$post['url']}: {$reason}";
        return;
    }
    $post_id = (int) $saved;

    pll_set_post_language($post_id, $post['language']);
    wp_set_object_terms($post_id, cdcf_substack_tag_ids($post['tags'], $post['language']), 'post_tag');
    if ($post['cover'] !== '' && !get_post_thumbnail_id($post_id)) {
        $image = cdcf_copy_substack_cover($post_id, $post);
        if (is_wp_error($image)) {
            $result['errors'][] = "{$post['url']}: no cover image. {$image->get_error_message()}";
        } else {
            set_post_thumbnail($post_id, $image);
        }
    }
    $published = wp_update_post(['ID' => $post_id, 'post_status' => 'publish'], true);
    if (is_wp_error($published)) {
        $result['errors'][] = "{$post['url']}: {$published->get_error_message()}";
        return;
    }

    $result['imported'][] = $post['url'];
    cdcf_finish_substack_article($post_id, $post, $html, $changed, $result);
}

/**
 * Update a stored article whose text has changed, and queue the translations
 * it needs.
 *
 * @param bool                $read   Whether to read the text again.
 * @param array<string,mixed> $result Added to.
 */
function cdcf_refresh_substack_article(int $post_id, array $post, bool $read, array &$result): void {
    $html = $read ? cdcf_substack_body($post['slug']) : '';
    if (is_wp_error($html)) {
        $result['errors'][] = "{$post['url']}: {$html->get_error_message()}";
        $html = '';
    }
    $changed = $html !== ''
        && cdcf_substack_fingerprint($post['title'], $post['subtitle'], $html)
            !== get_post_meta($post_id, CDCF_SUBSTACK_FINGERPRINT_META, true);
    if (!$changed) {
        cdcf_queue_substack_translations($post_id, $post['url'], false, $result);
        return;
    }

    $saved = wp_update_post(wp_slash([
        'ID'           => $post_id,
        'post_title'   => $post['title'],
        'post_excerpt' => $post['subtitle'],
        'post_content' => $html,
    ]), true);
    if (is_wp_error($saved)) {
        $result['errors'][] = "{$post['url']}: {$saved->get_error_message()}";
        return;
    }
    $result['updated'][] = $post['url'];
    cdcf_finish_substack_article($post_id, $post, $html, true, $result);
}

/**
 * Queue the translations, then record the text they are made from. If one
 * cannot be queued, nothing is recorded, and the next run tries again.
 *
 * @param array<string,mixed> $result Added to.
 */
function cdcf_finish_substack_article(int $post_id, array $post, string $html, bool $changed, array &$result): void {
    if (cdcf_queue_substack_translations($post_id, $post['url'], $changed, $result)) {
        delete_post_meta($post_id, CDCF_SUBSTACK_CHANGED_META);
        update_post_meta(
            $post_id,
            CDCF_SUBSTACK_FINGERPRINT_META,
            cdcf_substack_fingerprint($post['title'], $post['subtitle'], $html)
        );
    }
}

/**
 * Queue the translations that are missing, failed or lost, and all of them
 * when the text has changed. Never one that a person has reviewed, withdrawn
 * or deleted.
 *
 * @param array<string,mixed> $result Added to.
 * @return bool Whether everything that needed queuing was queued.
 */
function cdcf_queue_substack_translations(int $post_id, string $url, bool $changed, array &$result): bool {
    $queued_all = true;
    $others     = array_diff(array_keys(CDCF_LOCALE_NAMES), [pll_get_post_language($post_id)]);
    $deleted    = (array) get_option(CDCF_SUBSTACK_DELETED_OPTION, []);
    $names      = cdcf_substack_deletion_names($url, (int) get_post_meta($post_id, CDCF_SUBSTACK_ID_META, true));
    foreach ($others as $lang) {
        $name        = "{$url} ({$lang})";
        $translation = (int) pll_get_post($post_id, $lang);
        if (array_intersect(array_map(static fn(string $n): string => "{$n} ({$lang})", $names), $deleted)) {
            continue;
        }
        if ($translation && !cdcf_substack_translation_is_due($translation, $changed)) {
            if ($changed && get_field('translation_reviewed', $translation)) {
                $result['reviewed'][] = $name;
            }
            continue;
        }
        $failure = $translation ? cdcf_translation_failure($translation) : '';
        $queued  = cdcf_enqueue_post_translation($post_id, $lang);
        if (is_wp_error($queued)) {
            $result['errors'][] = "{$name}: {$queued->get_error_message()}";
            $queued_all = false;
            continue;
        }
        $result['queued'][] = $name;
        if ($failure !== '') {
            $result['retried'][] = "{$name}: {$failure}";
        }
    }
    return $queued_all;
}

/** Why the last job of a translation came to nothing; '' when it did not. */
function cdcf_translation_failure(int $translation): string {
    $last = cdcf_translation_status_get($translation);
    if ($last['status'] === 'failed') {
        return $last['error'] !== '' ? $last['error'] : 'The translation failed.';
    }
    // Public without ever having been queued: somebody wrote it by hand.
    if ($last['status'] === 'unknown' && get_post_status($translation) === 'publish') {
        return '';
    }
    return cdcf_translation_is_lost($translation) ? 'The translation was never finished.' : '';
}

/** Whether an existing translation is to be made again. */
function cdcf_substack_translation_is_due(int $translation, bool $changed): bool {
    if (get_field('translation_reviewed', $translation)) {
        return false;
    }
    // Made, but not public: an editor withdrew it, and translating it again
    // would publish it.
    $status = get_post_status($translation);
    if ($status === 'trash' || ($status !== 'publish' && cdcf_translation_was_made($translation))) {
        return false;
    }
    return $changed || cdcf_translation_failure($translation) !== '';
}

/**
 * The tags of a post in its language, created when missing. A tag is known by
 * its English address, so one in another language ends in that language.
 *
 * @param list<array{name: string, slug: string}> $tags
 * @return list<int>
 */
function cdcf_substack_tag_ids(array $tags, string $lang): array {
    $ids = [];
    foreach ($tags as $tag) {
        $own_slug = $lang === 'en' ? $tag['slug'] : "{$tag['slug']}-{$lang}";
        $id       = cdcf_find_substack_tag($tag['slug'], $lang) ?: cdcf_find_substack_tag($own_slug, $lang);
        if (!$id) {
            $created = wp_insert_term($tag['name'], 'post_tag', ['slug' => $own_slug]);
            if (is_wp_error($created)) {
                error_log("cdcf_substack_tag_ids: {$own_slug}: {$created->get_error_message()}");
                continue;
            }
            $id = (int) $created['term_id'];
            pll_set_term_language($id, $lang);
        }
        $ids[] = $id;
    }
    return $ids;
}

/** The tag with this address, or its translation in $lang; 0 when there is none. */
function cdcf_find_substack_tag(string $slug, string $lang): int {
    $term = get_term_by('slug', $slug, 'post_tag');
    if (!$term) {
        return 0;
    }
    $id = (int) $term->term_id;
    return pll_get_term_language($id) === $lang ? $id : (int) pll_get_term($id, $lang);
}

/**
 * Copy a post's cover image into the media library.
 *
 * @return int|WP_Error The attachment.
 */
function cdcf_copy_substack_cover(int $post_id, array $post) {
    $address = $post['cover'];
    if (
        !str_starts_with($address, 'https://')
        || !in_array(wp_parse_url($address, PHP_URL_HOST), CDCF_SUBSTACK_IMAGE_HOSTS, true)
    ) {
        return new WP_Error('cover_host', 'It is not on a server that Substack uses.');
    }
    if (!function_exists('media_handle_sideload')) {
        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/media.php';
        require_once ABSPATH . 'wp-admin/includes/image.php';
    }

    $file = download_url($address, 30);
    if (is_wp_error($file)) {
        return $file;
    }
    $types = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
    $type  = $types[wp_get_image_mime($file)] ?? '';
    $image = $type === ''
        ? new WP_Error('cover_type', 'It is not an image the website can show.')
        // The address holds no usable file name.
        : media_handle_sideload(['name' => "{$post['slug']}.{$type}", 'tmp_name' => $file], $post_id, $post['title']);
    if (is_wp_error($image)) {
        wp_delete_file($file);
    }
    return $image;
}
