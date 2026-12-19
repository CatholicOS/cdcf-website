<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/activity/history.php: grouping finished queue rows into
 * the entries of the job history.
 */
final class JobHistoryTest extends TestCase
{
    private int $next_id = 1;
    private FakeWpdb $wpdb;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->wpdb = new FakeWpdb();
        $GLOBALS['wpdb'] = $this->wpdb;
        // Site time is UTC here, so queued and finished times compare directly.
        Functions\when('wp_timezone')->justReturn(new DateTimeZone('UTC'));
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    private function row(int $id, string $type, string $status, string $created, ?array $payload = null, string $error = ''): array
    {
        return [
            'id'            => $id,
            'job_id'        => 'job-' . $id,
            'job_type'      => $type,
            'status'        => $status,
            'payload'       => $payload === null ? null : json_encode($payload),
            'attempts'      => 1,
            'created_at'    => $created,
            'updated_at'    => $created,
            'failed_at'     => $status === 'failed' ? $created : null,
            'error_message' => $error,
        ];
    }

    private function translation(int $id, int $source, string $lang, string $created, string $status = 'completed', string $error = ''): array
    {
        return $this->row($id, 'cdcf_translation', $status, $created, [
            'post_id' => 1000 + $id, 'source_id' => $source, 'target_lang' => $lang,
        ], $error);
    }

    public function test_a_batch_of_one_original_is_one_entry(): void
    {
        $rows = [
            $this->translation(5, 10, 'de', '2026-12-18 12:54:21'),
            $this->translation(4, 10, 'pt', '2026-12-18 12:54:21'),
            $this->translation(3, 10, 'fr', '2026-12-18 12:54:20'),
            $this->translation(2, 10, 'es', '2026-12-18 12:54:20'),
            $this->translation(1, 10, 'it', '2026-12-18 12:54:19'),
        ];
        $entries = cdcf_job_history_group($rows);
        $this->assertCount(1, $entries);
        $this->assertSame('translation', $entries[0]['kind']);
        $this->assertSame(10, $entries[0]['original_id']);
        $this->assertCount(5, $entries[0]['languages']);
        $this->assertSame('completed', $entries[0]['status']);
        $this->assertSame(strtotime('2026-12-18 12:54:19 UTC'), $entries[0]['queued_at']);
        $this->assertSame(strtotime('2026-12-18 12:54:21 UTC'), $entries[0]['finished_at']);
    }

    public function test_rows_more_than_a_minute_apart_are_separate_batches(): void
    {
        $entries = cdcf_job_history_group([
            $this->translation(2, 10, 'it', '2026-12-18 12:01:01'),
            $this->translation(1, 10, 'it', '2026-12-18 12:00:00'),
        ]);
        $this->assertCount(2, $entries);
    }

    public function test_a_chain_of_rows_each_within_a_minute_is_one_batch(): void
    {
        $entries = cdcf_job_history_group([
            $this->translation(3, 10, 'de', '2026-12-18 12:01:40'),
            $this->translation(2, 10, 'fr', '2026-12-18 12:00:50'),
            $this->translation(1, 10, 'it', '2026-12-18 12:00:00'),
        ]);
        $this->assertCount(1, $entries);
    }

    public function test_a_batch_with_one_failed_language_is_failed(): void
    {
        $entries = cdcf_job_history_group([
            $this->translation(2, 10, 'de', '2026-12-18 12:00:01', 'failed', str_repeat('x', 600)),
            $this->translation(1, 10, 'it', '2026-12-18 12:00:00'),
        ]);
        $this->assertSame('failed', $entries[0]['status']);
        $by_lang = array_column($entries[0]['languages'], null, 'lang');
        $this->assertSame(str_repeat('x', 500), $by_lang['de']['error']);
        $this->assertSame('failed', $by_lang['de']['status']);
        $this->assertSame('', $by_lang['it']['error']);
    }

    public function test_other_jobs_between_a_batch_do_not_split_it(): void
    {
        $entries = cdcf_job_history_group([
            $this->translation(3, 10, 'de', '2026-12-18 12:00:10'),
            $this->row(2, 'cdcf_review_email', 'completed', '2026-12-18 12:00:05'),
            $this->translation(1, 10, 'it', '2026-12-18 12:00:00'),
        ]);
        $this->assertCount(2, $entries);
        $this->assertSame('translation', $entries[0]['kind']);
        $this->assertCount(2, $entries[0]['languages']);
        $this->assertSame('job', $entries[1]['kind']);
    }

