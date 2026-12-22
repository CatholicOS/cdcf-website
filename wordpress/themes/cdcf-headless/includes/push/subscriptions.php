<?php
/**
 * Web Push — device subscription storage.
 *
 * One row per browser endpoint. Endpoints and keys are credentials for
 * sending to a device: never log them. Design:
 * docs/superpowers/specs/2026-12-03-push-notifications-design.md.
 *
 * Keys live in wp-config.php: CDCF_PUSH_VAPID_PUBLIC_KEY,
 * CDCF_PUSH_VAPID_PRIVATE_KEY and optionally CDCF_PUSH_VAPID_SUBJECT
 * (default mailto:info@catholicdigitalcommons.org). Either key unset
 * switches the feature off.
 */

defined('ABSPATH') || exit;

const CDCF_PUSH_DB_VERSION  = '1';
const CDCF_PUSH_STALE_DAYS  = 60;
const CDCF_PUSH_MAX_FAILURES = 5;
/** Devices kept per user; saving one more removes the oldest by refresh time. */
const CDCF_PUSH_MAX_DEVICES_PER_USER = 10;

/**
 * Hosts of the browsers' push services: exact names, or (with a leading
 * dot) any subdomain of that name.
 */
const CDCF_PUSH_SERVICE_HOSTS = [
    'fcm.googleapis.com',               // Chrome, Android, Samsung, Opera
    'updates.push.services.mozilla.com', // Firefox
    'web.push.apple.com',               // Safari, iPhone Home Screen apps
    '.push.apple.com',
    '.notify.windows.com',              // Edge
];

/**
 * Whether WordPress may send to this endpoint: an https URL on a push
 * service, with no port or credentials. Anything else would let a member
 * make the server send requests to a host of their choosing.
 */
function cdcf_push_endpoint_allowed(string $endpoint): bool {
    $parts = parse_url($endpoint);
    if (!is_array($parts) || strtolower($parts['scheme'] ?? '') !== 'https') {
        return false;
    }
    if (isset($parts['port']) || isset($parts['user']) || isset($parts['pass'])) {
        return false;
    }
    $host = strtolower($parts['host'] ?? '');
    if ($host === '') {
        return false;
    }
    foreach (CDCF_PUSH_SERVICE_HOSTS as $allowed) {
        if ($allowed[0] === '.'
            ? str_ends_with($host, $allowed) && strlen($host) > strlen($allowed)
            : $host === $allowed) {
            return true;
        }
    }
    return false;
}

function cdcf_push_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'cdcf_push_subscriptions';
}

function cdcf_push_public_key(): string {
    return defined('CDCF_PUSH_VAPID_PUBLIC_KEY') ? (string) CDCF_PUSH_VAPID_PUBLIC_KEY : '';
}

function cdcf_push_enabled(): bool {
    return cdcf_push_public_key() !== ''
        && defined('CDCF_PUSH_VAPID_PRIVATE_KEY')
        && (string) CDCF_PUSH_VAPID_PRIVATE_KEY !== '';
}

/**
 * dbDelta-compatible CREATE TABLE statement.
 */
function cdcf_push_schema_sql(string $charset_collate): string {
    $table = cdcf_push_table();
    return "CREATE TABLE {$table} (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  user_id bigint(20) unsigned DEFAULT NULL,
  endpoint text NOT NULL,
  endpoint_hash char(64) NOT NULL,
  p256dh varchar(255) NOT NULL,
  auth varchar(255) NOT NULL,
  lang varchar(5) NOT NULL DEFAULT 'en',
  created_at datetime NOT NULL,
  refreshed_at datetime NOT NULL,
  last_success_at datetime DEFAULT NULL,
  failures int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY  (id),
  UNIQUE KEY endpoint_hash (endpoint_hash),
  KEY user_id (user_id)
) {$charset_collate};";
}

/**
 * Create the table when the stored schema version differs. Hooked on
 * admin_init and rest_api_init; the version option is autoloaded, so the
 * common path costs no query.
 */
function cdcf_push_maybe_upgrade(): void {
    if (get_option('cdcf_push_db_version') === CDCF_PUSH_DB_VERSION) {
        return;
    }
    global $wpdb;
    if (!function_exists('dbDelta')) {
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    }
    dbDelta(cdcf_push_schema_sql($wpdb->get_charset_collate()));
    // dbDelta reports no failure; leave the version unset so the next
    // request retries.
    $table = cdcf_push_table();
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
        return;
    }
    update_option('cdcf_push_db_version', CDCF_PUSH_DB_VERSION);
}

