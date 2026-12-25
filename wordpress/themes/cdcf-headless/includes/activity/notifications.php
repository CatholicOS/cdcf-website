<?php
/**
 * General notifications for signed-in users (the header bell's notices
 * about translations and other activity). Council review keeps its own
 * tables; this store is for everything else, one row per recipient.
 * Design: docs/superpowers/specs/2026-12-18-translation-activity-design.md.
 */

defined('ABSPATH') || exit;

const CDCF_NOTIFICATIONS_DB_VERSION = '2';
const CDCF_NOTIFICATIONS_PAGE_SIZE  = 20;

function cdcf_notifications_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'cdcf_notifications';
}

/** dbDelta-compatible CREATE TABLE statement. */
function cdcf_notifications_schema_sql(string $charset_collate): string {
    $table = cdcf_notifications_table();
    return "CREATE TABLE {$table} (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  user_id bigint(20) unsigned NOT NULL,
  kind varchar(30) NOT NULL,
  post_id bigint(20) unsigned NOT NULL,
  data text,
  created_at datetime(6) NOT NULL,
  read_at datetime(6) DEFAULT NULL,
  hidden_at datetime(6) DEFAULT NULL,
  PRIMARY KEY  (id),
  KEY user_unread (user_id,read_at)
) {$charset_collate};";
}

/** Whether a table has a column; dbDelta does not report a failed ALTER. */
function cdcf_table_has_column(string $table, string $column): bool {
    global $wpdb;
    return $wpdb->get_var($wpdb->prepare("SHOW COLUMNS FROM {$table} LIKE %s", $wpdb->esc_like($column))) === $column;
}

/** Create the table when the stored schema version differs. */
function cdcf_notifications_maybe_upgrade(): void {
    if (get_option('cdcf_notifications_db_version') === CDCF_NOTIFICATIONS_DB_VERSION) {
        return;
    }
    global $wpdb;
    if (!function_exists('dbDelta')) {
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    }
    dbDelta(cdcf_notifications_schema_sql($wpdb->get_charset_collate()));
    // dbDelta reports no failure; leave the version unset so the next request retries.
    $table = cdcf_notifications_table();
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table
        || !cdcf_table_has_column($table, 'hidden_at')) {
        return;
    }
    update_option('cdcf_notifications_db_version', CDCF_NOTIFICATIONS_DB_VERSION);
}

/**
 * Write one notification per distinct user, then announce it. Rows go in
 * batches of 500, and their ids are read back after each batch (never
 * derived from insert_id) so listeners can act on each notice. A short
 * readback is read once more; ids still missing are logged by count, and
 * those notices stay in the bell without a push.
 *
 * @param list<int>            $user_ids
 * @param array<string, mixed> $data     Small, display-ready details (JSON).
 * @return int Rows written.
 */
function cdcf_notify(array $user_ids, string $kind, int $post_id, array $data): int {
    global $wpdb;
    $table   = cdcf_notifications_table();
    $now     = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
    $json    = (string) wp_json_encode($data);
    $written = 0;
    $ids     = [];
    $users   = array_values(array_filter(
        array_unique(array_map('intval', $user_ids)),
        static fn(int $id): bool => $id > 0
    ));
    foreach (array_chunk($users, 500) as $batch) {
        $values = [];
        foreach ($batch as $user_id) {
            $values[] = $wpdb->prepare('(%d,%s,%d,%s,%s)', $user_id, $kind, $post_id, $json, $now);
        }
        $ok = $wpdb->query(
            "INSERT INTO {$table} (user_id, kind, post_id, data, created_at) VALUES " . implode(',', $values)
        );
        if ($ok === false) {
            continue;
        }
        $written += count($batch);
        $found = cdcf_notify_read_ids($kind, $post_id, $now, $batch);
        if (count($found) < count($batch)) {
            // Read once more: a push is owed to each of these readers.
            $found += cdcf_notify_read_ids($kind, $post_id, $now, $batch);
        }
        if (count($found) < count($batch)) {
            // Counts only: never ids or addresses.
            error_log(sprintf(
                '[cdcf-notice] read back %d of %d notice ids; their pushes are skipped',
                count($found),
                count($batch)
            ));
        }
        $ids += $found;
    }
    do_action('cdcf_notification_written', $kind, $post_id, $user_ids, $ids);
    return $written;
}

/**
 * Which of these users hold a notice of `$kind` about `$post_id` written at
 * or after `$since` (UTC, `Y-m-d H:i:s.u`). Null when the database cannot
 * answer, which is not the same as no one.
 *
 * @param list<int> $user_ids
 * @return list<int>|null
 */
function cdcf_notification_holders(array $user_ids, string $kind, int $post_id, string $since): ?array {
    global $wpdb;
    $users = array_values(array_filter(
        array_unique(array_map('intval', $user_ids)),
        static fn(int $id): bool => $id > 0
    ));
    if ($users === []) {
        return [];
    }
    $table = cdcf_notifications_table();
    $rows  = $wpdb->get_col(
        $wpdb->prepare(
            "SELECT DISTINCT user_id FROM {$table} WHERE kind = %s AND post_id = %d AND created_at >= %s AND user_id IN ("
            . implode(',', $users) . ')',
            $kind,
            $post_id,
            $since
        )
    );
    if (!is_array($rows) || $wpdb->last_error !== '') {
        return null;
    }
    return array_map('intval', $rows);
}

/**
 * The ids of the notices just written to these users, by user.
 *
 * @param list<int> $users
 * @return array<int, int>
 */