    public function test_other_jobs_are_one_entry_each(): void
    {
        $entries = cdcf_job_history_group([
            $this->row(2, 'cdcf_review_email', 'failed', '2026-12-18 12:00:05', null, 'smtp down'),
            $this->row(1, 'cdcf_review_email', 'completed', '2026-12-18 12:00:00'),
        ]);
        $this->assertCount(2, $entries);
        $this->assertSame('job', $entries[0]['kind']);
        $this->assertSame('job-2', $entries[0]['job_id']);
        $this->assertSame('failed', $entries[0]['status']);
        $this->assertSame('smtp down', $entries[0]['error']);
        $this->assertArrayNotHasKey('payload', $entries[0]);
        $this->assertArrayNotHasKey('result', $entries[0]);
    }

    public function test_a_batch_open_for_a_row_queued_within_a_minute(): void
    {
        $entry = ['queued_at' => 1000];
        $this->assertTrue(cdcf_job_history_batch_open($entry, 940));
        $this->assertFalse(cdcf_job_history_batch_open($entry, 939));
    }

    /** @param list<array<string, mixed>> $rows */
    private function feed(array ...$chunks): void
    {
        foreach ($chunks as $chunk) {
            $this->wpdb->results[] = $chunk;
        }
    }

    private function stubPosts(array $posts): void
    {
        Functions\when('get_post')->alias(static fn ($id) => isset($posts[$id]) ? (object) ['ID' => $id] : null);
        Functions\when('get_post_status')->alias(static fn ($id) => isset($posts[$id]) ? 'publish' : false);
        Functions\when('get_post_type')->alias(static fn ($id) => $posts[$id]['type'] ?? false);
        Functions\when('get_post_field')->alias(static fn ($f, $id) => $posts[$id]['title'] ?? '');
        Functions\when('get_permalink')->alias(static fn ($id) => isset($posts[$id]) ? 'https://cms.test/?p=' . $id : false);
    }

    /** @return list<array<string, mixed>> */
    private function jobRows(int $count, int $first_id = 100): array
    {
        $rows = [];
        for ($i = 0; $i < $count; $i++) {
            $rows[] = $this->row($first_id - $i, 'cdcf_review_email', 'completed', gmdate('Y-m-d H:i:s', 1800000000 - $i * 600));
        }
        return $rows;
    }

    public function test_only_finished_rows_are_read(): void
    {
        $this->feed([]);
        cdcf_job_history('', '', 1);
        $this->assertStringContainsString("status IN ('completed','failed')", $this->wpdb->queries[0]);
        $this->assertStringContainsString('ORDER BY id DESC', $this->wpdb->queries[0]);
    }

    public function test_other_jobs_never_read_their_payload(): void
    {
        $this->feed([$this->row(2, 'cdcf_review_email', 'completed', '2026-12-18 12:00:00', ['email' => 'a@b.c'])]);
        $out = cdcf_job_history('', '', 1);
        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString("CASE WHEN job_type = 'cdcf_translation' THEN payload END AS payload", $sql);
        $this->assertStringNotContainsString('result', $sql);
        $this->assertArrayNotHasKey('payload', $out['entries'][0]);
        $this->assertArrayNotHasKey('result', $out['entries'][0]);
    }

    public function test_the_type_filter_reaches_the_query(): void
    {
        $this->feed([]);
        cdcf_job_history('cdcf_review_email', '', 1);
        $this->assertStringContainsString("job_type = 'cdcf_review_email'", $this->wpdb->queries[0]);
    }

    public function test_the_failed_filter_keeps_batches_with_any_failed_language(): void
    {
        $this->stubPosts([10 => ['type' => 'post', 'title' => 'A'], 11 => ['type' => 'post', 'title' => 'B']]);
        $this->feed([
            $this->translation(10, 11, 'de', '2026-12-18 13:00:00'),
            $this->translation(9, 11, 'pt', '2026-12-18 13:00:00'),
            $this->translation(5, 10, 'de', '2026-12-18 12:00:04'),
            $this->translation(4, 10, 'pt', '2026-12-18 12:00:03', 'failed', 'boom'),
            $this->translation(3, 10, 'fr', '2026-12-18 12:00:02'),
            $this->translation(2, 10, 'es', '2026-12-18 12:00:01'),
            $this->translation(1, 10, 'it', '2026-12-18 12:00:00'),
        ]);
        $out = cdcf_job_history('', 'failed', 1);
        $this->assertCount(1, $out['entries']);
        $this->assertSame(10, $out['entries'][0]['original_id']);
        $this->assertCount(5, $out['entries'][0]['languages']);
    }

