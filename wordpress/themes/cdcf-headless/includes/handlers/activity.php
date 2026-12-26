<?php
/**
 * The translation activity indicator's WordPress side.
 *
 *   GET  /cdcf/v1/activity         the caller's role and the snapshot they may see
 *   POST /cdcf/v1/activity/retry   administrators: queue one language again
 *
 * Plus the listeners that publish the queue's other jobs (state only) on the
 * activity channel. Request fields are sanitized by the args blocks in
 * functions.php.
 * Design: docs/superpowers/specs/2026-12-18-translation-activity-design.md.
 */

defined('ABSPATH') || exit;

/** How long a round stays in the snapshot, and how far back jobs are listed. */
const CDCF_ACTIVITY_WINDOW = 86400;

/** The queue plugin's job type for translations, which have their own events. */
const CDCF_ACTIVITY_TRANSLATION_JOB_TYPE = 'cdcf_translation';

/** Most queue jobs listed in one snapshot. */
const CDCF_ACTIVITY_JOBS_MAX = 200;

/**
 * What a user may see of the activity: `admin` (manage_options) everything,
 * `editor` (edit_others_posts) every article and event and their own bio,
 * `owner` (the author of one, or a user linked to a bio) their own, `none` nothing.
 */
function cdcf_activity_role(int $user_id): string {
    if ($user_id <= 0) {
        return 'none';
    }
    if (user_can($user_id, 'manage_options')) {
        return 'admin';
    }
    if (user_can($user_id, 'edit_others_posts')) {
        return 'editor';
    }
    $linked = array_filter(
        array_map('intval', (array) get_user_meta($user_id, 'author_team_member', true)),
        static fn (int $id): bool => $id > 0
    );
    if ($linked !== []) {
        return 'owner';
    }
    // Any article or event, drafts included; `lang` => '' keeps Polylang from
    // limiting the query to one language.
    $authored = get_posts([
        'post_type'      => CDCF_AUTHORED_TYPES,
        'author'         => $user_id,
        'post_status'    => ['publish', 'future', 'draft', 'pending', 'private'],
        'fields'         => 'ids',
        'posts_per_page' => 1,
        'no_found_rows'  => true,
        'lang'           => '',
    ]);
    return $authored !== [] ? 'owner' : 'none';
}

/**
 * Every original with a translation round, read in one query.
 *
 * @return array<int, array> original id => round
 */
function cdcf_activity_rounds(): array {
    global $wpdb;
    $rows = $wpdb->get_results(
        $wpdb->prepare(
            "SELECT post_id, meta_value FROM {$wpdb->postmeta} WHERE meta_key = %s",
            CDCF_TRANSLATION_ROUND_META_KEY
        ),
        ARRAY_A
    );
    $rounds = [];
    foreach ((array) $rows as $row) {
        $round = maybe_unserialize($row['meta_value'] ?? '');
        if (is_array($round) && isset($round['languages']) && is_array($round['languages'])) {
            $rounds[(int) $row['post_id']] = $round;
        }
    }
    return $rounds;
}

/** Whether a user with `$role` may see this original's translations. */
function cdcf_activity_can_see(int $user_id, string $role, int $original_id, string $post_type): bool {
    if ($role === 'admin') {
        return true;
    }
    if ($role === 'editor' && in_array($post_type, CDCF_AUTHORED_TYPES, true)) {
        return true;
    }
    if ($role !== 'editor' && $role !== 'owner') {
        return false;
    }
    if (!in_array($post_type, [...CDCF_AUTHORED_TYPES, 'team_member'], true)) {
        return false;
    }
    return in_array($user_id, cdcf_activity_owner_ids($original_id), true);
}

/**
 * One language of a round as the snapshot shows it. A target that failed
 * while its round still has it queued is waiting for an automatic retry.
 * The error text comes from the model or its provider and may quote what the
 * model wrote, so only administrators (`$with_error`) see it.
 *
 * @return array<string, mixed>
 */
