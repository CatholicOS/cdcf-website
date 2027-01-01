<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/activity/notifications.php and its REST handlers.
 */
final class NotificationsTest extends TestCase
{
    private FakeWpdb $wpdb;
    /** @var list<string> */
    private array $logged = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->wpdb = new FakeWpdb();
        $GLOBALS['wpdb'] = $this->wpdb;
        Functions\when('rest_ensure_response')->returnArg(1);
        Functions\when('get_current_user_id')->justReturn(3);
        $this->logged = [];
        Functions\when('error_log')->alias(function (string $m): bool {
            $this->logged[] = $m;
            return true;
        });
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function request(array $params): WP_REST_Request
    {
        $r = new WP_REST_Request();
        foreach ($params as $k => $v) {
            $r->set_param($k, $v);
        }
        return $r;
    }

    private function row(int $id, ?string $read = null): array
    {
        return [
            'id' => (string) $id, 'kind' => 'translation_failed', 'post_id' => '20',
            'data' => '{"lang":"de"}', 'created_at' => '2026-12-18 09:00:00.000000', 'read_at' => $read,
        ];
    }

    public function test_notify_writes_one_row_per_distinct_user(): void
    {
        Monkey\Actions\expectDone('cdcf_notification_written')->once()->with('translation_failed', 20, [3, 5, 3], []);

        $written = cdcf_notify([3, 5, 3], 'translation_failed', 20, ['lang' => 'de']);

        $this->assertSame(2, $written);
        $this->assertCount(2, $this->wpdb->inserts);
        $this->assertStringStartsWith('INSERT INTO wp_cdcf_notifications', $this->wpdb->queries[0]);
        $this->assertSame(2, substr_count($this->wpdb->queries[0], "'translation_failed'"));
        $this->assertStringContainsString('(3,', $this->wpdb->queries[0]);
        $this->assertStringContainsString('(5,', $this->wpdb->queries[0]);
        $this->assertSame('{"lang":"de"}', $this->wpdb->inserts[0]['data']['data']);
    }

    public function test_holders_are_an_empty_list_when_no_one_holds_the_notice(): void
    {
        $this->wpdb->results[] = [];

        $this->assertSame([], cdcf_notification_holders([1, 3], 'translation_complete', 10, '2026-12-18 09:00:00.250000'));
        $this->assertStringContainsString("created_at >= '2026-12-18 09:00:00.250000'", $this->wpdb->queries[0]);
    }

    public function test_holders_are_null_when_the_lookup_fails(): void
    {
        $this->wpdb->failGetCol = true;

        $this->assertNull(cdcf_notification_holders([1, 3], 'translation_complete', 10, '2026-12-18 09:00:00.250000'));
    }

    public function test_rows_are_written_in_batches_of_500(): void
    {
        $written = cdcf_notify(range(1, 1201), 'new_article', 20, ['lang' => 'de']);

        $this->assertSame(1201, $written);
        $inserts = array_values(array_filter($this->wpdb->queries, fn($q) => str_starts_with($q, 'INSERT')));
        $this->assertCount(3, $inserts);
        $this->assertSame(500, substr_count($inserts[0], "'new_article'"));
        $this->assertSame(201, substr_count($inserts[2], "'new_article'"));
    }

    public function test_the_action_reports_the_ids_by_user(): void
    {
        $this->wpdb->results[] = [
            ['id' => '7', 'user_id' => '3'],
            ['id' => '8', 'user_id' => '4'],
        ];
        Monkey\Actions\expectDone('cdcf_notification_written')->once()->with('new_article', 20, [3, 4], [3 => 7, 4 => 8]);

        $this->assertSame(2, cdcf_notify([3, 4], 'new_article', 20, []));

        $select = $this->wpdb->queries[1];
        $this->assertStringContainsString('SELECT id, user_id FROM wp_cdcf_notifications', $select);
        $this->assertStringContainsString("kind = 'new_article'", $select);
        $this->assertStringContainsString('post_id = 20', $select);
        $this->assertStringContainsString('user_id IN (3,4)', $select);
    }

    public function test_a_short_readback_is_read_again_once(): void
    {
        $this->wpdb->results[] = [['id' => '7', 'user_id' => '3']];
        $this->wpdb->results[] = [['id' => '7', 'user_id' => '3'], ['id' => '8', 'user_id' => '4']];
        Monkey\Actions\expectDone('cdcf_notification_written')->once()->with('new_article', 20, [3, 4], [3 => 7, 4 => 8]);

        $this->assertSame(2, cdcf_notify([3, 4], 'new_article', 20, []));

        $selects = array_values(array_filter($this->wpdb->queries, fn($q) => str_starts_with($q, 'SELECT')));
        $this->assertCount(2, $selects);
        $this->assertSame([], $this->logged);
    }