    public function test_a_page_holds_25_entries_and_says_when_there_are_more(): void
    {
        $this->feed($this->jobRows(30));
        $one = cdcf_job_history('', '', 1);
        $this->assertCount(25, $one['entries']);
        $this->assertTrue($one['has_more']);
        $this->assertSame(1, $one['page']);

        $this->feed($this->jobRows(30));
        $two = cdcf_job_history('', '', 2);
        $this->assertCount(5, $two['entries']);
        $this->assertFalse($two['has_more']);
    }

    public function test_the_last_page_served_never_says_there_are_more(): void
    {
        $this->feed(...array_chunk($this->jobRows(2526, 3000), 200));
        $out = cdcf_job_history('', '', 100);
        $this->assertSame(100, $out['page']);
        $this->assertCount(25, $out['entries']);
        $this->assertFalse($out['has_more']);
    }

    public function test_a_batch_at_the_page_boundary_stays_whole(): void
    {
        $this->stubPosts([10 => ['type' => 'post', 'title' => 'A']]);
        $rows = $this->jobRows(24, 200);
        // Five languages, queued seconds apart, after the 24 jobs.
        foreach (['de', 'pt', 'fr', 'es', 'it'] as $i => $lang) {
            $rows[] = $this->translation(100 - $i, 10, $lang, gmdate('Y-m-d H:i:s', 1700000000 - $i));
        }
        $rows[] = $this->row(50, 'cdcf_review_email', 'completed', '2026-01-01 00:00:00');
        $this->feed($rows);
        $out = cdcf_job_history('', '', 1);
        $this->assertCount(25, $out['entries']);
        $this->assertSame('translation', $out['entries'][24]['kind']);
        $this->assertCount(5, $out['entries'][24]['languages']);
        $this->assertTrue($out['has_more']);
    }

    public function test_a_deleted_original_is_named_without_a_link(): void
    {
        $this->stubPosts([]);
        $this->feed([$this->translation(1, 10, 'de', '2026-12-18 12:00:00')]);
        $entry = cdcf_job_history('', '', 1)['entries'][0];
        $this->assertFalse($entry['exists']);
        $this->assertSame('', $entry['link']);
        $this->assertSame('', $entry['title']);
    }

    public function test_an_existing_original_carries_title_link_and_type(): void
    {
        $this->stubPosts([10 => ['type' => 'team_member', 'title' => 'Bio']]);
        $this->feed([$this->translation(1, 10, 'de', '2026-12-18 12:00:00')]);
        $entry = cdcf_job_history('', '', 1)['entries'][0];
        $this->assertTrue($entry['exists']);
        $this->assertSame('Bio', $entry['title']);
        $this->assertSame('team_member', $entry['post_type']);
        $this->assertSame('https://cms.test/?p=10', $entry['link']);
    }

    public function test_types_lists_every_job_type(): void
    {
        $this->feed([], [['job_type' => 'cdcf_review_email'], ['job_type' => 'cdcf_translation']]);
        $out = cdcf_job_history('', '', 1);
        $this->assertSame(['cdcf_review_email', 'cdcf_translation'], $out['types']);
        $this->assertStringContainsString('SELECT DISTINCT job_type', $this->wpdb->queries[1]);
    }

    public function test_no_table_answers_an_empty_list(): void
    {
        $this->wpdb->last_error = "Table 'wp_redis_queue_jobs' doesn't exist";
        $out = cdcf_job_history('', '', 1);
        $this->assertSame([], $out['entries']);
        $this->assertSame([], $out['types']);
        $this->assertFalse($out['has_more']);
    }

    public function test_only_administrators_may_read_history(): void
    {
        Functions\when('current_user_can')->alias(static fn ($cap) => false);
        $this->assertFalse(cdcf_rest_activity_history_permission());
        Functions\when('current_user_can')->alias(static fn ($cap) => $cap === 'manage_options');
        $this->assertTrue(cdcf_rest_activity_history_permission());
    }

