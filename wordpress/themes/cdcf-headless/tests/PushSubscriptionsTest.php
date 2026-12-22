<?php

declare(strict_types=1);

use Brain\Monkey;
use PHPUnit\Framework\Attributes\PreserveGlobalState;
use PHPUnit\Framework\Attributes\RunInSeparateProcess;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/push/subscriptions.php.
 */
final class PushSubscriptionsTest extends TestCase
{
    private FakeWpdb $wpdb;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->wpdb = new FakeWpdb();
        $GLOBALS['wpdb'] = $this->wpdb;
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    public function test_table_name_uses_the_prefix(): void
    {
        $this->assertSame('wp_cdcf_push_subscriptions', cdcf_push_table());
    }

    public function test_save_upserts_by_hash_and_refreshes_the_row(): void
    {
        $ep = 'https://push.example/abc';
        $this->wpdb->results = [1, '9'];
        $this->assertSame('saved', cdcf_push_save_subscription(9, $ep, 'P', 'A', 'it'));

        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString('INSERT INTO wp_cdcf_push_subscriptions', $sql);
        $this->assertStringContainsString(hash('sha256', $ep), $sql);
        $this->assertStringContainsString('ON DUPLICATE KEY UPDATE', $sql);
        $this->assertStringContainsString('failures = IF(', $sql);
        $this->assertStringContainsString('lang = IF(', $sql);
        $this->assertStringContainsString('last_success_at = IF(', $sql);
    }

    public function test_another_users_row_moves_only_with_the_same_keys(): void
    {
        $this->wpdb->results = [2, '9'];
        cdcf_push_save_subscription(9, 'https://x/y', 'P', 'A', 'en');

        $sql = $this->wpdb->queries[0];
        $may = '(user_id IS NULL OR user_id = VALUES(user_id) OR (p256dh = VALUES(p256dh) AND auth = VALUES(auth)))';
        // Every column changes only when the caller owns the row, or holds
        // the browser subscription itself (its keys); user_id goes last, as
        // MySQL applies the assignments in order.
        $this->assertSame(7, substr_count($sql, "IF($may,"));
        $this->assertMatchesRegularExpression('/user_id = IF\([^\n]*\)\s*$/', trim($sql));
    }

    public function test_a_row_kept_by_its_owner_is_a_conflict(): void
    {
        // The guarded update changed nothing: the row still belongs to 4.
        $this->wpdb->results = [0, '4'];
        $this->assertSame('conflict', cdcf_push_save_subscription(9, 'https://x/y', 'P', 'A', 'en'));
        $this->assertCount(2, $this->wpdb->queries);
        $this->assertStringContainsString('SELECT user_id FROM wp_cdcf_push_subscriptions', $this->wpdb->queries[1]);
    }

    public function test_an_unreadable_owner_is_a_failure(): void
    {
        $this->wpdb->results = [1];
        $this->assertSame('failed', cdcf_push_save_subscription(9, 'https://x/y', 'P', 'A', 'en'));
    }

    public function test_an_eleventh_device_removes_the_oldest_ones(): void
    {
        $this->assertSame(10, CDCF_PUSH_MAX_DEVICES_PER_USER);
        $this->wpdb->results = [1, '9', 1];
        $this->assertSame('saved', cdcf_push_save_subscription(9, 'https://x/eleven', 'P', 'A', 'en'));

        $this->assertCount(3, $this->wpdb->queries);
        $sql = $this->wpdb->queries[2];
        $this->assertStringContainsString('DELETE FROM wp_cdcf_push_subscriptions', $sql);
        $this->assertStringContainsString('user_id = 9', $sql);
        // Keeps the ten most recently refreshed; the oldest go.
        $this->assertStringContainsString('ORDER BY refreshed_at DESC', $sql);
        $this->assertStringContainsString('LIMIT 10', $sql);
        $this->assertStringContainsString('NOT IN', $sql);
    }

