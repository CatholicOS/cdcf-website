<?php
/**
 * Translation rounds, and the bell notices about translations.
 *
 * A round is the set of languages of one original queued together (Translate
 * All, a Substack import, a bio save, …), kept on the original. Once every
 * language of the round has completed, and the item then has a completed
 * translation in every other language, one success notice is written; a
 * language whose last automatic attempt failed writes a failure notice and
 * keeps the round open until a Retry completes it.
 * Design: docs/superpowers/specs/2026-12-18-translation-activity-design.md.
 */

defined('ABSPATH') || exit;

const CDCF_TRANSLATION_ROUND_META_KEY = '_cdcf_translation_round';

/**
 * Run `$fn` holding the original's round lock: two languages can complete,
 * or be queued, at the same moment. Without a lock it still runs, since a
 * lost notice is worse than a rare duplicate.
 *
 * @template T
 * @param callable(): T $fn
 * @return T
 */
function cdcf_translation_round_locked(int $original_id, callable $fn) {
    global $wpdb;
    $lock   = 'cdcf_round_' . $original_id;
    $has_db = isset($wpdb) && is_object($wpdb) && method_exists($wpdb, 'get_var');
    $locked = $has_db
        && (int) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $lock, 10)) === 1;
    try {
        return $fn();
    } finally {
        if ($locked) {
            $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
        }
    }
}

/** The original's round meta as stored, read fresh, '' when there is none. */
function cdcf_translation_round_raw(int $original_id) {
    // The queue worker is long-lived and its object cache may hold what
    // another process has since changed.
    if (function_exists('wp_cache_delete')) {
        wp_cache_delete($original_id, 'post_meta');
    }
    return get_post_meta($original_id, CDCF_TRANSLATION_ROUND_META_KEY, true);
}

/** @param mixed $raw */
function cdcf_translation_round_valid($raw): bool {
    return is_array($raw) && isset($raw['languages']) && is_array($raw['languages']);
}

/**
 * The original's round, read fresh.
 *
 * @return array{id: string, started_at: int, notice_from?: string, finished_at?: int, languages: array<string, string>, repeats?: list<string>, announced?: bool, notice_since?: string, notice_languages?: list<string>}|null
 */
function cdcf_translation_round_get(int $original_id): ?array {
    $raw = cdcf_translation_round_raw($original_id);
    return cdcf_translation_round_valid($raw) ? $raw : null;
}

/**
 * Change the original's round: `$change` gets the round as stored (null when
 * there is none) and returns the new round, or null to leave it as it is.
 * The write lands only if the round is still what was read; otherwise it is
 * read and changed again. The round lock makes that rare, and this keeps a
 * writer that could not get the lock from undoing another's change.
 *
 * @param callable(array|null): (array|null) $change
 * @return array|null the round as written, or null when nothing was written
 */
function cdcf_translation_round_update(int $original_id, callable $change): ?array {
    for ($attempt = 0; $attempt < 10; $attempt++) {
        if ($attempt > 0) {
            // Writers that keep colliding wait a little, each its own time.
            usleep(random_int(5_000, 50_000));
        }
        $raw   = cdcf_translation_round_raw($original_id);
        $round = cdcf_translation_round_valid($raw) ? $raw : null;
        $new   = $change($round);
        if ($new === null) {
            return null;
        }
        if ($new === $round) {
            return $new;
        }
        $written = $raw === '' || $raw === false || $raw === null
            ? add_post_meta($original_id, CDCF_TRANSLATION_ROUND_META_KEY, $new, true)
            // With the previous value, the update is a compare-and-swap.
            : update_post_meta($original_id, CDCF_TRANSLATION_ROUND_META_KEY, $new, $raw);
        if ($written) {
            return $new;
        }
    }
    error_log('[cdcf-activity] the translation round of ' . $original_id . ' kept changing; a change was dropped');
    return null;
}

/** @param array{languages: array<string, string>} $round */
function cdcf_translation_round_is_finished(array $round): bool {
    foreach ($round['languages'] as $status) {
        if ($status !== 'completed') {
            return false;
        }
    }
    return true;
}

