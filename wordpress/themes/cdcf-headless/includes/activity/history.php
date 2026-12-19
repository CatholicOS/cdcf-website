<?php
/**
 * Job history: finished queue rows grouped into entries for administrators.
 *
 * A translation round queues one job per language within seconds; the history
 * shows them as one entry per original. Other jobs are one entry each. Only
 * type, state, times and a cut error message are carried: `payload` and
 * `result` can hold email addresses and never leave this file.
 */

defined('ABSPATH') || exit;

/** Rows of one original queued less than this many seconds apart (chained) are one batch. */
const CDCF_JOB_HISTORY_BATCH_GAP = 60;

/** Longest error message kept, as elsewhere in the translation status. */
const CDCF_JOB_HISTORY_ERROR_LENGTH = 500;

/**
 * Whether a row queued at `$created_at` (older than the entry) could still
 * join the entry's batch.
 *
 * @param array{queued_at: int} $entry
 */
function cdcf_job_history_batch_open(array $entry, int $created_at): bool {
    return $entry['queued_at'] - $created_at <= CDCF_JOB_HISTORY_BATCH_GAP;
}

/**
 * Group rows, newest first, into history entries ordered by each entry's
 * newest row.
 *
 * `$state` carries `entries` and `open` (original id => index in `entries` of
 * its open batch) between calls, so rows can be fed chunk by chunk.
 *
 * @param list<array<string, mixed>> $rows Ordered `id DESC`.
 * @param array{entries?: list<?array<string, mixed>>, open?: array<int, int>}|null $state
 * @return list<array<string, mixed>>
 */
function cdcf_job_history_group(array $rows, ?array &$state = null): array {
    $state ??= [];
    $state  += ['entries' => [], 'open' => []];
    $entries = &$state['entries'];
    $open    = &$state['open'];

    foreach ($rows as $row) {
        $status   = (string) ($row['status'] ?? '');
        $failed   = $status === 'failed';
        $queued   = cdcf_activity_job_time($row['created_at'] ?? '');
        $finished = cdcf_activity_job_time($failed ? ($row['failed_at'] ?? '') : ($row['updated_at'] ?? ''), true);
        $error    = mb_substr((string) ($row['error_message'] ?? ''), 0, CDCF_JOB_HISTORY_ERROR_LENGTH);
        $type     = (string) ($row['job_type'] ?? '');

        $payload = [];
        if ($type === CDCF_ACTIVITY_TRANSLATION_JOB_TYPE && is_string($row['payload'] ?? null)) {
            $decoded = json_decode($row['payload'], true);
            $payload = is_array($decoded) ? $decoded : [];
        }

        if ($type !== CDCF_ACTIVITY_TRANSLATION_JOB_TYPE) {
            $entries[] = [
                'kind'        => 'job',
                'job_id'      => (string) ($row['job_id'] ?? ''),
                'job_type'    => $type,
                'status'      => $status,
                'attempts'    => (int) ($row['attempts'] ?? 0),
                'queued_at'   => $queued,
                'finished_at' => $finished,
                'error'       => $error,
            ];
            continue;
        }

        $post_id  = (int) ($payload['post_id'] ?? 0);
        $original = (int) ($payload['source_id'] ?? 0) ?: $post_id;
        $language = [
            'lang'        => (string) ($payload['target_lang'] ?? ''),
            'post_id'     => $post_id,
            'status'      => $status,
            'finished_at' => $finished,
            'error'       => $error,
        ];

        if (isset($open[$original]) && cdcf_job_history_batch_open($entries[$open[$original]], $queued)) {
            $index = $open[$original];
            $entry = &$entries[$index];
            $entry['languages'][] = $language;
            $entry['queued_at']   = min($entry['queued_at'], $queued);
            $entry['finished_at'] = max($entry['finished_at'], $finished);
            if ($failed) {
                $entry['status'] = 'failed';
            }
            unset($entry);
            continue;
        }

        $entries[]        = [
            'kind'        => 'translation',
            'original_id' => $original,
            'status'      => $failed ? 'failed' : 'completed',
            'queued_at'   => $queued,
            'finished_at' => $finished,
            'languages'   => [$language],
        ];
        $open[$original] = count($entries) - 1;
    }

    return $entries;
}

/** Entries per page of the history. */
const CDCF_JOB_HISTORY_PAGE_SIZE = 25;

/** Last page that can be asked for. */
const CDCF_JOB_HISTORY_MAX_PAGE = 100;

/** Rows read from the queue's table at a time. */
const CDCF_JOB_HISTORY_CHUNK = 200;

/**
 * Run a read on the queue's table without logging or printing its error: the
 * table is missing when the queue plugin is not active.
 *
 * @return list<array<string, mixed>>
 */
function cdcf_job_history_read(string $sql): array {
    global $wpdb;
    $suppress = method_exists($wpdb, 'suppress_errors') ? $wpdb->suppress_errors(true) : false;
    try {
        $rows = $wpdb->get_results($sql, ARRAY_A);
    } finally {
        if (method_exists($wpdb, 'suppress_errors')) {
            $wpdb->suppress_errors($suppress);
        }
    }
    return is_array($rows) ? $rows : [];
}