function cdcf_push_now(): string {
    return gmdate('Y-m-d H:i:s');
}

/**
 * Insert a subscription, or refresh the existing row for the same endpoint:
 * keys and language are replaced, the refresh time is bumped and the
 * failure count reset.
 *
 * A row of another user is taken over (a shared browser changing hands)
 * only when the submitted keys equal the stored ones, which only the
 * browser holding that subscription has; otherwise nothing changes and the
 * answer is 'conflict'. An ownerless row may be taken.
 *
 * Saving an eleventh device removes the oldest. When that fails the answer
 * is 'failed', and a row this save added is removed again, by its id and
 * only while its refresh time is still this save's, so that success is never
 * reported while the user is over the limit and a second save of the same
 * device, already reported as saved, is kept. The refresh time is to the
 * second: a second save within the same second is not told apart.
 *
 * @return 'saved'|'conflict'|'failed'
 */
function cdcf_push_save_subscription(int $user_id, string $endpoint, string $p256dh, string $auth, string $lang): string {
    global $wpdb;
    $table = cdcf_push_table();
    $now   = cdcf_push_now();
    $hash  = hash('sha256', $endpoint);
    // MySQL applies the assignments left to right, each seeing the ones
    // before it: user_id goes last, so the condition holds for every column
    // or for none.
    $may    = '(user_id IS NULL OR user_id = VALUES(user_id) OR (p256dh = VALUES(p256dh) AND auth = VALUES(auth)))';
    $update = [];
    foreach ([
        'lang'            => 'VALUES(lang)',
        'refreshed_at'    => 'VALUES(refreshed_at)',
        'failures'        => '0',
        'last_success_at' => 'NULL',
        'p256dh'          => 'VALUES(p256dh)',
        'auth'            => 'VALUES(auth)',
        'user_id'         => 'VALUES(user_id)',
    ] as $column => $value) {
        $update[] = "{$column} = IF({$may}, {$value}, {$column})";
    }
    $sql = $wpdb->prepare(
        "INSERT INTO {$table} (user_id, endpoint, endpoint_hash, p256dh, auth, lang, created_at, refreshed_at, failures)
         VALUES (%d, %s, %s, %s, %s, %s, %s, %s, 0)
         ON DUPLICATE KEY UPDATE ",
        $user_id,
        $endpoint,
        $hash,
        $p256dh,
        $auth,
        $lang,
        $now,
        $now
    ) . implode(",\n           ", $update);
    // 1 when a row was added, 2 when one was changed, 0 when none was.
    $affected = $wpdb->query($sql);
    if ($affected === false) {
        return 'failed';
    }
    $owner = $wpdb->get_var($wpdb->prepare("SELECT user_id FROM {$table} WHERE endpoint_hash = %s", $hash));
    if ($owner === null || $owner === false) {
        // Residual: the upsert may already have committed (a refresh, or a
        // same-key handoff to the caller) when only this read fails. The
        // browser then hears of a failure for a row that may be the
        // caller's; its next save, or daily refresh, settles it.
        return 'failed';
    }
    if ((int) $owner !== $user_id) {
        return 'conflict';
    }
    // An existing endpoint was only refreshed, so it never adds a device.
    // The derived table is needed: MariaDB has no LIMIT inside IN (...).
    $pruned = $wpdb->query($wpdb->prepare(
        "DELETE FROM {$table} WHERE user_id = %d AND id NOT IN (
           SELECT id FROM (SELECT id FROM {$table} WHERE user_id = %d ORDER BY refreshed_at DESC, id DESC LIMIT %d) keep
         )",
        $user_id,
        $user_id,
        CDCF_PUSH_MAX_DEVICES_PER_USER
    ));
    if ($pruned === false) {
        error_log('[cdcf-push] removing the oldest devices failed');
        if ((int) $affected !== 1) {
            // An existing endpoint, refreshed or handed to the caller with
            // its own keys: the change is committed and stays, so the save
            // reports it. The count did not grow, or the device legitimately
            // moved; the next save that succeeds prunes.
            return 'saved';
        }
        // This save added a device: take it back, so the limit holds.
        // Only that row, and only while no other save has refreshed it
        // since, which that save has already reported as saved.
        $row_id = (int) $wpdb->insert_id;
        if ($row_id <= 0) {
            $row_id = (int) $wpdb->get_var($wpdb->prepare(
                "SELECT id FROM {$table} WHERE endpoint_hash = %s AND user_id = %d",
                $hash,
                $user_id
            ));
        }
        if ($row_id > 0) {
            $wpdb->query($wpdb->prepare(
                "DELETE FROM {$table} WHERE id = %d AND user_id = %d AND refreshed_at = %s",
                $row_id,
                $user_id,
                $now
            ));
        }
        return 'failed';
    }
    return 'saved';
}

