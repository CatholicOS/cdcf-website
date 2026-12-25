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
    private FakeWpdb $wpdb;
    private string $meta = '';

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->published = [];
        $GLOBALS['wpdb'] = $this->wpdb = new FakeWpdb();
        $this->wpdb->grantLocks = true;
        $this->meta = '1';
        Functions\when('get_post_meta')->alias(fn(): string => $this->meta);
        Functions\when('update_post_meta')->alias(function ($id, $key, string $value): bool {
            $this->meta = $value;
            return true;
        });
        Functions\when('delete_post_meta')->alias(function (): bool {
            $this->meta = '';
            return true;
        });
        Functions\when('get_post_status')->justReturn('publish');
        Functions\when('get_current_user_id')->justReturn(7);
        Functions\when('cdcf_translate_all_caller_denied')->justReturn(null);
        Functions\when('pll_languages_list')->justReturn(['en', 'it', 'de', 'fr']);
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
        unset($GLOBALS['wpdb']);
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

    public function test_one_being_saved_is_tried_again_a_few_times(): void
    {
        $this->wpdb->grantLocks = false;
        $this->wpdb->results = ['0'];
        $job = cdcf_publish_create_job(null, CDCF_PUBLISH_JOB, ['post_id' => 5]);
        $error = null;
        try {
            $job->execute();
        } catch (RuntimeException $e) {
            $error = $e;
        }
        $this->assertNotNull($error);
        $this->assertSame([], $this->published);
        // The queue passes 1 each time; the job counts for itself.
        $this->assertSame([true, true, false], array_map(static fn() => $job->should_retry($error, 1), [1, 2, 3]));
    }

    public function test_going_public_translates_an_article_that_asked_once(): void
    {
        $manager = $this->queue();
        $shutdown = [];
        $translated = [];
        Functions\when('add_action')->alias(function (string $hook, callable $fn) use (&$shutdown): bool {
            $shutdown[] = $fn;
            return true;
        });
        Functions\when('cdcf_enqueue_all_translations')->alias(function (int $id) use (&$translated): array {
            $translated[] = $id;
            return ['source_lang' => 'en', 'queued' => ['it', 'de', 'fr'], 'errors' => []];
        });

        cdcf_translate_on_publish('future', 'draft', $this->post);
        $this->assertSame([], $shutdown);
        cdcf_translate_on_publish('publish', 'future', $this->post);
        $this->assertSame([[CDCF_PUBLISH_JOB, ['post_id' => 5, 'translate' => true], CDCF_TRANSLATE_CHECK_DELAY]], $manager->jobs);
        array_map(static fn(callable $fn) => $fn(), $shutdown);
        // The check that follows has nothing left to do.
        cdcf_publish_create_job(null, CDCF_PUBLISH_JOB, ['post_id' => 5, 'translate' => true])->execute();
        cdcf_translate_on_publish('publish', 'future', $this->post);

        $this->assertSame([5], $translated);
        $this->assertCount(1, $shutdown);
    }

    public function test_only_the_languages_that_were_not_queued_are_tried_again(): void
    {
        Functions\when('cdcf_enqueue_all_translations')->justReturn(['source_lang' => 'en', 'queued' => ['it'], 'errors' => ['x']]);
        $this->assertFalse(cdcf_queue_requested_translations(5));
        $this->assertSame('de,fr', $this->meta);
        $this->assertSame(['get:cdcf_my_article_5', 'release:cdcf_my_article_5'], $this->wpdb->locks);

        $down = ['fr'];
        $tried = [];
        Functions\when('cdcf_enqueue_post_translation')->alias(function (int $id, string $lang) use (&$down, &$tried) {
            $tried[] = $lang;
            return in_array($lang, $down, true) ? new WP_Error('not_queued', 'x') : ['post_id' => 1];
        });
        $this->assertFalse(cdcf_queue_requested_translations(5));
        $this->assertSame('fr', $this->meta);
        $down = [];
        $this->assertTrue(cdcf_queue_requested_translations(5));
        $this->assertSame(['', ['de', 'fr', 'fr']], [$this->meta, $tried]);
    }

    public function test_a_withdrawal_ends_what_was_still_to_be_queued(): void
    {
        $this->meta = 'de';
        cdcf_translate_on_publish('publish', 'publish', $this->post);
        $this->assertSame('de', $this->meta);
        cdcf_translate_on_publish('draft', 'publish', $this->post);
        $this->assertSame('', $this->meta);
    }

    public function test_a_publisher_who_may_not_translate_it_drops_the_request(): void
    {
        Functions\when('error_log')->justReturn(true);
        Functions\when('cdcf_translate_all_caller_denied')->justReturn(new WP_Error('rest_forbidden', 'x'));
        Functions\when('add_action')->justReturn(true);
        // On time, by the queue's worker, whose account is not asked.
        cdcf_translate_on_publish('publish', 'future', $this->post);
        $this->assertSame('1', $this->meta);

        cdcf_translate_on_publish('future', 'pending', $this->post);
        $this->assertSame('', $this->meta);
    }
}
