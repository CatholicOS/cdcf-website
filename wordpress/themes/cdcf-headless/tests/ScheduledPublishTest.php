<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/** Tests for includes/scheduled-publish.php and its job. */
final class ScheduledPublishTest extends TestCase
{
    private ?WP_Post $post = null;
    /** @var list<int> */
    private array $published = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->published = [];
        $this->post = new WP_Post();
        $this->post->ID = 5;
        $this->post->post_status = 'future';
        $this->post->post_date_gmt = gmdate('Y-m-d H:i:s', time() - 1);
        Functions\when('clean_post_cache')->justReturn(null);
        Functions\when('get_post')->alias(fn() => $this->post);
        Functions\when('wp_publish_post')->alias(function (int $id): void {
            $this->published[] = $id;
        });
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    private function queue(mixed $answer = 1): object
    {
        $manager = new class ($answer) {
            public array $jobs = [];
            public function __construct(private mixed $answer)
            {
            }
            public function enqueue($job, $delay = null): mixed
            {
                $this->jobs[] = [$job->get_job_type(), $job->get_payload(), $delay];
                if ($this->answer instanceof Throwable) {
                    throw $this->answer;
                }
                return $this->answer;
            }
        };
        Functions\when('redis_queue')->justReturn((object) ['queue_manager' => $manager]);
        return $manager;
    }

    public function test_a_due_item_is_published_by_the_job(): void
    {
        cdcf_publish_create_job(null, CDCF_PUBLISH_JOB, ['post_id' => 5])->execute();
        $this->assertSame([5], $this->published);
        $this->assertSame('other', cdcf_publish_create_job('other', 'x', []));
    }

    public function test_one_moved_later_taken_back_or_gone_is_left_alone(): void
    {
        $this->post->post_date_gmt = gmdate('Y-m-d H:i:s', time() + 60);
        cdcf_publish_when_due(5);
        $this->post->post_date_gmt = gmdate('Y-m-d H:i:s', time() - 60);
        foreach (['draft', 'publish', 'trash'] as $status) {
            $this->post->post_status = $status;
            cdcf_publish_when_due(5);
        }
        $this->post = null;
        cdcf_publish_when_due(5);
        $this->assertSame([], $this->published);
    }

    public function test_scheduling_queues_the_publication_for_its_time(): void
    {
        $manager = $this->queue();
        $this->post->post_date_gmt = gmdate('Y-m-d H:i:s', time() + 600);
        cdcf_schedule_publish_job('future', 'draft', $this->post);
        $this->assertSame([CDCF_PUBLISH_JOB, ['post_id' => 5]], array_slice($manager->jobs[0], 0, 2));
        $this->assertEqualsWithDelta(600, $manager->jobs[0][2], 2);

        cdcf_schedule_publish_job('publish', 'future', $this->post);
        $this->post->post_type = 'project';
        cdcf_schedule_publish_job('future', 'draft', $this->post);
        $this->assertCount(1, $manager->jobs);
    }

    public function test_a_queue_failure_never_breaks_the_save(): void
    {
        $logs = [];
        Functions\when('error_log')->alias(function (string $m) use (&$logs): bool {
            $logs[] = $m;
            return true;
        });
        $this->queue(new RuntimeException('redis://secret'));
        cdcf_schedule_publish_job('future', 'draft', $this->post);
        $this->assertCount(1, $logs);
        $this->assertStringNotContainsString('secret', $logs[0]);
    }

    public function test_going_public_translates_an_article_that_asked_once(): void
    {
        $meta = '1';
        $shutdown = [];
        $translated = [];
        Functions\when('get_post_meta')->alias(function () use (&$meta): string {
            return $meta;
        });
        Functions\when('delete_post_meta')->alias(function () use (&$meta): bool {
            $meta = '';
            return true;
        });
        Functions\when('add_action')->alias(function (string $hook, callable $fn) use (&$shutdown): bool {
            $shutdown[] = $fn;
            return true;
        });
        Functions\when('cdcf_enqueue_all_translations')->alias(function (int $id) use (&$translated): array {
            $translated[] = $id;
            return ['errors' => []];
        });

        cdcf_translate_on_publish('future', 'draft', $this->post);
        cdcf_translate_on_publish('publish', 'future', $this->post);
        cdcf_translate_on_publish('publish', 'future', $this->post);
        array_map(static fn(callable $fn) => $fn(), $shutdown);

        $this->assertSame([5], $translated);
    }
}
