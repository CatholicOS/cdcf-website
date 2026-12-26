<?php
/**
 * Scheduled articles and events go public on time. WordPress leaves this to
 * WP-Cron, which runs only when the CMS is visited; here a delayed queue job
 * does it, within a polling interval of the worker. WP-Cron's own event stays
 * as the fallback: whichever comes second finds nothing to do.
 *
 * An article can also ask for its translations when it goes public
 * (CDCF_TRANSLATE_ON_PUBLISH_META), by schedule or by an editor's approval.
 */

defined('ABSPATH') || exit;

const CDCF_PUBLISH_JOB = 'cdcf_publish';
const CDCF_TRANSLATE_ON_PUBLISH_META = '_cdcf_translate_on_publish';

/** How long after publication the queue checks that the translations were queued. */
const CDCF_TRANSLATE_CHECK_DELAY = 120;

/**
 * Run `$work` while no other request saves or publishes this item; null when
 * the lock is not free within `$wait` seconds.
 */
function cdcf_with_article_lock(int $post_id, int $wait, callable $work): mixed {
    global $wpdb;
    $lock = 'cdcf_my_article_' . $post_id;
    if ((string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $lock, $wait)) !== '1') {
        return null;
    }
    try {
        // Read the database, not what this request cached before the lock.
        clean_post_cache($post_id);
        // ACF keeps what it read until the request ends.
        $read = function_exists('acf_get_store') ? acf_get_store('values') : false;
        if ($read) {
            $read->reset();
        }
        return $work();
    } finally {
        $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
    }
}

/**
 * Publish a scheduled item whose time has come; one moved later has its own
 * job. Under the website editor's lock, so that one taken back or moved there
 * meanwhile is not published.
 *
 * @return bool False when the item was being saved: try again.
 */
function cdcf_publish_when_due(int $post_id): bool {
    if ($post_id <= 0) {
        return true;
    }
    return cdcf_with_article_lock($post_id, 10, static function () use ($post_id): bool {
        $post = get_post($post_id);
        if ($post instanceof WP_Post && $post->post_status === 'future'
            && $post->post_date_gmt <= gmdate('Y-m-d H:i:s')) {
            wp_publish_post($post_id);
        }
        return true;
    }) ?? false;
}

/** Queue a CDCF_Publish_Job; false when the queue is missing or refuses. */
function cdcf_queue_publish_job(array $payload, int $delay): bool {
    if (!function_exists('redis_queue') || !class_exists('CDCF_Publish_Job')) {
        return false;
    }
    try {
        return redis_queue()->queue_manager->enqueue(new CDCF_Publish_Job($payload), $delay) !== false;
    } catch (\Throwable $e) {
        return false;
    }
}

/** `transition_post_status`: queue the publication of a scheduled item. */
function cdcf_schedule_publish_job(string $new, string $old, WP_Post $post): void {
    unset($old); // A new date on an item already scheduled counts too.
    if ($new !== 'future' || !in_array($post->post_type, ['post', 'event'], true)) {
        return;
    }
    // At least a second, as the queue takes 0 as "no delay".
    $delay = max(1, (int) strtotime($post->post_date_gmt . ' UTC') - time());
    if (!cdcf_queue_publish_job(['post_id' => $post->ID], $delay)) {
        // A fixed message: exception text could carry connection details.
        error_log('[cdcf-publish] scheduling failed, leaving it to WP-Cron');
    }
}

/**
 * `transition_post_status`: translate an article that asked for it.
 *
 * Whoever schedules or publishes it answers for the request, which may be a
 * contributor's: without the right to translate it, the request is dropped.
 * One already scheduled was allowed then, whoever publishes it: on time that
 * is the queue's worker, with an account of its own.
 */
function cdcf_translate_on_publish(string $new, string $old, WP_Post $post): void {
    if ($old === 'publish' && $new !== 'publish') {
        // Withdrawn: what was still to be queued ends with that publication.
        delete_post_meta($post->ID, CDCF_TRANSLATE_ON_PUBLISH_META);
        return;
    }
    if (!in_array($new, ['future', 'publish'], true) || $old === 'publish'
        || (string) get_post_meta($post->ID, CDCF_TRANSLATE_ON_PUBLISH_META, true) !== '1') {
        return;
    }
    $allowed = $old === 'future' && $new === 'publish';
    if (!$allowed && get_current_user_id() > 0 && cdcf_translate_all_caller_denied($post->ID) !== null) {
        delete_post_meta($post->ID, CDCF_TRANSLATE_ON_PUBLISH_META);
        error_log("[cdcf-publish] article {$post->ID} was not translated: its publisher may not translate it");
        return;
    }
    if ($new !== 'publish') {
        return;
    }
    $post_id = $post->ID;
    // In case this request stops before the end, or not every language is
    // accepted. It finds nothing to do otherwise.
    cdcf_queue_publish_job(['post_id' => $post_id, 'translate' => true], CDCF_TRANSLATE_CHECK_DELAY);
    // After the request's other work on the article is stored.
    add_action('shutdown', static function () use ($post_id): void {
        if (!cdcf_queue_requested_translations($post_id)) {
            error_log("[cdcf-publish] the translations of article {$post_id} could not all be queued");
        }
    });
}

/**
 * Queue the translations a published article still asks for. The request is
 * dropped once every language is accepted; until then it holds '1' for all of
 * them, or the ones still missing ("de,fr"), so none is translated twice.
 * Under the editor's lock, so that two attempts, or an attempt and a save,
 * never work on the same request.
 *
 * @return bool Whether nothing is left to queue.
 */
function cdcf_queue_requested_translations(int $post_id): bool {
    return cdcf_with_article_lock($post_id, 10, static fn (): bool => cdcf_queue_missing_translations($post_id)) ?? false;
}

/**
 * The work of cdcf_queue_requested_translations(), under its lock.
 *
 * @param list<string> $queued Receives the languages queued now.
 */
function cdcf_queue_missing_translations(int $post_id, array &$queued = []): bool {
    $wanted = (string) get_post_meta($post_id, CDCF_TRANSLATE_ON_PUBLISH_META, true);
    if ($wanted === '' || get_post_status($post_id) !== 'publish') {
        return true;
    }
    if ($wanted === '1') {
        $result = cdcf_enqueue_all_translations($post_id);
        if (is_wp_error($result)) {
            return false;
        }
        $queued  = $result['queued'];
        $missing = array_diff(
            (array) pll_languages_list(['fields' => 'slug']),
            [$result['source_lang']],
            $queued
        );
    } else {
        $asked   = explode(',', $wanted);
        $missing = array_filter(
            $asked,
            static fn (string $lang): bool => is_wp_error(cdcf_enqueue_post_translation($post_id, $lang))
        );
        $queued = array_values(array_diff($asked, $missing));
    }
    if ($missing === []) {
        delete_post_meta($post_id, CDCF_TRANSLATE_ON_PUBLISH_META);
        return true;
    }
    update_post_meta($post_id, CDCF_TRANSLATE_ON_PUBLISH_META, implode(',', $missing));
    return false;
}
