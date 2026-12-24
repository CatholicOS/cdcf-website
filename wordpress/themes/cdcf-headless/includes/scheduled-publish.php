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

/** Publish a scheduled item whose time has come; one moved later has its own job. */
function cdcf_publish_when_due(int $post_id): void {
    clean_post_cache($post_id);
    $post = $post_id > 0 ? get_post($post_id) : null;
    if (!$post instanceof WP_Post || $post->post_status !== 'future'
        || $post->post_date_gmt > gmdate('Y-m-d H:i:s')) {
        return;
    }
    wp_publish_post($post_id);
}

/** `transition_post_status`: queue the publication of a scheduled item. */
function cdcf_schedule_publish_job(string $new, string $old, WP_Post $post): void {
    unset($old); // A new date on an item already scheduled counts too.
    if ($new !== 'future' || !in_array($post->post_type, ['post', 'event'], true) 
        || !function_exists('redis_queue') || !class_exists('CDCF_Publish_Job')) {
        return;
    }
    // At least a second, as the queue takes 0 as "no delay".
    $delay = max(1, (int) strtotime($post->post_date_gmt . ' UTC') - time());
    try {
        $queued = redis_queue()->queue_manager->enqueue(new CDCF_Publish_Job(['post_id' => $post->ID]), $delay) !== false;
    } catch (\Throwable $e) {
        $queued = false;
    }
    if (!$queued) {
        // A fixed message: exception text could carry connection details.
        error_log('[cdcf-publish] scheduling failed, leaving it to WP-Cron');
    }
}

/** `transition_post_status`: translate an article that asked for it. */
function cdcf_translate_on_publish(string $new, string $old, WP_Post $post): void {
    if ($new !== 'publish' || $old === 'publish'
        || (string) get_post_meta($post->ID, CDCF_TRANSLATE_ON_PUBLISH_META, true) !== '1') {
        return;
    }
    delete_post_meta($post->ID, CDCF_TRANSLATE_ON_PUBLISH_META);
    $post_id = $post->ID;
    // After the request's other work on the article is stored.
    add_action('shutdown', static function () use ($post_id): void {
        $result = cdcf_enqueue_all_translations($post_id);
        if (is_wp_error($result) || $result['errors'] !== []) {
            error_log("[cdcf-publish] the translations of article {$post_id} could not all be queued");
        }
    });
}