    public function test_a_readback_still_short_is_logged_with_counts_only(): void
    {
        $this->wpdb->results[] = [['id' => '7', 'user_id' => '3']];
        $this->wpdb->results[] = [];
        Monkey\Actions\expectDone('cdcf_notification_written')->once()->with('new_article', 20, [3, 4], [3 => 7]);

        // The rows were written: the bell counts them all.
        $this->assertSame(2, cdcf_notify([3, 4], 'new_article', 20, []));

        $this->assertSame(['[cdcf-notice] read back 1 of 2 notice ids; their pushes are skipped'], $this->logged);
    }

    public function test_list_is_newest_first_and_counts_unread(): void
    {
        $this->wpdb->results[] = [$this->row(9), $this->row(8, '2026-12-18 10:00:00.000000')];
        $this->wpdb->results[] = '1';

        $out = cdcf_notifications_list(3, 1, false);

        $this->assertStringContainsString('user_id = 3', $this->wpdb->queries[0]);
        // By time, as the bell merges it with the review inbox; the id breaks
        // ties (rows written together share their time).
        $this->assertStringContainsString('ORDER BY created_at DESC, id DESC LIMIT 21 OFFSET 0', $this->wpdb->queries[0]);
        $this->assertSame([9, 8], array_column($out['items'], 'id'));
        $this->assertFalse($out['items'][0]['read']);
        $this->assertTrue($out['items'][1]['read']);
        $this->assertSame(['lang' => 'de'], $out['items'][0]['data']);
        $this->assertSame(1, $out['unread']);
        $this->assertFalse($out['has_more']);
    }

    public function test_a_list_that_cannot_be_read_is_an_error_and_not_empty(): void
    {
        $this->wpdb->results[] = [];
        $this->wpdb->last_error = "Unknown column 'hidden_at' in 'where clause'";
        Functions\when('get_current_user_id')->justReturn(3);

        $out = cdcf_rest_notifications_list(new WP_REST_Request());

        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame(500, $out->get_error_data()['status']);
    }

    public function test_list_reports_more_than_one_page(): void
    {
        $this->wpdb->results[] = array_map(fn(int $i) => $this->row(100 - $i), range(0, 20));
        $this->wpdb->results[] = '21';

        $out = cdcf_notifications_list(3, 2, true);

        $this->assertCount(20, $out['items']);
        $this->assertTrue($out['has_more']);
        $this->assertStringContainsString('read_at IS NULL', $this->wpdb->queries[0]);
        $this->assertStringContainsString('OFFSET 20', $this->wpdb->queries[0]);
    }

    public function test_mark_read_touches_only_the_callers_rows(): void
    {
        $this->wpdb->results[] = 0;

        $changed = cdcf_notifications_mark_read(3, [41, 42], false);

        $this->assertSame(0, $changed);
        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString('user_id = 3', $sql);
        $this->assertStringContainsString('id IN (41,42)', $sql);
        $this->assertStringContainsString('read_at IS NULL', $sql);
    }

    public function test_mark_all_read_has_no_id_filter_and_empty_ids_do_nothing(): void
    {
        $this->assertSame(0, cdcf_notifications_mark_read(3, [], false));
        $this->assertSame([], $this->wpdb->queries);

        cdcf_notifications_mark_read(3, [], true);
        $this->assertStringNotContainsString('id IN', $this->wpdb->queries[0]);
    }

    public function test_read_route_refuses_more_than_200_ids(): void
    {
        $out = cdcf_rest_notifications_read($this->request(['ids' => range(1, 201), 'all' => false]));

        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame(400, $out->get_error_data()['status']);
        $this->assertSame([], $this->wpdb->queries);
    }

    public function test_read_route_needs_ids_or_all(): void
    {
        $out = cdcf_rest_notifications_read($this->request(['ids' => [], 'all' => false]));

        $this->assertSame(400, $out->get_error_data()['status']);
    }

    public function test_read_route_marks_and_returns_the_unread_total(): void
    {
        $this->wpdb->results[] = 2;
        $this->wpdb->results[] = '4';

        $out = cdcf_rest_notifications_read($this->request(['ids' => [1, 2], 'all' => false]));

        $this->assertSame(['unread' => 4], $out);
    }

    public function test_mark_read_reports_a_failed_query(): void
    {
        $this->wpdb->results[] = false;

        $this->assertFalse(cdcf_notifications_mark_read(3, [41], false));
    }

