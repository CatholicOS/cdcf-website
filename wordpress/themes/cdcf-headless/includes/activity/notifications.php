<?php
/**
 * General notifications for signed-in users (the header bell's notices
 * about translations and other activity). Council review keeps its own
 * tables; this store is for everything else, one row per recipient.
 * Design: docs/superpowers/specs/2026-12-18-translation-activity-design.md.
 */

defined('ABSPATH') || exit;

const CDCF_NOTIFICATIONS_DB_VERSION = '1';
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
  PRIMARY KEY  (id),
  KEY user_unread (user_id,read_at)
) {$charset_collate};";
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
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
        return;
    }
    update_option('cdcf_notifications_db_version', CDCF_NOTIFICATIONS_DB_VERSION);
}

/**
 * Write one notification per distinct user, then announce it.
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
    foreach (array_values(array_unique(array_map('intval', $user_ids))) as $user_id) {
        if ($user_id <= 0) {
            continue;
        }
        $ok = $wpdb->insert($table, [
            'user_id'    => $user_id,
            'kind'       => $kind,
            'post_id'    => $post_id,
            'data'       => $json,
            'created_at' => $now,
        ]);
        if ($ok) {
            $written++;
        }
    }
    do_action('cdcf_notification_written', $kind, $post_id, $user_ids);
    return $written;
}

/**
 * @return array{items: list<array{id:int,kind:string,post_id:int,data:array,created_at:string,read:bool}>, unread:int, has_more:bool}
 */
function cdcf_notifications_list(int $user_id, int $page, bool $unread_only): array {
    global $wpdb;
    $table = cdcf_notifications_table();
    $limit = CDCF_NOTIFICATIONS_PAGE_SIZE;
    $rows  = $wpdb->get_results(
        $wpdb->prepare(
            "SELECT id, kind, post_id, data, created_at, read_at FROM {$table} WHERE user_id = %d"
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
    $rows = is_array($rows) ? $rows : [];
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
