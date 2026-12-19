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
 * @param list<array<string, mixed>> $rows Ordered `id DESC`.
 * @return list<array<string, mixed>>
 */
function cdcf_job_history_group(array $rows): array {
    $entries = [];
    $open    = []; // original id => index in $entries of its open batch.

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