    public function test_a_batch_continuing_into_the_next_chunk_stays_whole(): void
    {
        $this->stubPosts([10 => ['type' => 'post', 'title' => 'A']]);
        $first = $this->jobRows(197, 500); // ids 500..304
        foreach ([303 => 'de', 302 => 'pt', 301 => 'fr'] as $id => $lang) {
            $first[] = $this->translation($id, 10, $lang, '2026-01-01 12:00:30');
        }
        $second = [
            $this->translation(300, 10, 'es', '2026-01-01 12:00:20'),
            $this->translation(299, 10, 'it', '2026-01-01 12:00:10'),
        ];
        foreach ($this->jobRows(5, 200) as $i => $row) {
            $row['created_at'] = $row['updated_at'] = '2025-01-01 00:00:0' . $i;
            $second[] = $row;
        }
        $this->feed($first, $second);
        $out = cdcf_job_history('', '', 8);
        $this->assertStringContainsString('id < 301', $this->wpdb->queries[1]);
        $batches = array_values(array_filter($out['entries'], static fn ($e) => $e['kind'] === 'translation'));
        $this->assertCount(1, $batches);
        $this->assertCount(5, $batches[0]['languages']);
        $this->assertTrue($out['has_more']);
    }

    public function test_enough_entries_and_nothing_to_join_stops_reading(): void
    {
        $this->feed($this->jobRows(200));
        $out = cdcf_job_history('', '', 1);
        $this->assertCount(25, $out['entries']);
        $this->assertTrue($out['has_more']);
        // One chunk, then the types query: no second chunk was read.
        $this->assertCount(2, $this->wpdb->queries);
        $this->assertStringContainsString('SELECT DISTINCT', $this->wpdb->queries[1]);
    }

    public function test_the_completed_filter_drops_failed_entries(): void
    {
        $this->stubPosts([10 => ['type' => 'post', 'title' => 'A'], 11 => ['type' => 'post', 'title' => 'B']]);
        $this->feed([
            $this->row(20, 'cdcf_review_email', 'failed', '2026-12-18 14:00:00', null, 'no mail'),
            $this->translation(10, 11, 'de', '2026-12-18 13:00:00'),
            $this->translation(5, 10, 'pt', '2026-12-18 12:00:01', 'failed', 'boom'),
            $this->translation(4, 10, 'it', '2026-12-18 12:00:00'),
        ]);
        $out = cdcf_job_history('', 'completed', 1);
        $this->assertCount(1, $out['entries']);
        $this->assertSame(11, $out['entries'][0]['original_id']);
    }

    public function test_an_open_batch_after_enough_settled_entries_stops_reading(): void
    {
        // A batch per original, ten minutes apart: the chunk's last row
        // leaves its batch open, yet page 1 is settled long before it.
        $rows = [];
        for ($i = 0; $i < 200; $i++) {
            $rows[] = $this->translation(300 - $i, 500 + $i, 'it', gmdate('Y-m-d H:i:s', 1800000000 - $i * 600));
        }
        $this->stubPosts([]);
        $this->feed($rows);
        $out = cdcf_job_history('cdcf_translation', '', 1);
        $this->assertCount(25, $out['entries']);
        $this->assertTrue($out['has_more']);
        $this->assertCount(2, $this->wpdb->queries);
    }

    public function test_a_rare_filter_reads_on_through_the_chunks(): void
    {
        $failed = $this->row(50, 'cdcf_review_email', 'failed', '2025-01-01 00:00:00', null, 'smtp');
        $this->feed($this->jobRows(200), [$failed]);
        $out = cdcf_job_history('', 'failed', 1);
        $this->assertCount(1, $out['entries']);
        $this->assertSame('job-50', $out['entries'][0]['job_id']);
        $this->assertFalse($out['has_more']);
    }

    public function test_an_original_in_the_trash_is_named_without_a_link(): void
    {
        $this->stubPosts([10 => ['type' => 'post', 'title' => 'A']]);
        Functions\when('get_post_status')->justReturn('trash');
        $this->feed([$this->translation(1, 10, 'de', '2026-12-18 12:00:00')]);
        $entry = cdcf_job_history('', '', 1)['entries'][0];
        $this->assertFalse($entry['exists']);
        $this->assertSame('', $entry['link']);
        $this->assertSame('', $entry['title']);
    }
}
