<?php

/**
 * Enqueue a translation job via Redis Queue (preferred) or WP Cron (fallback).
 *
 * @param int    $post_id     Target post ID.
 * @param int    $source_id   Source post ID to translate from.
 * @param string $target_lang Target language slug (e.g. 'it', 'fr').
 * @return string 'redis' or 'wp-cron' indicating which queue was used.
 */
function cdcf_enqueue_translation(int $post_id, int $source_id, string $target_lang): string {
    $queued = '';
    if (function_exists('redis_queue')) {
        try {
            $job = new CDCF_Translation_Job([
                'post_id'     => $post_id,
                'source_id'   => $source_id,
                'target_lang' => $target_lang,
            ]);
            // enqueue() returns false, without throwing, when Redis is
            // unreachable or the job record cannot be stored.
            if (redis_queue()->queue_manager->enqueue($job) !== false) {
                $queued = 'redis';
            } else {
                error_log('cdcf_enqueue_translation: Redis enqueue returned false, falling back to WP Cron');
            }
        } catch (\Throwable $e) {
            error_log('cdcf_enqueue_translation: Redis enqueue failed, falling back to WP Cron – ' . $e->getMessage());
        }
    }

    // Announced outside the try above: the job is in Redis by then, and a
    // listener's error must not queue it a second time through WP-Cron.
    if ($queued === 'redis') {
        cdcf_announce_translation_enqueued($post_id, $source_id, $target_lang, $queued);
        return $queued;
    }

    wp_schedule_single_event(time(), 'cdcf_async_translate', [$post_id, $source_id, $target_lang]);
    spawn_cron();
    cdcf_announce_translation_enqueued($post_id, $source_id, $target_lang, 'wp-cron');
    return 'wp-cron';
}

/**
 * Fire `cdcf_translation_enqueued`. The job is queued whatever a listener
 * does, so a listener's error is logged and goes no further.
 */
function cdcf_announce_translation_enqueued(int $post_id, int $source_id, string $target_lang, string $queue): void {
    try {
        do_action('cdcf_translation_enqueued', $post_id, $source_id, $target_lang, $queue);
    } catch (\Throwable $e) {
        error_log('cdcf_enqueue_translation: a cdcf_translation_enqueued listener failed – ' . $e->getMessage());
    }
}