/** Now in UTC to the microsecond, in the format of a notice's `created_at`. */
function cdcf_translation_round_now(): string {
    return (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
}

/**
 * When a round started, in the format of a notice's `created_at`. A round
 * recorded before `notice_from` existed has its start to the second.
 *
 * @param array{started_at?: int, notice_from?: string} $round
 */
function cdcf_translation_round_notice_from(array $round): string {
    $from = (string) ($round['notice_from'] ?? '');
    return $from !== '' ? $from : gmdate('Y-m-d H:i:s', (int) ($round['started_at'] ?? 0));
}

/**
 * Whether a round is a lone retry of the completion an earlier round did
 * not announce to everyone: one language, among those that round was
 * about. Only such a retry leaves out who already holds the notice; any
 * other round is a new completion, which everyone is told of.
 *
 * @param array{languages: array<string, string>, notice_since?: string, notice_languages?: list<string>} $round
 */
function cdcf_translation_round_is_lone_retry(array $round): bool {
    $langs = array_keys($round['languages']);
    return count($langs) === 1
        && (string) ($round['notice_since'] ?? '') !== ''
        && in_array($langs[0], (array) ($round['notice_languages'] ?? []), true);
}

/**
 * Add a queued language to the original's open round (any language not
 * completed), resetting it to queued if it was there; otherwise start a new
 * round with this language alone.
 */
function cdcf_translation_round_join(int $original_id, string $lang): void {
    if ($original_id <= 0 || $lang === '') {
        return;
    }
    cdcf_translation_round_locked($original_id, function () use ($original_id, $lang): void {
        cdcf_translation_round_update($original_id, static function (?array $round) use ($lang): array {
            if ($round === null || cdcf_translation_round_is_finished($round)) {
                $previous = $round;
                $round    = [
                    'id'          => bin2hex(random_bytes(8)),
                    'started_at'  => time(),
                    // The start to the microsecond, as notices are written:
                    // a notice of an earlier round written in the same
                    // second is not this round's.
                    'notice_from' => cdcf_translation_round_now(),
                    'languages'   => [],
                    // What the announced rounds covered, carried from round to
                    // round: a lone retry of one of these languages announces
                    // nothing new. A round that ended without its notice leaves
                    // nothing to repeat.
                    'repeats'     => $round !== null && !empty($round['announced'])
                        ? array_values(array_unique(array_merge(
                            (array) ($round['repeats'] ?? []),
                            array_keys($round['languages'])
                        )))
                        : [],
                ];
                // After a round that ended without its notice stored for
                // everyone: since when a recipient may already hold that
                // notice, and the languages it was about, so that a lone
                // retry of one of them reaches only those who do not. A
                // previous lone retry passes on the boundary it was given.
                if ($previous !== null && empty($previous['announced'])) {
                    if (cdcf_translation_round_is_lone_retry($previous)) {
                        $round['notice_since']     = (string) $previous['notice_since'];
                        $round['notice_languages'] = array_values((array) $previous['notice_languages']);
                    } else {
                        $round['notice_since']     = cdcf_translation_round_notice_from($previous);
                        $round['notice_languages'] = array_keys($previous['languages']);
                    }
                }
            }
            $round['languages'][$lang] = 'queued';
            return $round;
        });
    });
}

/**
 * Record a language's final state in the original's round. True exactly when
 * this call turned every language of the round completed; the round then
 * keeps the time (`finished_at`), and `$settled` is the round as written.
 * Call it holding the round lock when the answer decides a notice.
 */
function cdcf_translation_round_settle(int $original_id, string $lang, string $status, ?array &$settled = null): bool {
    $finished = false;
    $written  = cdcf_translation_round_update(
        $original_id,
        static function (?array $round) use ($lang, $status, &$finished): ?array {
            $finished = false;
            if ($round === null || !array_key_exists($lang, $round['languages'])) {
                return null;
            }
            $was_finished              = cdcf_translation_round_is_finished($round);
            $round['languages'][$lang] = $status;
            if (!$was_finished && cdcf_translation_round_is_finished($round)) {
                $finished             = true;
                $round['finished_at'] = time();
            }
            return $round;
        }
    );
    $settled = $written;
    return $written !== null && $finished;
}

/**
 * Record a language as failed in the original's round. A failure, whether
 * the worker gave up or the queue refused the job, is now the last thing
 * shown about this language, so its next success is news: it no longer
 * counts as announced, even when the failure is of a job from an earlier
 * round. For the same reason, a success notice written before the failure
 * no longer counts as held: a lone retry that then succeeds tells those who
 * had it again, and leaves out only who holds a notice written since.
 * Call it holding the round lock.
 */
function cdcf_translation_round_settle_failed(int $original_id, string $lang): void {
    cdcf_translation_round_update($original_id, static function (?array $round) use ($lang): ?array {
        if ($round === null) {
            return null;
        }
        if ((string) ($round['notice_since'] ?? '') !== '') {
            $round['notice_since'] = cdcf_translation_round_now();
        }
        if (array_key_exists($lang, $round['languages'])) {
            $round['languages'][$lang] = 'failed';
        }
        if (in_array($lang, (array) ($round['repeats'] ?? []), true)) {
            $round['repeats'] = array_values(array_diff((array) $round['repeats'], [$lang]));
        }
        return $round;
    });
}

/**
 * Record that the round `$round_id` has had its success notice; a round
 * started since then is left alone.
 */
function cdcf_translation_round_mark_announced(int $original_id, string $round_id): void {
    cdcf_translation_round_update($original_id, static function (?array $round) use ($round_id): ?array {
        if ($round === null || ($round['id'] ?? '') !== $round_id) {
            return null;
        }
        $round['announced'] = true;
        return $round;
    });
}

/**
 * Who receives a notice of `$kind` about this original. Administrators get
 * every notice; editors the success of articles, events and pages; an
 * article's or event's author both notices about it. Bio owners get none. Each user once.
 *
 * @return list<int>
 */
function cdcf_translation_notice_recipients(int $original_id, string $kind): array {
    $type = (string) get_post_type($original_id);
    $ids  = array_map('intval', (array) get_users(['capability' => 'manage_options', 'fields' => 'ID']));
    if ($kind === 'translation_complete' && in_array($type, [...CDCF_AUTHORED_TYPES, 'page'], true)) {
        $ids = array_merge($ids, array_map('intval', (array) get_users(['capability' => 'edit_others_posts', 'fields' => 'ID'])));
    }
    if (in_array($type, CDCF_AUTHORED_TYPES, true)) {
        $ids[] = (int) get_post_field('post_author', $original_id);
    }
    return array_values(array_unique(array_filter($ids, static fn (int $id): bool => $id > 0)));
}

/**
 * A translation is done when its status is completed, or, made before the
 * status existed (no status, shown as `unknown`), when it is published.
 */
function cdcf_translation_is_done(int $post_id): bool {
    $status = (string) get_post_meta($post_id, CDCF_TRANSLATION_STATUS_META_KEY, true);
    if ($status === '') {
        return get_post_status($post_id) === 'publish';
    }
    return $status === 'completed';
}

/**
 * The languages an item is translated into, when every Polylang language
 * other than the original's has a translation that is done; null while any
 * is missing or not done.
 *
 * @return list<string>|null
 */
function cdcf_translation_item_completed_languages(int $original_id): ?array {
    if (!function_exists('pll_languages_list') || !function_exists('pll_get_post_translations')
        || !function_exists('pll_get_post_language')) {
        return null;
    }
    $own     = (string) pll_get_post_language($original_id, 'slug');
    $group   = (array) pll_get_post_translations($original_id);
    $targets = [];
    foreach ((array) pll_languages_list(['fields' => 'slug']) as $lang) {
        $lang = (string) $lang;
        if ($lang === $own) {
            continue;
        }
        $post_id = (int) ($group[$lang] ?? 0);
        if ($post_id <= 0 || $post_id === $original_id || !cdcf_translation_is_done($post_id)) {
            return null;
        }
        $targets[] = $lang;
    }
    return $targets === [] ? null : $targets;
}

/** The original a translation target was made from, or 0. */
function cdcf_translation_round_original_id(int $target_id): int {
    $original_id = (int) get_post_meta($target_id, '_cdcf_translation_source', true);
    if ($original_id <= 0 && function_exists('pll_get_post') && function_exists('pll_default_language')) {
        $original_id = (int) pll_get_post($target_id, (string) pll_default_language('slug'));
    }
    return $original_id === $target_id ? 0 : max(0, $original_id);
}

/**
 * Write a notice and announce it on the activity channel. With `$held_since`
 * (UTC, `Y-m-d H:i:s.u`), recipients who hold a notice of this kind about the
 * original written since then are left out: a retry after a notice stored for
 * only some of them writes, and pushes, only the missing ones. When who holds
 * it cannot be read, nothing is written.
 *
 * @param array<string, mixed> $data
 * @return bool Whether every recipient's notice was stored; true when there
 *              is no one to tell.
 */
function cdcf_translation_notice(int $original_id, string $kind, array $data, string $held_since = ''): bool {
    $recipients = cdcf_translation_notice_recipients($original_id, $kind);
    if ($recipients !== [] && $held_since !== '') {
        $held = cdcf_notification_holders($recipients, $kind, $original_id, $held_since);
        if ($held === null) {
            // Not stored: the round stays unannounced, for the next retry.
            return false;
        }
        $recipients = array_values(array_diff($recipients, $held));
    }
    if ($recipients === []) {
        return true;
    }
    $post_type = (string) get_post_type($original_id);
    $data      = array_merge([
        'title'     => (string) get_post_field('post_title', $original_id),
        'link'      => (string) get_permalink($original_id),
        'post_type' => $post_type,
    ], $data);
    $stored = cdcf_notify($recipients, $kind, $original_id, $data)
        === count(array_unique(array_filter(array_map('intval', $recipients), static fn (int $id): bool => $id > 0)));
    cdcf_activity_publish([
        'type'          => 'notice',
        'kind'          => $kind,
        'post_id'       => $original_id,
        'post_type'     => $post_type,
        // The language a failure is about, so that the website settles
        // only that one; '' on a success.
        'lang'          => (string) ($data['lang'] ?? ''),
        'recipient_ids' => $recipients,
    ]);
    return $stored;
}

/** Listener for `cdcf_translation_status_changed`: settle completions. */
function cdcf_translation_round_on_status_changed($post_id, $status): void {
    $post_id = (int) $post_id;
    if ($post_id <= 0 || $status !== 'completed') {
        return;
    }
    // Runs inside the translation job, which has already succeeded.
    try {
        $original_id = cdcf_translation_round_original_id($post_id);
        $lang        = function_exists('pll_get_post_language') ? (string) pll_get_post_language($post_id, 'slug') : '';
        if ($original_id <= 0 || $lang === '') {
            return;
        }
        cdcf_translation_round_locked($original_id, function () use ($original_id, $lang): void {
            $round = null;
            if (!cdcf_translation_round_settle($original_id, $lang, 'completed', $round)) {
                return;
            }
            if (array_keys($round['languages'] ?? []) === [$lang]
                && in_array($lang, (array) ($round['repeats'] ?? []), true)) {
                // A lone retry of a language the last round announced: the
                // item was announced already, and stays so for the next retry.
                cdcf_translation_round_mark_announced($original_id, (string) $round['id']);
                return;
            }
            // The notice says the item is translated into every language.
            $languages = cdcf_translation_item_completed_languages($original_id);
            if ($languages === null) {
                return;
            }
            // A notice not stored for everyone is sent again by the next
            // lone retry, which an announced round would keep silent. Only
            // that retry leaves out who holds it already.
            $held_since = cdcf_translation_round_is_lone_retry($round) ? (string) $round['notice_since'] : '';
            if (cdcf_translation_notice($original_id, 'translation_complete', ['languages' => $languages], $held_since)) {
                cdcf_translation_round_mark_announced($original_id, (string) $round['id']);
            }
        });
    } catch (\Throwable $e) {
        error_log('[cdcf-activity] settling a completed translation failed: ' . $e->getMessage());
    }
}

/** Listener for `cdcf_translation_gave_up`: the last attempt has failed. */
function cdcf_translation_round_on_gave_up($post_id, $lang): void {
    $post_id = (int) $post_id;
    $lang    = (string) $lang;
    if ($post_id <= 0) {
        return;
    }
    try {
        $original_id = cdcf_translation_round_original_id($post_id);
        if ($original_id <= 0) {
            return;
        }
        cdcf_translation_round_locked($original_id, function () use ($original_id, $lang): void {
            cdcf_translation_round_settle_failed($original_id, $lang);
            // Only what the bell shows: the worker's diagnostic stays in the
            // post's own status, which the next attempt overwrites.
            cdcf_translation_notice($original_id, 'translation_failed', ['lang' => $lang]);
        });
    } catch (\Throwable $e) {
        error_log('[cdcf-activity] recording a failed translation failed: ' . $e->getMessage());
    }
}
