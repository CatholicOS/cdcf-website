<?php
/**
 * New-article notices: when an article (`post`) first becomes public in a
 * language, a queued job writes a `new_article` notice to every reader of
 * that language, except the article's own author and its original's author.
 *
 * Articles published before the launch of this feature stay silent
 * (option `cdcf_new_article_notices_since`, compared with the original's
 * `post_date_gmt`), and an article is announced once (`_cdcf_new_article_noticed`).
 */

defined('ABSPATH') || exit;

const CDCF_NOTICE_JOB = 'cdcf_notice';
/** Set once an article's announcement is claimed (see cdcf_new_article_claim()). */
const CDCF_NEW_ARTICLE_NOTICED_META = '_cdcf_new_article_noticed';

/** Remember when announcing began, so that older articles stay silent. */
function cdcf_new_article_maybe_upgrade(): void {
    add_option('cdcf_new_article_notices_since', gmdate('Y-m-d H:i:s'));
}

/** Whether an enqueue failed in this request; pass a value to set it. */
function cdcf_notice_enqueue_failed(?bool $set = null): bool {
    static $failed = false;
    if ($set !== null) {
        $failed = $set;
    }
    return $failed;
}

/**
 * Hand a job payload to the redis queue. False when the queue is
 * unavailable or refuses the job, so the caller delivers inline instead.
 */
function cdcf_notice_enqueue(array $payload): bool {
    // After one failure the queue is skipped for the rest of the request, so
    // an outage costs one attempt and one log line, not one per recipient.
    if (cdcf_notice_enqueue_failed()) {
        return false;
    }
    if (!function_exists('redis_queue') || !class_exists('CDCF_Notice_Job')) {
        return false;
    }
    try {
        $queued = redis_queue()->queue_manager->enqueue(new CDCF_Notice_Job($payload)) !== false;
    } catch (\Throwable $e) {
        $queued = false;
    }
    if (!$queued) {
        cdcf_notice_enqueue_failed(true);
        // A fixed message: exception text could carry connection details.
        error_log('[cdcf-notice] enqueue failed, delivering inline');
    }
    return $queued;
}

/**
 * The article this post is, or was translated from: the post itself when it
 * has no `translated_from`, otherwise the sibling that has none. 0 when none.
 */
function cdcf_new_article_original_id(int $post_id): int {
    if ((string) get_field('translated_from', $post_id) === '') {
        return $post_id;
    }
    if (!function_exists('pll_get_post_translations')) {
        return 0;
    }
    foreach ((array) pll_get_post_translations($post_id) as $sibling) {
        $sibling = (int) $sibling;
        if ($sibling > 0 && $sibling !== $post_id && (string) get_field('translated_from', $sibling) === '') {
            return $sibling;
        }
    }
    return 0;
}

/**
 * Claim the announcement of an article: true for exactly one caller. The
 * marker is added under a per-post lock, because add_post_meta()'s unique
 * check and its insert are two statements, and two overlapping publish
 * requests could otherwise both pass it.
 */
function cdcf_new_article_claim(int $post_id): bool {
    global $wpdb;
    $lock = 'cdcf_new_article_' . $post_id;
    if ((string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $lock, 2)) !== '1') {
        error_log('[cdcf-notice] could not claim an article announcement');
        return false;
    }
    try {
        return add_post_meta($post_id, CDCF_NEW_ARTICLE_NOTICED_META, '1', true) !== false;
    } finally {
        $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
    }
}

/** Give up the claim, so that a later publication can announce the article. */
function cdcf_new_article_release(int $post_id): void {
    delete_post_meta($post_id, CDCF_NEW_ARTICLE_NOTICED_META);
}

/** The article's language, '' while Polylang has not assigned one. */
function cdcf_new_article_language(int $post_id): string {
    return function_exists('pll_get_post_language') ? (string) pll_get_post_language($post_id, 'slug') : '';
}