/**
 * One page of the finished jobs, newest first.
 *
 * Rows are read in chunks until the page and one entry more are certain: a
 * batch is whole only once no row still to be read could join it.
 *
 * @return array{entries: list<array<string, mixed>>, page: int, has_more: bool, types: list<string>}
 */
function cdcf_job_history(string $type, string $status, int $page): array {
    global $wpdb;
    $page  = max(1, min(CDCF_JOB_HISTORY_MAX_PAGE, $page));
    $table = $wpdb->prefix . 'redis_queue_jobs';
    $need  = $page * CDCF_JOB_HISTORY_PAGE_SIZE;

    $where = "status IN ('completed','failed')";
    $args  = [];
    if ($type !== '') {
        $where .= ' AND job_type = %s';
        $args[] = $type;
    }

    // Applied to the grouped entries, so a batch kept keeps all its languages.
    $keeps   = static fn ($e) => $e !== null && ($status === '' || $e['status'] === $status);
    $state   = [];
    $final   = 0; // Entries below this index can no longer change.
    $kept    = 0; // Of those, the ones the status filter keeps.
    $last_id = PHP_INT_MAX;
    while (true) {
        $sql = $wpdb->prepare(
            // The payload is read for translations alone: other jobs' can hold email addresses.
            'SELECT id, job_id, job_type, status, attempts, created_at, updated_at, failed_at, error_message,'
            . ' CASE WHEN job_type = %s THEN payload END AS payload'
            . " FROM {$table} WHERE {$where} AND id < %d ORDER BY id DESC LIMIT %d",
            ...array_merge([CDCF_ACTIVITY_TRANSLATION_JOB_TYPE], $args, [$last_id, CDCF_JOB_HISTORY_CHUNK])
        );
        $chunk = cdcf_job_history_read($sql);
        cdcf_job_history_group($chunk, $state);
        if (!$chunk) {
            break;
        }

        // The next row is older than the last one read: a batch it can no
        // longer join is closed for good.
        $last    = $chunk[count($chunk) - 1];
        $last_id = (int) $last['id'];
        $created = cdcf_activity_job_time($last['created_at'] ?? '');
        foreach ($state['open'] as $original => $index) {
            if (!cdcf_job_history_batch_open($state['entries'][$index], $created)) {
                unset($state['open'][$original]);
            }
        }
        // Settled entries the filter drops are not kept, so a rare filter
        // over a long history holds only what it shows.
        $limit = $state['open'] ? min($state['open']) : count($state['entries']);
        for (; $final < $limit; $final++) {
            if ($keeps($state['entries'][$final])) {
                $kept++;
            } else {
                $state['entries'][$final] = null;
            }
        }

        // $kept counts settled entries alone, which come before every open
        // batch: once it passes the page, the page and the next entry are final.
        if (count($chunk) < CDCF_JOB_HISTORY_CHUNK || $kept > $need) {
            break;
        }
    }

    $entries  = array_values(array_filter($state['entries'] ?? [], $keeps));
    $has_more = $page < CDCF_JOB_HISTORY_MAX_PAGE && count($entries) > $need;
    $entries  = array_slice($entries, ($page - 1) * CDCF_JOB_HISTORY_PAGE_SIZE, CDCF_JOB_HISTORY_PAGE_SIZE);

    return [
        'entries'  => cdcf_job_history_with_originals($entries),
        'page'     => $page,
        'has_more' => $has_more,
        'types'    => cdcf_job_history_types($table),
    ];
}

/**
 * Give each translation entry its original's type, title and link, looked up
 * once per original.
 *
 * @param list<array<string, mixed>> $entries
 * @return list<array<string, mixed>>
 */
function cdcf_job_history_with_originals(array $entries): array {
    $originals = [];
    foreach ($entries as $i => $entry) {
        if ($entry['kind'] !== 'translation') {
            continue;
        }
        $id = (int) $entry['original_id'];
        if (!isset($originals[$id])) {
            // An original in the trash is as good as gone.
            $exists         = (bool) get_post($id) && get_post_status($id) !== 'trash';
            $originals[$id] = [
                'exists'    => $exists,
                'post_type' => $exists ? (string) get_post_type($id) : '',
                'title'     => $exists ? (string) get_post_field('post_title', $id) : '',
                'link'      => $exists ? (string) get_permalink($id) : '',
            ];
        }
        $entries[$i] = array_merge($entry, $originals[$id]);
    }
    return $entries;
}

/**
 * Every job type in the table, for the filter.
 *
 * @return list<string>
 */
function cdcf_job_history_types(string $table): array {
    $types = [];
    foreach (cdcf_job_history_read("SELECT DISTINCT job_type FROM {$table} ORDER BY job_type") as $row) {
        $types[] = (string) ($row['job_type'] ?? '');
    }
    return $types;
}

function cdcf_rest_activity_history_permission(): bool {
    return current_user_can('manage_options');
}

function cdcf_rest_activity_history(WP_REST_Request $request) {
    return new WP_REST_Response(
        cdcf_job_history((string) $request['type'], (string) $request['status'], (int) $request['page']),
        200
    );
}