    public function test_read_route_answers_an_error_when_the_update_fails(): void
    {
        $this->wpdb->results[] = false;

        $out = cdcf_rest_notifications_read($this->request(['ids' => [1], 'all' => false]));

        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame(500, $out->get_error_data()['status']);
    }

    public function test_read_route_succeeds_when_nothing_was_left_to_mark(): void
    {
        $this->wpdb->results[] = 0;
        $this->wpdb->results[] = '0';

        $out = cdcf_rest_notifications_read($this->request(['all' => true, 'ids' => []]));

        $this->assertSame(['unread' => 0], $out);
    }

    public function test_routes_refuse_anonymous_callers(): void
    {
        Functions\when('is_user_logged_in')->justReturn(false);
        $this->assertFalse(cdcf_rest_notifications_permission());

        Functions\when('is_user_logged_in')->justReturn(true);
        $this->assertTrue(cdcf_rest_notifications_permission());
    }

    public function test_list_and_count_routes(): void
    {
        $this->wpdb->results[] = [$this->row(9)];
        $this->wpdb->results[] = '1';
        $out = cdcf_rest_notifications_list($this->request(['page' => 1, 'unread' => false]));
        $this->assertSame(1, $out['page']);
        $this->assertSame(1, $out['unread']);

        $this->wpdb->results[] = '5';
        $this->assertSame(['unread' => 5], cdcf_rest_notifications_count($this->request([])));
    }

    public function test_the_list_names_the_writer_of_a_comment(): void
    {
        Functions\when('user_can')->justReturn(true);
        Functions\when('get_comment')->justReturn(new WP_Comment(['user_id' => '4']));
        Functions\when('get_userdata')->justReturn((object) ['display_name' => 'Rita']);
        $this->wpdb->results = [[[
            'id' => '1', 'kind' => 'comment_posted', 'post_id' => '5', 'data' => '{"comment":8,"title":"T"}',
            'created_at' => '2026-12-26 10:00:00', 'read_at' => null,
        ]], '1'];
        $out = cdcf_rest_notifications_list($this->request(['page' => 1, 'unread' => false]));
        $this->assertSame(['comment' => 8, 'title' => 'T', 'name' => 'Rita'], $out['items'][0]['data']);
    }

    public function test_removed_notifications_are_left_out_of_the_list(): void
    {
        cdcf_notifications_list(3, 1, false);

        $this->assertStringContainsString('user_id = 3 AND hidden_at IS NULL', $this->wpdb->queries[0]);
    }

    public function test_remove_route_hides_and_reads_only_the_caller_s_rows(): void
    {
        $this->wpdb->results[] = 2;
        $this->wpdb->results[] = '1';

        $this->assertSame(['unread' => 1], cdcf_rest_notifications_remove($this->request(['ids' => [9, 8]])));

        $sql = $this->wpdb->queries[0];
        $this->assertStringStartsWith('UPDATE wp_cdcf_notifications SET hidden_at = ', $sql);
        $this->assertStringContainsString('read_at = COALESCE(read_at, ', $sql);
        $this->assertStringContainsString('WHERE user_id = 3 AND hidden_at IS NULL AND id IN (9,8)', $sql);
    }

    public function test_remove_route_refuses_no_ids_or_too_many_and_reports_a_failure(): void
    {
        foreach ([[], range(1, 201)] as $ids) {
            $this->assertSame(400, cdcf_rest_notifications_remove($this->request(['ids' => $ids]))->get_error_data()['status']);
        }
        $this->assertSame([], $this->wpdb->queries);
        $this->wpdb->results[] = false;
        $this->assertSame(500, cdcf_rest_notifications_remove($this->request(['ids' => [9]]))->get_error_data()['status']);
    }

    public function test_the_version_is_stored_only_once_the_column_exists(): void
    {
        Functions\when('get_option')->justReturn('1');
        Functions\when('dbDelta')->justReturn([]);
        $stored = [];
        Functions\when('update_option')->alias(function (string $k, string $v) use (&$stored): bool {
            $stored[] = $v;
            return true;
        });
        $this->wpdb->results = ['wp_cdcf_notifications', null];
        cdcf_notifications_maybe_upgrade();
        $this->assertSame([], $stored);

        $this->wpdb->results = ['wp_cdcf_notifications', 'hidden_at'];
        cdcf_notifications_maybe_upgrade();
        $this->assertSame([CDCF_NOTIFICATIONS_DB_VERSION], $stored);
    }
}