function cdcf_activity_language(string $lang, int $post_id, string $round_status, bool $with_error): array {
    $status = $post_id > 0 ? (string) get_post_meta($post_id, CDCF_TRANSLATION_STATUS_META_KEY, true) : '';
    if ($status === '') {
        $status = 'unknown';
    } elseif ($status === 'failed' && $round_status === 'queued') {
        $status = 'retrying';
    }
    $meta = static fn (string $key): int => $post_id > 0 ? (int) get_post_meta($post_id, $key, true) : 0;
    return [
        'lang'    => $lang,
        'post_id' => $post_id,
        'status'  => $status,
        'step'    => $meta(CDCF_TRANSLATION_STEP_META_KEY),
        'steps'   => $meta(CDCF_TRANSLATION_STEPS_META_KEY),
        'step_at' => $meta(CDCF_TRANSLATION_STEP_AT_META_KEY),
        'attempt' => $meta('_cdcf_translation_attempt'),
        'error'   => $with_error && $post_id > 0 ? (string) get_post_meta($post_id, CDCF_TRANSLATION_ERROR_META_KEY, true) : '',
    ];
}

/**
 * The originals the user may see with a round started in the window or not
 * yet completed in every language (queued, under way, retried or failed for
 * good), newest round first. A finished round stays for the window only.
 *
 * @return list<array<string, mixed>>
 */
function cdcf_activity_items(int $user_id, string $role, int $now): array {
    $items = [];
    foreach (cdcf_activity_rounds() as $original_id => $round) {
        $started = (int) ($round['started_at'] ?? 0);
        // A finished round stays for the window from when it finished.
        $recent  = max($started, (int) ($round['finished_at'] ?? 0)) >= $now - CDCF_ACTIVITY_WINDOW;
        if (!$recent && cdcf_translation_round_is_finished($round)) {
            continue;
        }
        $post_type = (string) get_post_type($original_id);
        if ($post_type === '' || get_post_status($original_id) === 'trash') {
            continue;
        }
        if (!cdcf_activity_can_see($user_id, $role, $original_id, $post_type)) {
            continue;
        }
        $group = function_exists('pll_get_post_translations') ? (array) pll_get_post_translations($original_id) : [];
        // A language whose translation was deleted or unlinked since it was
        // queued will never complete: it is left out, so that the round can
        // still end and drop out of the list.
        $present = array_filter(
            $round['languages'],
            static fn ($lang): bool => (int) ($group[$lang] ?? 0) > 0,
            ARRAY_FILTER_USE_KEY
        );
        if ($present === [] || (!$recent && cdcf_translation_round_is_finished(['languages' => $present]))) {
            continue;
        }
        $languages = [];
        foreach ($present as $lang => $round_status) {
            $languages[] = cdcf_activity_language((string) $lang, (int) $group[$lang], (string) $round_status, $role === 'admin');
        }
        $items[] = [
            'original_id'      => $original_id,
            'post_type'        => $post_type,
            'title'            => (string) get_post_field('post_title', $original_id),
            'link'             => (string) get_permalink($original_id),
            'round_started_at' => $started,
            'languages'        => $languages,
        ];
    }
    usort($items, static fn (array $a, array $b): int => $b['round_started_at'] <=> $a['round_started_at']);
    return $items;
}

/**
 * A job-table time as Unix seconds. The table's times are unmarked: written
 * in UTC (date()), unless `$site_time`, for the times redis-queue 2.0.1
 * writes with current_time('mysql') in the site's timezone.
 */
function cdcf_activity_job_time($value, bool $site_time = false): int {
    if (!is_string($value) || $value === '') {
        return 0;
    }
    $zone = $site_time && function_exists('wp_timezone') ? wp_timezone() : new DateTimeZone('UTC');
    try {
        return (new DateTimeImmutable($value, $zone))->getTimestamp();
    } catch (\Exception $e) {
        return 0;
    }
}

/**
 * The queue's other jobs updated in the window, from soderlind/redis-queue's
 * `{prefix}redis_queue_jobs` table (created in src/Core/Redis_Queue.php,
 * create_tables()). Only type, state and times are read: `payload` and
 * `result` can hold email addresses.
 *
 * @return list<array{job_id: string, job_type: string, status: string, created_at: int, updated_at: int}>
 */