/** `transition_post_status`: queue the announcement of a first publication. */
function cdcf_new_article_on_publish(string $new, string $old, WP_Post $post): void {
    if ($new !== 'publish' || $old === 'publish' || $post->post_type !== 'post') {
        return;
    }
    $post_id = (int) $post->ID;
    if (get_post_meta($post_id, CDCF_NEW_ARTICLE_NOTICED_META, true) !== '') {
        return;
    }
    $since = (string) get_option('cdcf_new_article_notices_since', '');
    if ($since === '') {
        return;
    }
    // Readers are chosen by language: without one yet, the article is not
    // claimed, so that the publication that has one can announce it.
    if (cdcf_new_article_language($post_id) === '') {
        return;
    }
    // The original's date decides, so a new translation of an article
    // published before the launch stays silent.
    $original_id = cdcf_new_article_original_id($post_id);
    if ($original_id <= 0 || (string) get_post_field('post_date_gmt', $original_id) < $since) {
        return;
    }
    if (!cdcf_new_article_claim($post_id)) {
        return;
    }
    $payload = ['article' => ['post_id' => $post_id]];
    if (!cdcf_notice_enqueue($payload)) {
        try {
            cdcf_new_article_deliver($post_id);
        } catch (\Throwable $e) {
            // Never break publishing; a fixed message, as exception text could carry details.
            error_log('[cdcf-notice] inline delivery raised an error');
        }
    }
}

/**
 * Readers of `$lang` other than the article's author and its original's.
 *
 * @return list<int>
 */
function cdcf_new_article_recipients(int $post_id, string $lang): array {
    global $wpdb;
    $skip = [(int) get_post_field('post_author', $post_id)];
    $original_id = cdcf_new_article_original_id($post_id);
    if ($original_id > 0) {
        $skip[] = (int) get_post_field('post_author', $original_id);
    }
    $skip = array_values(array_unique(array_filter($skip, static fn(int $id): bool => $id > 0)));

    $langs = cdcf_reader_languages();
    $match = $wpdb->prepare('m.meta_value = %s', $lang);
    if ($lang === 'en') {
        // No stored language, or one no longer supported, means English.
        $list  = implode(',', array_map(static fn(string $l): string => $wpdb->prepare('%s', $l), $langs));
        $match = "(m.meta_value = 'en' OR m.meta_value IS NULL OR m.meta_value NOT IN ($list))";
    }
    $exclude = $skip === [] ? '' : ' AND u.ID NOT IN (' . implode(',', $skip) . ')';
    $sql = $wpdb->prepare(
        "SELECT DISTINCT u.ID FROM {$wpdb->users} u LEFT JOIN {$wpdb->usermeta} m ON m.user_id = u.ID AND m.meta_key = %s WHERE ",
        CDCF_READER_LANGUAGE_META
    ) . $match . $exclude . ' ORDER BY u.ID';
    return array_map('intval', (array) $wpdb->get_col($sql));
}

/**
 * Write the notices of a published article. Run by the queued job, or inline
 * without the queue, after the publication claimed the announcement. The
 * claim is given up when the article is no longer published or no longer
 * qualifies, and when nothing at all could be written, so that a later
 * publication announces it; a partly written broadcast keeps it, since
 * writing it again would repeat the notices already written.
 *
 * @return int Rows written; 0 when the article is no longer public.
 */
function cdcf_new_article_deliver(int $post_id): int {
    if (get_post_status($post_id) !== 'publish') {
        cdcf_new_article_release($post_id);
        return 0;
    }
    // Read now, not at publication: the language is then final.
    $lang = cdcf_new_article_language($post_id);
    if (!in_array($lang, cdcf_reader_languages(), true)) {
        cdcf_new_article_release($post_id);
        return 0;
    }
    $recipients = cdcf_new_article_recipients($post_id, $lang);
    if ($recipients === []) {
        return 0;
    }
    $link = (string) get_permalink($post_id);
    if ((string) get_field('translated_from', $post_id) === '') {
        // A Substack original is read on Substack.
        $substack = (string) get_post_meta($post_id, 'substack_url', true);
        if ($substack !== '') {
            $link = $substack;
        }
    }
    $written = cdcf_notify($recipients, 'new_article', $post_id, [
        'title' => (string) get_post_field('post_title', $post_id),
        'lang'  => $lang,
        'link'  => $link,
    ]);
    if ($written === 0) {
        error_log('[cdcf-notice] no article notice could be written');
        cdcf_new_article_release($post_id);
    }
    return $written;
}