    public function test_a_failed_prune_removes_the_new_row_and_fails(): void
    {
        Brain\Monkey\Functions\when('error_log')->justReturn(true);
        $ep = 'https://x/eleven';
        $this->wpdb->insert_id = 42;
        $this->wpdb->results = [1, '9', false];

        $this->assertSame('failed', cdcf_push_save_subscription(9, $ep, 'P', 'A', 'en'));

        $this->assertCount(4, $this->wpdb->queries);
        $rollback = $this->wpdb->queries[3];
        // Only the row this save added, and only while no other save has
        // refreshed it since: a second save of the same device is kept.
        $this->assertMatchesRegularExpression(
            "/^DELETE FROM wp_cdcf_push_subscriptions WHERE id = 42 AND user_id = 9 AND refreshed_at = '\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d'$/",
            $rollback
        );
        $this->assertStringNotContainsString(hash('sha256', $ep), $rollback);
    }

    public function test_a_failed_prune_reads_back_the_new_rows_id_when_the_insert_gave_none(): void
    {
        Brain\Monkey\Functions\when('error_log')->justReturn(true);
        $ep = 'https://x/eleven';
        $this->wpdb->insert_id = 0;
        $this->wpdb->results = [1, '9', false, '42'];

        $this->assertSame('failed', cdcf_push_save_subscription(9, $ep, 'P', 'A', 'en'));

        $this->assertCount(5, $this->wpdb->queries);
        $this->assertStringContainsString('SELECT id FROM wp_cdcf_push_subscriptions', $this->wpdb->queries[3]);
        $this->assertStringContainsString(hash('sha256', $ep), $this->wpdb->queries[3]);
        $this->assertStringStartsWith('DELETE FROM wp_cdcf_push_subscriptions WHERE id = 42 AND user_id = 9', $this->wpdb->queries[4]);
    }

    public function test_a_failed_prune_after_a_refresh_or_handoff_is_logged_and_saved(): void
    {
        $logged = [];
        Brain\Monkey\Functions\when('error_log')->alias(function (string $m) use (&$logged): bool {
            $logged[] = $m;
            return true;
        });
        // A refresh of the caller's row, or a same-key handoff to the caller
        // (owner read back as 9): the upsert is committed, nothing is undone.
        $this->wpdb->results = [2, '9', false];

        $this->assertSame('saved', cdcf_push_save_subscription(9, 'https://x/y', 'P', 'A', 'en'));
        $this->assertCount(3, $this->wpdb->queries);
        $this->assertSame(['[cdcf-push] removing the oldest devices failed'], $logged);
    }

    public function test_a_failed_prune_after_an_unchanged_row_is_saved(): void
    {
        Brain\Monkey\Functions\when('error_log')->justReturn(true);
        $this->wpdb->results = [0, '9', false];

        $this->assertSame('saved', cdcf_push_save_subscription(9, 'https://x/y', 'P', 'A', 'en'));
        $this->assertCount(3, $this->wpdb->queries);
    }

    public function test_a_failed_save_prunes_nothing(): void
    {
        $this->wpdb->results[] = false;
        $this->assertSame('failed', cdcf_push_save_subscription(9, 'https://x/y', 'P', 'A', 'en'));
        $this->assertCount(1, $this->wpdb->queries);
    }

    /** @return WP_REST_Response|WP_Error */
    private function subscribe(string $outcome)
    {
        Brain\Monkey\Functions\when('cdcf_push_enabled')->justReturn(true);
        Brain\Monkey\Functions\when('get_current_user_id')->justReturn(9);
        Brain\Monkey\Functions\when('cdcf_push_save_subscription')->justReturn($outcome);
        $request = new WP_REST_Request();
        foreach (['endpoint' => 'https://fcm.googleapis.com/fcm/send/x', 'p256dh' => 'P', 'auth' => 'A', 'lang' => 'it'] as $k => $v) {
            $request->set_param($k, $v);
        }
        return cdcf_rest_push_subscribe($request);
    }

    public function test_the_route_answers_201_when_saved(): void
    {
        $this->assertSame(201, $this->subscribe('saved')->status);
    }

    public function test_the_route_answers_409_for_another_accounts_device(): void
    {
        $out = $this->subscribe('conflict');
        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame('push_endpoint_taken', $out->get_error_code());
        $this->assertSame(409, $out->get_error_data()['status']);
    }

    public function test_the_route_answers_500_when_the_save_failed(): void
    {
        $out = $this->subscribe('failed');
        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame(500, $out->get_error_data()['status']);
    }