function cdcf_activity_jobs(int $now): array {
    global $wpdb;
    // The plugin writes updated_at sometimes in UTC (date()) and sometimes in
    // site time (current_time('mysql')): take the earlier cutoff.
    $cutoff = min(
        gmdate('Y-m-d H:i:s', $now - CDCF_ACTIVITY_WINDOW),
        (string) wp_date('Y-m-d H:i:s', $now - CDCF_ACTIVITY_WINDOW)
    );
    $table    = $wpdb->prefix . 'redis_queue_jobs';
    $suppress = method_exists($wpdb, 'suppress_errors') ? $wpdb->suppress_errors(true) : false;
    try {
        $rows = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT job_id, job_type, status, created_at, updated_at FROM {$table}"
                . ' WHERE job_type <> %s AND updated_at >= %s ORDER BY updated_at DESC LIMIT %d',
                CDCF_ACTIVITY_TRANSLATION_JOB_TYPE,
                $cutoff,
                CDCF_ACTIVITY_JOBS_MAX
            ),
            ARRAY_A
        );
    } finally {
        if (method_exists($wpdb, 'suppress_errors')) {
            $wpdb->suppress_errors($suppress);
        }
    }
    $jobs = [];
    foreach ((array) $rows as $row) {
        $status = (string) ($row['status'] ?? '');
        $jobs[] = [
            'job_id'     => (string) ($row['job_id'] ?? ''),
            'job_type'   => (string) ($row['job_type'] ?? ''),
            'status'     => $status,
            'created_at' => cdcf_activity_job_time($row['created_at'] ?? ''),
            // Job_Processor's completion and final failure stamp site time;
            // the queue manager's queued and processing stamp UTC.
            'updated_at' => cdcf_activity_job_time(
                $row['updated_at'] ?? '',
                in_array($status, ['completed', 'failed'], true)
            ),
        ];
    }
    return $jobs;
}

/**
 * What the user may see now: their role, the translations, and for
 * administrators the queue's other jobs.
 *
 * `generated_at` is taken before anything is read, so an event published
 * earlier (its `at`) is already reflected here and the website may drop it.
 *
 * @return array{role: string, user_id: int, generated_at: float, items: list<array<string, mixed>>, jobs: list<array<string, mixed>>}
 */
function cdcf_activity_snapshot(int $user_id): array {
    $generated_at = microtime(true);
    $role         = cdcf_activity_role($user_id);
    $out          = ['role' => $role, 'user_id' => $user_id, 'generated_at' => $generated_at, 'items' => [], 'jobs' => []];
    if ($role === 'none') {
        return $out;
    }
    $now          = time();
    $out['items'] = cdcf_activity_items($user_id, $role, $now);
    if ($role === 'admin') {
        $out['jobs'] = cdcf_activity_jobs($now);
    }
    return $out;
}

function cdcf_rest_activity_permission(): bool {
    return is_user_logged_in();
}

function cdcf_rest_activity(WP_REST_Request $request) {
    unset($request);
    return new WP_REST_Response(cdcf_activity_snapshot(get_current_user_id()), 200);
}

function cdcf_rest_activity_retry_permission(): bool {
    return current_user_can('manage_options');
}

/** Queue one translation target again, from the original it was made from. */
function cdcf_rest_activity_retry(WP_REST_Request $request) {
    $post_id = (int) $request['post_id'];
    if ($post_id <= 0 || !get_post($post_id)) {
        return new WP_Error('not_found', 'No such post.', ['status' => 404]);
    }
    $source_id = (int) get_post_meta($post_id, '_cdcf_translation_source', true);
    $lang      = function_exists('pll_get_post_language') ? (string) pll_get_post_language($post_id, 'slug') : '';
    if ($source_id <= 0 || $source_id === $post_id || $lang === '' || !get_post($source_id)) {
        return new WP_Error('not_a_translation', 'This post is not a translation.', ['status' => 409]);
    }
    // The source recorded on the target may be stale: a target moved to
    // another group must not be overwritten from its old original.
    $current = function_exists('pll_get_post') ? (int) pll_get_post($source_id, $lang) : 0;
    if ($current !== $post_id) {
        return new WP_Error('not_a_translation', "This post is no longer the original's translation.", ['status' => 409]);
    }
    // The panel names the original it showed the language under: a target
    // that has since become another original's translation is not retried
    // on a click about the first.
    $shown_under = (int) $request['original_id'];
    if ($shown_under > 0 && $shown_under !== $source_id) {
        return new WP_Error('moved', 'This translation now belongs to another original.', ['status' => 409]);
    }
    $refused = cdcf_refuse_unless_original($source_id);
    if ($refused instanceof WP_Error) {
        return $refused;
    }
    $queued = function_exists('cdcf_enqueue_translation')
        ? cdcf_enqueue_translation($post_id, $source_id, $lang) !== ''
        : cdcf_translation_queue_on_cron($post_id, $source_id, $lang);
    if (!$queued) {
        return new WP_Error('not_queued', 'The translation could not be queued.', ['status' => 503]);
    }
    return new WP_REST_Response(['post_id' => $post_id, 'queued' => $lang], 200);
}

