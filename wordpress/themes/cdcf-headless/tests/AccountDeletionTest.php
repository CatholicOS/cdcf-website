<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/** Tests for includes/account-deletion.php. */
final class AccountDeletionTest extends TestCase
{
    private const TABLES = ['wp_cdcf_push_subscriptions', 'wp_cdcf_notifications', 'wp_cdcf_review_notifications'];
    private FakeWpdb $wpdb;
    /** @var array<string, mixed> */
    private array $options = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $GLOBALS['wpdb'] = $this->wpdb = new FakeWpdb();
        $this->options = [];
        Functions\when('get_option')->alias(fn(string $key) => $this->options[$key] ?? false);
        Functions\when('update_option')->alias(function (string $key, $value): bool {
            $this->options[$key] = $value;
            return true;
        });
        Functions\when('delete_option')->alias(function (string $key): bool {
            unset($this->options[$key]);
            return true;
        });
        Functions\when('error_log')->justReturn(true);
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    public function test_a_deleted_account_takes_its_devices_and_notices_along(): void
    {
        $this->options[CDCF_ORPHANS_REMOVED_OPTION] = '1';
        $this->wpdb->results = [1, 1, 1];
        cdcf_delete_account_data(7);
        $this->assertSame(
            array_map(static fn(string $table): string => "DELETE FROM {$table} WHERE user_id = 7", self::TABLES),
            $this->wpdb->queries
        );
        $this->assertArrayHasKey(CDCF_ORPHANS_REMOVED_OPTION, $this->options);

        $this->wpdb->results = [1, false, 1];
        cdcf_delete_account_data(8);
        $this->assertCount(6, $this->wpdb->queries, 'one failure does not stop the others');
        $this->assertArrayNotHasKey(CDCF_ORPHANS_REMOVED_OPTION, $this->options, 'left for the next clean-up');
    }

    public function test_rows_of_accounts_deleted_earlier_are_removed_once(): void
    {
        $this->wpdb->results = [2, false];
        cdcf_remove_account_orphans();
        $this->assertSame([], $this->options, 'tried again after a failure');

        $this->wpdb->queries = [];
        $this->wpdb->results = [0, 3, 0];
        cdcf_remove_account_orphans();
        cdcf_remove_account_orphans();
        $this->assertCount(3, $this->wpdb->queries);
        foreach (self::TABLES as $i => $table) {
            $this->assertStringStartsWith("DELETE FROM {$table} WHERE", $this->wpdb->queries[$i]);
            $this->assertStringEndsWith('NOT IN (SELECT ID FROM wp_users)', $this->wpdb->queries[$i]);
        }
    }
}
