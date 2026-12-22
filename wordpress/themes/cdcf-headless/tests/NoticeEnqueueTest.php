<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for cdcf_notice_enqueue() and CDCF_Notice_Job's retry setting.
 */
final class NoticeEnqueueTest extends TestCase
{
    public int $attempts = 0;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->attempts = 0;
        cdcf_notice_enqueue_failed(false);
        $test = $this;
        Functions\when('redis_queue')->alias(static function () use ($test) {
            return (object) ['queue_manager' => new class($test) {
                public function __construct(private NoticeEnqueueTest $t) {}
                public function enqueue($job)
                {
                    $this->t->attempts++;
                    return false;
                }
            }];
        });
        Functions\when('error_log')->justReturn(true);
    }

    protected function tearDown(): void
    {
        cdcf_notice_enqueue_failed(false);
        Monkey\tearDown();
        parent::tearDown();
    }

    public function test_after_a_failed_enqueue_the_rest_of_the_request_does_not_try_again(): void
    {
        $this->assertFalse(cdcf_notice_enqueue(['push' => ['user_id' => 1, 'notice_id' => 1]]));
        $this->assertFalse(cdcf_notice_enqueue(['push' => ['user_id' => 2, 'notice_id' => 2]]));

        $this->assertSame(1, $this->attempts);
    }

    public function test_the_job_is_never_retried(): void
    {
        $job = new CDCF_Notice_Job(['article' => ['post_id' => 1]]);

        $this->assertFalse($job->should_retry(new RuntimeException('x'), 1));
    }
}