/**
 * Delete the caller's own row for this endpoint. False when no such row
 * belongs to that user.
 */
function cdcf_push_delete_subscription(int $user_id, string $endpoint): bool {
    global $wpdb;
    $table = cdcf_push_table();
    $res   = $wpdb->query($wpdb->prepare(
        "DELETE FROM {$table} WHERE user_id = %d AND endpoint_hash = %s",
        $user_id,
        hash('sha256', $endpoint)
    ));
    return is_int($res) ? $res > 0 : (bool) $res;
}

/**
 * @return list<array{id:int, endpoint:string, p256dh:string, auth:string, refreshed_at:string, failures:int}>
 */
function cdcf_push_user_subscriptions(int $user_id): array {
    global $wpdb;
    $table = cdcf_push_table();
    $rows  = $wpdb->get_results($wpdb->prepare(
        "SELECT id, endpoint, p256dh, auth, refreshed_at, failures FROM {$table} WHERE user_id = %d ORDER BY id",
        $user_id
    ), ARRAY_A);
    $out = [];
    foreach ((array) $rows as $row) {
        $out[] = [
            'id'           => (int) $row['id'],
            'endpoint'     => (string) $row['endpoint'],
            'p256dh'       => (string) $row['p256dh'],
            'auth'         => (string) $row['auth'],
            'refreshed_at' => (string) $row['refreshed_at'],
            'failures'     => (int) $row['failures'],
        ];
    }
    return $out;
}

/**
 * The SQL that matches a row only while it is still the registration that
 * was read and sent to: a re-registration since keeps the id but replaces
 * the endpoint or keys, and must not be removed or charged for this send.
 *
 * @param array{id:int, endpoint:string, p256dh:string} $sub
 */
function cdcf_push_sent_row_sql(array $sub): string {
    global $wpdb;
    return $wpdb->prepare(
        'id = %d AND endpoint_hash = %s AND p256dh = %s',
        (int) $sub['id'],
        hash('sha256', (string) $sub['endpoint']),
        (string) $sub['p256dh']
    );
}

/**
 * Delete a device the push service reported gone (404/410).
 *
 * @param array{id:int, endpoint:string, p256dh:string} $sub The row as sent.
 */
function cdcf_push_delete_by_id(array $sub): void {
    global $wpdb;
    $table = cdcf_push_table();
    $wpdb->query("DELETE FROM {$table} WHERE " . cdcf_push_sent_row_sql($sub));
}

/**
 * Delete a row only while it is still stale, in one statement, so a device
 * that re-registered after the caller read it is not removed.
 *
 * @param string $cutoff UTC 'Y-m-d H:i:s'; rows refreshed before it are stale.
 */
function cdcf_push_delete_if_stale(int $id, string $cutoff): void {
    global $wpdb;
    $table = cdcf_push_table();
    $wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE id = %d AND refreshed_at < %s", $id, $cutoff));
}

/**
 * Record a send outcome: success clears the failure count; a failure
 * counts, and CDCF_PUSH_MAX_FAILURES consecutive ones delete the row.
 *
 * @param array{id:int, endpoint:string, p256dh:string} $sub The row as sent.
 */
function cdcf_push_record_result(array $sub, bool $ok): void {
    global $wpdb;
    $table = cdcf_push_table();
    $where = cdcf_push_sent_row_sql($sub);
    if ($ok) {
        $wpdb->query(
            $wpdb->prepare("UPDATE {$table} SET last_success_at = %s, failures = 0 WHERE ", cdcf_push_now()) . $where
        );
        return;
    }
    $wpdb->query("UPDATE {$table} SET failures = failures + 1 WHERE " . $where);
    $wpdb->query(
        $wpdb->prepare("DELETE FROM {$table} WHERE failures >= %d AND ", CDCF_PUSH_MAX_FAILURES) . $where
    );
}
