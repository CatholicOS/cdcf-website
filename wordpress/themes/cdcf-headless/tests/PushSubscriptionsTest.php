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

    public function test_save_upserts_by_hash_and_moves_the_row_to_the_new_user(): void
    {
        $ep = 'https://push.example/abc';
        $this->assertTrue(cdcf_push_save_subscription(9, $ep, 'P', 'A', 'it'));

        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString('INSERT INTO wp_cdcf_push_subscriptions', $sql);
        $this->assertStringContainsString(hash('sha256', $ep), $sql);
        $this->assertStringContainsString('ON DUPLICATE KEY UPDATE', $sql);
        // Same endpoint saved by another user: user_id, keys, lang
        // replaced and the failure count reset.
        $this->assertStringContainsString('user_id = VALUES(user_id)', $sql);
        $this->assertStringContainsString('failures = 0', $sql);
        $this->assertStringContainsString('lang = VALUES(lang)', $sql);
        $this->assertStringContainsString('last_success_at = NULL', $sql);
    }

    public function test_an_eleventh_device_removes_the_oldest_ones(): void
    {
        $this->assertSame(10, CDCF_PUSH_MAX_DEVICES_PER_USER);
        $this->assertTrue(cdcf_push_save_subscription(9, 'https://x/eleven', 'P', 'A', 'en'));

        $this->assertCount(2, $this->wpdb->queries);
        $sql = $this->wpdb->queries[1];
        $this->assertStringContainsString('DELETE FROM wp_cdcf_push_subscriptions', $sql);
        $this->assertStringContainsString('user_id = 9', $sql);
        // Keeps the ten most recently refreshed; the oldest go.
        $this->assertStringContainsString('ORDER BY refreshed_at DESC', $sql);
        $this->assertStringContainsString('LIMIT 10', $sql);
        $this->assertStringContainsString('NOT IN', $sql);
    }

    public function test_a_failed_save_prunes_nothing(): void
    {
        $this->wpdb->results[] = false;
        cdcf_push_save_subscription(9, 'https://x/y', 'P', 'A', 'en');
        $this->assertCount(1, $this->wpdb->queries);
    }

    public function test_save_reports_a_failed_query(): void
    {
        $this->wpdb->results[] = false;
        $this->assertFalse(cdcf_push_save_subscription(9, 'https://x/y', 'P', 'A', 'en'));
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

    public function test_delete_by_id(): void
    {
        cdcf_push_delete_by_id(4);
        $this->assertStringContainsString('DELETE FROM wp_cdcf_push_subscriptions WHERE id = 4', $this->wpdb->queries[0]);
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
        cdcf_push_record_result(4, true);
        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString('failures = 0', $sql);
        $this->assertStringContainsString('last_success_at', $sql);
        $this->assertCount(1, $this->wpdb->queries);
    }

    public function test_failure_increments_then_deletes_at_the_limit(): void
    {
        $this->assertSame(5, CDCF_PUSH_MAX_FAILURES);
        cdcf_push_record_result(4, false);
        $this->assertStringContainsString('failures = failures + 1', $this->wpdb->queries[0]);
        $this->assertStringContainsString('DELETE FROM wp_cdcf_push_subscriptions', $this->wpdb->queries[1]);
        $this->assertStringContainsString('failures >= 5', $this->wpdb->queries[1]);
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