function cdcf_notify_read_ids(string $kind, int $post_id, string $created_at, array $users): array {
    global $wpdb;
    $table = cdcf_notifications_table();
    $rows  = $wpdb->get_results(
        $wpdb->prepare(
            "SELECT id, user_id FROM {$table} WHERE kind = %s AND post_id = %d AND created_at = %s AND user_id IN ("
            . implode(',', array_map('intval', $users)) . ')',
            $kind,
            $post_id,
            $created_at
        ),
        ARRAY_A
    );
    $ids = [];
    foreach (is_array($rows) ? $rows : [] as $row) {
        $ids[(int) $row['user_id']] = (int) $row['id'];
    }
    return $ids;
}

/**
 * One notice of this user's; null when it is gone or someone else's.
 *
 * @throws \RuntimeException when the database cannot answer, so that a queued
 *   email is retried instead of taken for one whose notice is gone.
 */
function cdcf_notification_get(int $user_id, int $notice_id): ?array {
    global $wpdb;
    $table = cdcf_notifications_table();
    $row   = $wpdb->get_row(
        $wpdb->prepare("SELECT id, user_id, kind, post_id, data FROM {$table} WHERE id = %d", $notice_id),
        ARRAY_A
    );
    if (!is_array($row) && $wpdb->last_error !== '') {
        // A fixed message: the error can carry the query.
        throw new \RuntimeException('a notification could not be read');
    }
    if (!is_array($row) || (int) $row['user_id'] !== $user_id) {
        return null;
    }
    $data = json_decode((string) $row['data'], true);
    return ['kind' => (string) $row['kind'], 'post_id' => (int) $row['post_id'], 'data' => is_array($data) ? $data : []];
}

/**
 * @return array{items: list<array{id:int,kind:string,post_id:int,data:array,created_at:string,read:bool}>, unread:int, has_more:bool}|null
 *   Null when the database cannot answer.
 */
function cdcf_notifications_list(int $user_id, int $page, bool $unread_only): ?array {
    global $wpdb;
    $table = cdcf_notifications_table();
    $limit = CDCF_NOTIFICATIONS_PAGE_SIZE;
    $rows  = $wpdb->get_results(
        $wpdb->prepare(
            "SELECT id, kind, post_id, data, created_at, read_at FROM {$table} WHERE user_id = %d AND hidden_at IS NULL"
            . ($unread_only ? ' AND read_at IS NULL' : '')
            // By time, the order the bell merges review notices in; rows
            // written together share it, and the id keeps them stable.
            . ' ORDER BY created_at DESC, id DESC LIMIT %d OFFSET %d',
            $user_id,
            $limit + 1,
            (max(1, $page) - 1) * $limit
        ),
        ARRAY_A
    );
    // Never an empty list instead: it would pass for one with nothing in it.
    if (!is_array($rows) || $wpdb->last_error !== '') {
        return null;
    }
    $items = [];
    foreach (array_slice($rows, 0, $limit) as $row) {
        $data    = json_decode((string) ($row['data'] ?? ''), true);
        $items[] = [
            'id'         => (int) $row['id'],
            'kind'       => (string) $row['kind'],
            'post_id'    => (int) $row['post_id'],
            'data'       => is_array($data) ? $data : [],
            'created_at' => (string) $row['created_at'],
            'read'       => ($row['read_at'] ?? null) !== null,
        ];
    }
    return [
        'items'    => $items,
        'unread'   => cdcf_notifications_unread($user_id),
        'has_more' => count($rows) > $limit,
    ];
}

function cdcf_notifications_unread(int $user_id): int {
    global $wpdb;
    $table = cdcf_notifications_table();
    return (int) $wpdb->get_var(
        $wpdb->prepare("SELECT COUNT(*) FROM {$table} WHERE user_id = %d AND read_at IS NULL", $user_id)
    );
}

/**
 * Mark the user's unread notifications read: all, or the given ids. Never
 * touches another user's rows.
 *
 * @param list<int> $ids
 * @return int|false Rows changed (0 when none was unread), false when the
 *                   update failed.
 */
function cdcf_notifications_mark_read(int $user_id, array $ids, bool $all) {
    global $wpdb;
    $table = cdcf_notifications_table();
    $sql   = $wpdb->prepare(
        "UPDATE {$table} SET read_at = %s WHERE user_id = %d AND read_at IS NULL",
        (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u'),
        $user_id
    );
    if (!$all) {
        $ids = array_values(array_filter(array_map('absint', $ids)));
        if (!$ids) {
            return 0;
        }
        $sql .= ' AND id IN (' . implode(',', $ids) . ')';
    }
    $changed = $wpdb->query($sql);
    return $changed === false ? false : (int) $changed;
}

/**
 * Remove notifications from the user's own list. The rows stay, hidden and
 * read: they still tell cdcf_notification_holders() who has been told. Never
 * touches another user's rows.
 *
 * @param list<int> $ids
 * @return int|false Rows changed, false when the update failed.
 */
function cdcf_notifications_hide(int $user_id, array $ids) {
    global $wpdb;
    $ids = array_values(array_filter(array_map('absint', $ids)));
    if (!$ids) {
        return 0;
    }
    $table   = cdcf_notifications_table();
    $now     = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
    $changed = $wpdb->query($wpdb->prepare(
        "UPDATE {$table} SET hidden_at = %s, read_at = COALESCE(read_at, %s) WHERE user_id = %d AND hidden_at IS NULL",
        $now,
        $now,
        $user_id
    ) . ' AND id IN (' . implode(',', $ids) . ')');
    return $changed === false ? false : (int) $changed;
}
