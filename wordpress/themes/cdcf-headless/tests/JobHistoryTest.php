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

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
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
}
