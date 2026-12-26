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
        $this->wpdb->results = [1, 1, 1];
        cdcf_delete_account_data(7);
        $this->assertSame(
            array_map(static fn(string $table): string => "DELETE FROM {$table} WHERE user_id = 7", self::TABLES),
            $this->wpdb->queries
        );

        $this->wpdb->results = [1, false, 1];
        cdcf_delete_account_data(8);
        $this->assertCount(6, $this->wpdb->queries, 'one failure does not stop the others');
    }

    public function test_rows_of_accounts_that_are_gone_are_removed_once_a_day(): void
    {
        $this->wpdb->results = [2, false, 1];
        cdcf_remove_account_orphans();
        $this->assertSame([], $this->options, 'tried again after a failure');
        $this->assertCount(4, $this->wpdb->queries, 'which does not stop the others');

        $this->wpdb->queries = [];
        $this->wpdb->results = [0, 3, 0];
        cdcf_remove_account_orphans();
        cdcf_remove_account_orphans();
        $this->assertCount(4, $this->wpdb->queries);
        foreach (self::TABLES as $i => $table) {
            $this->assertStringStartsWith("DELETE FROM {$table} WHERE", $this->wpdb->queries[$i]);
            $this->assertStringEndsWith('NOT IN (SELECT ID FROM wp_users)', $this->wpdb->queries[$i]);
        }

        $this->options[CDCF_ORPHANS_REMOVED_OPTION] = time() - DAY_IN_SECONDS;
        $this->wpdb->results = [0, 0, 0];
        cdcf_remove_account_orphans();
        $this->assertCount(8, $this->wpdb->queries);
    }

    /** Whose number a failed deletion left on them. */
    public function test_comments_of_accounts_that_are_gone_lose_the_number(): void
    {
        Functions\when('clean_comment_cache')->justReturn(null);
        $where = 'WHERE user_id > 0 AND user_id NOT IN (SELECT ID FROM wp_users)';
        $this->wpdb->results = [0, 0, 0, ['4'], false];
        cdcf_remove_account_orphans();
        $this->assertSame([], $this->options, 'tried again after a failure');
        $this->assertSame("SELECT comment_ID FROM wp_comments {$where}", $this->wpdb->queries[3]);
        $this->assertStringStartsWith('UPDATE wp_comments SET user_id = 0', $this->wpdb->queries[4]);
        $this->assertStringEndsWith($where, $this->wpdb->queries[4]);

        $this->wpdb->results = [0, 0, 0, ['4'], 1];
        cdcf_remove_account_orphans();
        $this->assertNotSame([], $this->options);

        $this->options = [];
        $this->wpdb->failGetCol = true;
        $this->wpdb->results = [0, 0, 0];
        cdcf_remove_account_orphans();
        $this->assertSame([], $this->options, 'nor when they could not be looked up');
    }
}
