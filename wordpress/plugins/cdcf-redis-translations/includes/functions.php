<?php

/**
 * Enqueue a translation job via Redis Queue (preferred) or WP Cron (fallback).
 *
 * @param int    $post_id     Target post ID.
 * @param int    $source_id   Source post ID to translate from.
 * @param string $target_lang Target language slug (e.g. 'it', 'fr').
 * @return string 'redis' or 'wp-cron' indicating which queue was used, or ''
 *                when neither accepted the job.
 */
function cdcf_enqueue_translation(int $post_id, int $source_id, string $target_lang): string {
    // Announced before the job exists: the worker can take it at once, and
    // what it writes must not be overwritten by a queued state recorded
    // afterwards. `cdcf_translation_enqueue_failed` follows when no queue
    // takes it.
    cdcf_translation_announce('cdcf_translation_enqueuing', [$post_id, $source_id, $target_lang]);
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

    // WP-Cron refuses an event (false) when it cannot store it, or when the
    // same one is already due within ten minutes, which is queued all the
    // same. Nothing is announced for a job that is not queued.
    $args = [$post_id, $source_id, $target_lang];
    if (wp_schedule_single_event(time(), 'cdcf_async_translate', $args) === false
        && wp_next_scheduled('cdcf_async_translate', $args) === false) {
        error_log('cdcf_enqueue_translation: WP Cron refused the job as well; it is not queued');
        cdcf_translation_announce('cdcf_translation_enqueue_failed', [$post_id, $source_id, $target_lang]);
        return '';
    }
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

/**
 * Fire one of the enqueue actions. The caller goes on whatever a listener
 * does, so a listener's error is logged and goes no further.
 *
 * @param list<mixed> $args
 */
function cdcf_translation_announce(string $hook, array $args): void {
    try {
        do_action($hook, ...$args);
    } catch (\Throwable $e) {
        error_log("cdcf_enqueue_translation: a {$hook} listener failed – " . $e->getMessage());
    }
}
