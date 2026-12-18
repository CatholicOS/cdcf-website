<?php
/**
 * Progress of a translation, and its queued and final-failure signals.
 *
 * A step is one call to the AI. cdcf_process_translation() knows before its
 * first call how many it will make, records the total, and counts each call
 * that succeeds. Every change is published for the website's live indicator.
 * Design: docs/superpowers/specs/2026-12-18-translation-activity-design.md.
 */

defined('ABSPATH') || exit;

const CDCF_TRANSLATION_STEPS_META_KEY   = '_cdcf_translation_steps';
const CDCF_TRANSLATION_STEP_META_KEY    = '_cdcf_translation_step';
const CDCF_TRANSLATION_STEP_AT_META_KEY = '_cdcf_translation_step_at';

/** Publish the target's current state, when the publisher is loaded. */
function cdcf_translation_progress_publish(int $post_id): void {
    if (!function_exists('cdcf_activity_publish') || !function_exists('cdcf_activity_translation_event')) {
        return;
    }
    try {
        cdcf_activity_publish(cdcf_activity_translation_event($post_id));
    } catch (\Throwable $e) {
        // Progress is informative: it never fails a translation.
        return;
    }
}

/** Record that a translation will take `$total` AI calls, none made yet. */
function cdcf_translation_steps_begin(int $post_id, int $total): void {
    if ($post_id <= 0) {
        return;
    }
    update_post_meta($post_id, CDCF_TRANSLATION_STEPS_META_KEY, max(0, $total));
    update_post_meta($post_id, CDCF_TRANSLATION_STEP_META_KEY, 0);
    update_post_meta($post_id, CDCF_TRANSLATION_STEP_AT_META_KEY, time());
    cdcf_translation_progress_publish($post_id);
}

/** Count one more AI call that succeeded. */
function cdcf_translation_step_done(int $post_id): void {
    if ($post_id <= 0) {
        return;
    }
    $step = (int) get_post_meta($post_id, CDCF_TRANSLATION_STEP_META_KEY, true) + 1;
    update_post_meta($post_id, CDCF_TRANSLATION_STEP_META_KEY, $step);
    update_post_meta($post_id, CDCF_TRANSLATION_STEP_AT_META_KEY, time());
    cdcf_translation_progress_publish($post_id);
}

/**
 * Listener for `cdcf_translation_enqueuing` (fired by the queue plugin just
 * before it queues the job), so that every way of queuing a translation
 * records its original, its queued state and its round. Recorded before the
 * job exists, so that nothing the job writes, however soon it runs, is
 * overwritten by the queued state. `cdcf_translation_enqueue_failed` undoes
 * it when no queue took the job.
 */
function cdcf_activity_on_enqueued($post_id, $source_id, $lang, $queue = ''): void {
    $post_id   = (int) $post_id;
    $source_id = (int) $source_id;
    if ($post_id <= 0) {
        return;
    }
    // The job is queued already: nothing here may fail the caller.
    try {
        if ($source_id > 0) {
            update_post_meta($post_id, '_cdcf_translation_source', $source_id);
        }
        if (function_exists('cdcf_translation_status_set_enqueued')) {
            cdcf_translation_status_set_enqueued($post_id);
        }
        if ($source_id > 0 && function_exists('cdcf_translation_round_join')) {
            cdcf_translation_round_join($source_id, (string) $lang);
        }
    } catch (\Throwable $e) {
        error_log('[cdcf-activity] recording a queued translation failed: ' . $e->getMessage());
    }
}

/**
 * Listener for `cdcf_translation_enqueue_failed`: no queue took the job
 * recorded as queued. The target shows as failed, so that it can be
 * retried, and its round no longer waits for it.
 */
function cdcf_activity_on_enqueue_failed($post_id, $source_id, $lang): void {
    $post_id   = (int) $post_id;
    $source_id = (int) $source_id;
    $lang      = (string) $lang;
    if ($post_id <= 0) {
        return;
    }
    try {
        if (function_exists('cdcf_translation_status_set_failed')) {
            cdcf_translation_status_set_failed($post_id, 'The translation could not be queued.');
        }
        if ($source_id > 0 && $lang !== '' && function_exists('cdcf_translation_round_settle')) {
            cdcf_translation_round_locked(
                $source_id,
                static fn (): bool => cdcf_translation_round_settle($source_id, $lang, 'failed')
            );
        }
    } catch (\Throwable $e) {
        error_log('[cdcf-activity] recording a translation that was not queued failed: ' . $e->getMessage());
    }
}

/**
 * Queue a translation on WP-Cron, for when the queue plugin is not loaded,
 * recording what the plugin's `cdcf_translation_enqueuing` listener would
 * (source, queued status, round). WP-Cron refuses an event (false) when it
 * cannot store it, or when the same one is already due within ten minutes,
 * which is queued all the same. False when the job is not queued; the
 * record is then undone as the plugin's `cdcf_translation_enqueue_failed`
 * would.
 */
function cdcf_translation_queue_on_cron(int $post_id, int $source_id, string $lang): bool {
    // Recorded first: spawn_cron() can run the job at once.
    cdcf_activity_on_enqueued($post_id, $source_id, $lang, 'wp-cron');
    $args = [$post_id, $source_id, $lang];
    if (wp_schedule_single_event(time(), 'cdcf_async_translate', $args) === false
        && wp_next_scheduled('cdcf_async_translate', $args) === false) {
        error_log(sprintf('[cdcf-activity] WP-Cron refused the translation of post %d into %s', $post_id, $lang));
        cdcf_activity_on_enqueue_failed($post_id, $source_id, $lang);
        return false;
    }
    spawn_cron();
    return true;
}

/**
 * The WP-Cron run of a translation. WP-Cron does not retry, so a failure is
 * final at once.
 *
 * @return true|WP_Error
 */
function cdcf_async_translate_once($post_id, $source_id, $lang) {
    update_post_meta((int) $post_id, '_cdcf_translation_attempt', 1);
    $result = cdcf_process_translation($post_id, $source_id, $lang);
    if (is_wp_error($result)) {
        do_action('cdcf_translation_gave_up', (int) $post_id, (string) $lang, $result->get_error_message());
    }
    return $result;
}