    public function test_list_returns_typed_rows(): void
    {
        $this->wpdb->results[] = [[
            'id' => '4', 'endpoint' => 'https://x/y', 'p256dh' => 'P', 'auth' => 'A',
            'refreshed_at' => '2026-12-01 00:00:00', 'failures' => '2',
        ]];
        $rows = cdcf_push_user_subscriptions(9);
        $this->assertSame(4, $rows[0]['id']);
        $this->assertSame(2, $rows[0]['failures']);
        $this->assertSame('https://x/y', $rows[0]['endpoint']);
        $this->assertStringContainsString('user_id = 9', $this->wpdb->queries[0]);
    }

    public function test_delete_only_touches_the_callers_row(): void
    {
        $ep = 'https://x/y';
        $this->assertTrue(cdcf_push_delete_subscription(9, $ep));
        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString('user_id = 9', $sql);
        $this->assertStringContainsString(hash('sha256', $ep), $sql);
    }

    public function test_delete_by_another_user_matches_nothing(): void
    {
        $this->wpdb->results[] = 0; // no row matched user + hash
        $this->assertFalse(cdcf_push_delete_subscription(10, 'https://x/y'));
    }

    private function sent(): array
    {
        return ['id' => 4, 'endpoint' => 'https://x/y', 'p256dh' => 'P1', 'auth' => 'A', 'refreshed_at' => 'x', 'failures' => 0];
    }

    public function test_delete_by_id_matches_the_registration_that_was_sent(): void
    {
        cdcf_push_delete_by_id($this->sent());
        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString('DELETE FROM wp_cdcf_push_subscriptions WHERE id = 4', $sql);
        // A registration that replaced it since keeps the id but not these.
        $this->assertStringContainsString("endpoint_hash = '" . hash('sha256', 'https://x/y') . "'", $sql);
        $this->assertStringContainsString("p256dh = 'P1'", $sql);
    }

    public function test_delete_if_stale_carries_the_cutoff_in_the_same_statement(): void
    {
        cdcf_push_delete_if_stale(4, '2026-10-01 00:00:00');
        $this->assertStringContainsString(
            "DELETE FROM wp_cdcf_push_subscriptions WHERE id = 4 AND refreshed_at < '2026-10-01 00:00:00'",
            $this->wpdb->queries[0]
        );
    }

    public function test_success_resets_failures(): void
    {
        cdcf_push_record_result($this->sent(), true);
        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString('failures = 0', $sql);
        $this->assertStringContainsString("p256dh = 'P1'", $sql);
        $this->assertStringContainsString(hash('sha256', 'https://x/y'), $sql);
        $this->assertStringContainsString('last_success_at', $sql);
        $this->assertCount(1, $this->wpdb->queries);
    }

    public function test_failure_increments_then_deletes_at_the_limit(): void
    {
        $this->assertSame(5, CDCF_PUSH_MAX_FAILURES);
        cdcf_push_record_result($this->sent(), false);
        $this->assertStringContainsString('failures = failures + 1', $this->wpdb->queries[0]);
        $this->assertStringContainsString("p256dh = 'P1'", $this->wpdb->queries[0]);
        $this->assertStringContainsString('DELETE FROM wp_cdcf_push_subscriptions', $this->wpdb->queries[1]);
        $this->assertStringContainsString('failures >= 5', $this->wpdb->queries[1]);
        $this->assertStringContainsString("p256dh = 'P1'", $this->wpdb->queries[1]);
    }

    public function test_enabled_is_false_when_constants_are_missing(): void
    {
        // The test process never defines the keys (see the handler
        // test, which defines them in a separate process).
        $this->assertFalse(defined('CDCF_PUSH_VAPID_PUBLIC_KEY'));
        $this->assertFalse(cdcf_push_enabled());
        $this->assertSame('', cdcf_push_public_key());
    }

    public function test_schema_has_unique_endpoint_hash(): void
    {
        $this->assertStringContainsString(
            'UNIQUE KEY endpoint_hash (endpoint_hash)',
            cdcf_push_schema_sql('DEFAULT CHARACTER SET utf8mb4')
        );
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_enabled_is_false_with_only_the_public_key(): void
    {
        define('CDCF_PUSH_VAPID_PUBLIC_KEY', 'PUB');
        $this->assertFalse(cdcf_push_enabled());
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_enabled_is_false_with_only_the_private_key(): void
    {
        define('CDCF_PUSH_VAPID_PRIVATE_KEY', 'PRIV');
        $this->assertFalse(cdcf_push_enabled());
    }
}