/*
 * Queue job events. Hooked on soderlind/redis-queue 2.0.1's job lifecycle
 * actions (functions.php):
 *   redis_queue_job_enqueued($job_id, $job)              src/Core/Redis_Queue_Manager.php enqueue()
 *   redis_queue_job_dequeued($job_data)                  src/Core/Redis_Queue_Manager.php dequeue()
 *   redis_queue_job_completed($job_id, $result)          src/Core/Job_Processor.php handle_successful_job()
 *   redis_queue_job_retried($job_id, $job, $attempt, $delay)   src/Core/Job_Processor.php retry_job()
 *   redis_queue_job_permanently_failed($job_id, $result) src/Core/Job_Processor.php mark_job_failed()
 * Statuses are the table's own (queued, processing, completed, failed), plus
 * `retried` for an id whose job continues under a new one.
 * Translations are left out: they publish their own, richer events.
 */

/** Publish a job's state, unless it is a translation. */
function cdcf_activity_publish_job(string $job_id, string $job_type, string $status): void {
    if ($job_id === '' || $job_type === '' || $job_type === CDCF_ACTIVITY_TRANSLATION_JOB_TYPE) {
        return;
    }
    cdcf_activity_publish([
        'type'     => 'job',
        'job_id'   => $job_id,
        'job_type' => $job_type,
        'status'   => $status,
    ]);
}

/** A job's type from the plugin's table (the type column alone), or ''. */
function cdcf_activity_job_type(string $job_id): string {
    global $wpdb;
    $type = $wpdb->get_var($wpdb->prepare(
        "SELECT job_type FROM {$wpdb->prefix}redis_queue_jobs WHERE job_id = %s",
        $job_id
    ));
    return is_string($type) ? $type : '';
}

/** A job object's type, or ''. */
function cdcf_activity_job_object_type($job): string {
    return is_object($job) && method_exists($job, 'get_job_type') ? (string) $job->get_job_type() : '';
}

/** Run a listener body; a listener never fails the queue. */
function cdcf_activity_job_listener(callable $fn): void {
    try {
        $fn();
    } catch (\Throwable $e) {
        error_log('[cdcf-activity] publishing a job event failed: ' . $e->getMessage());
    }
}

function cdcf_activity_on_job_enqueued($job_id, $job = null): void {
    cdcf_activity_job_listener(static function () use ($job_id, $job): void {
        cdcf_activity_publish_job((string) $job_id, cdcf_activity_job_object_type($job), 'queued');
    });
}

function cdcf_activity_on_job_dequeued($job_data): void {
    cdcf_activity_job_listener(static function () use ($job_data): void {
        $data = is_array($job_data) ? $job_data : [];
        cdcf_activity_publish_job((string) ($data['job_id'] ?? ''), (string) ($data['job_type'] ?? ''), 'processing');
    });
}

function cdcf_activity_on_job_completed($job_id, $result = null): void {
    unset($result);
    cdcf_activity_job_listener(static function () use ($job_id): void {
        cdcf_activity_publish_job((string) $job_id, cdcf_activity_job_type((string) $job_id), 'completed');
    });
}

/**
 * The plugin retries by queuing a copy under a new id (published by the
 * enqueued listener), so the old id ends here: `retried` is terminal. Its
 * record, set back to queued by the plugin, is deleted by
 * cdcf-redis-translations (cdcf_delete_superseded_job_record()).
 */
function cdcf_activity_on_job_retried($job_id, $job = null, $attempt = 0, $delay = 0): void {
    unset($attempt, $delay);
    cdcf_activity_job_listener(static function () use ($job_id, $job): void {
        cdcf_activity_publish_job((string) $job_id, cdcf_activity_job_object_type($job), 'retried');
    });
}

function cdcf_activity_on_job_permanently_failed($job_id, $result = null): void {
    unset($result);
    cdcf_activity_job_listener(static function () use ($job_id): void {
        cdcf_activity_publish_job((string) $job_id, cdcf_activity_job_type((string) $job_id), 'failed');
    });
}
