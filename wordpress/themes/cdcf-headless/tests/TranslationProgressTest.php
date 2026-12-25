<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Actions;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/activity/progress.php: the steps of a translation
 * (one per AI call), the queued signal and the WP-Cron run that gives up.
 */
final class TranslationProgressTest extends TestCase
{
    /** @var array<string, array<string, mixed>> */
    private array $meta = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Patchwork\redefine('error_log', static fn(string $msg): bool => true);
        $this->meta = [];
        Functions\when('update_post_meta')->alias(
            function (int $post_id, string $key, $value): bool {
                $this->meta[(string) $post_id][$key] = $value;
                return true;
            }
        );
        Functions\when('delete_post_meta')->alias(
            function (int $post_id, string $key): bool {
                unset($this->meta[(string) $post_id][$key]);
                return true;
            }
        );
        Functions\when('get_post_meta')->alias(
            fn(int $post_id, string $key = '', bool $single = false) => $this->meta[(string) $post_id][$key] ?? ''
        );
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        Mockery::close();
        parent::tearDown();
    }

    /** A post with a short title and content split into three chunks. */
    private function stubLongPost(): void
    {
        $post = new stdClass();
        $post->post_title   = 'Title';
        $post->post_content = '<p>' . str_repeat('a', 3000) . '</p>'
            . '<p>' . str_repeat('b', 3000) . '</p>'
            . '<p>' . str_repeat('c', 3000) . '</p>';
        $post->post_excerpt = '';
        $post->post_type    = 'page';
        $post->post_status  = 'draft';
        Functions\when('get_post')->justReturn($post);
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('get_post_type')->justReturn('page');
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('sanitize_textarea_field')->returnArg(1);
        Functions\when('wp_kses_post')->returnArg(1);
        Functions\when('wp_slash')->returnArg(1);
        Functions\when('wp_json_encode')->alias(static fn($v) => json_encode($v));
        Functions\when('get_option')->alias(
            static fn(string $opt) => $opt === 'cdcf_openai_api_key' ? 'sk-test' : null
        );
        Functions\when('pll_default_language')->justReturn('en');
        Functions\when('pll_get_post_language')->justReturn('');
        Functions\when('pll_get_post')->justReturn(0);
        Functions\when('get_field_objects')->justReturn([]);
        // Stores the fields that say where a translation came from.
        $stored = [];
        Functions\when('update_field')->alias(static function (string $key, $value, int $id) use (&$stored): bool {
            $stored[$id][str_replace(['field_page_', 'field_'], '', $key)] = $value;
            return true;
        });
        Functions\when('get_field')->alias(static function (string $name, $id = 0) use (&$stored) {
            return $stored[(int) $id][$name] ?? '';
        });
        Functions\when('wp_update_post')->justReturn(99);
        Functions\when('get_post_thumbnail_id')->justReturn(0);
        Functions\when('get_post_status')->justReturn('draft');
        Functions\when('function_exists')->alias(static fn(string $name): bool => $name !== 'redis_queue');
    }

    public function test_steps_count_the_batch_and_every_chunk(): void
    {
        $this->stubLongPost();
        $seen = [];
        Functions\when('cdcf_openai_translate')->alias(
            function (array $strings) use (&$seen): array {
                $seen[] = [
                    (int) ($this->meta['99']['_cdcf_translation_step'] ?? -1),
                    (int) ($this->meta['99']['_cdcf_translation_steps'] ?? -1),
                ];
                return array_map(static fn($v) => 'x', $strings);
            }
        );

        $this->assertTrue(cdcf_process_translation(99, 100, 'it'));

        // Before each call: 0, 1, 2, 3 of 4 done.
        $this->assertSame([[0, 4], [1, 4], [2, 4], [3, 4]], $seen);
        $this->assertSame(4, $this->meta['99']['_cdcf_translation_step']);
        $this->assertSame(4, $this->meta['99']['_cdcf_translation_steps']);
        $this->assertIsInt($this->meta['99']['_cdcf_translation_step_at']);
    }

    public function test_a_failed_chunk_leaves_the_step_where_it_stopped(): void
    {
        $this->stubLongPost();
        $calls = 0;
        Functions\when('cdcf_openai_translate')->alias(
            function (array $strings) use (&$calls) {
                $calls++;
                // Call 1 is the batch, call 3 is the second chunk.
                if ($calls === 3) {
                    return new WP_Error('openai_error', 'timed out');
                }
                return array_map(static fn($v) => 'x', $strings);
            }
        );

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame(2, $this->meta['99']['_cdcf_translation_step']);
        $this->assertSame(4, $this->meta['99']['_cdcf_translation_steps']);
    }

    public function test_each_step_is_published(): void
    {
        Functions\when('get_post_type')->justReturn('page');
        Functions\when('pll_get_post_language')->justReturn('it');
        Functions\when('wp_json_encode')->alias(static fn($v) => json_encode($v));
        Functions\when('function_exists')->alias(static fn(string $name): bool => $name !== 'redis_queue');
        $conn = new class () {
            /** @var list<array<string, mixed>> */
            public array $out = [];

            public function publish(string $channel, string $message): int
            {
                $this->out[] = json_decode($message, true);
                return 1;
            }
        };
        Monkey\Filters\expectApplied('cdcf_activity_redis')->andReturn($conn);
        $this->meta['99']['_cdcf_translation_source'] = 100;

        cdcf_translation_steps_begin(99, 2);
        cdcf_translation_step_done(99);

        $published = $conn->out;
        $this->assertCount(2, $published);
        $this->assertSame([0, 2], [$published[0]['step'], $published[0]['steps']]);
        $this->assertSame([1, 2], [$published[1]['step'], $published[1]['steps']]);
        $this->assertSame(100, $published[1]['original_id']);
    }

    public function test_cron_run_that_fails_gives_up(): void
    {
        Functions\when('cdcf_process_translation')->justReturn(new WP_Error('openai_error', 'timed out'));
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Actions\expectDone('cdcf_translation_gave_up')->once()->with(99, 'it', 'timed out');

        cdcf_async_translate_once(99, 100, 'it');

        $this->assertSame(1, $this->meta['99']['_cdcf_translation_attempt']);
    }

    public function test_cron_run_that_succeeds_does_not_give_up(): void
    {
        Functions\when('cdcf_process_translation')->justReturn(true);
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Actions\expectDone('cdcf_translation_gave_up')->never();

        cdcf_async_translate_once(99, 100, 'it');

        $this->addToAssertionCount(1);
    }

    public function test_enqueue_records_source_and_status(): void
    {
        $joined = null;
        Functions\when('cdcf_translation_round_join')->alias(
            static function (int $original_id, string $lang) use (&$joined): void {
                $joined = [$original_id, $lang];
            }
        );
        $this->meta['99']['_cdcf_translation_step']  = 3;
        $this->meta['99']['_cdcf_translation_steps'] = 4;

        cdcf_activity_on_enqueued(99, 100, 'it');

        $this->assertSame(100, $this->meta['99']['_cdcf_translation_source']);
        $this->assertSame('enqueued', $this->meta['99'][CDCF_TRANSLATION_STATUS_META_KEY]);
        // A new run starts with no progress from the last one.
        $this->assertArrayNotHasKey('_cdcf_translation_step', $this->meta['99']);
        $this->assertArrayNotHasKey('_cdcf_translation_steps', $this->meta['99']);
        $this->assertSame([100, 'it'], $joined);
    }

    public function test_a_failing_enqueue_listener_does_not_throw(): void
    {
        Functions\when('cdcf_translation_round_join')->alias(
            static function (): void {
                throw new RuntimeException('round broke');
            }
        );

        cdcf_activity_on_enqueued(99, 100, 'it');

        $this->assertSame(100, $this->meta['99']['_cdcf_translation_source']);
    }

    public function test_cron_queue_schedules_and_records_like_the_plugin(): void
    {
        Functions\expect('wp_schedule_single_event')->once()
            ->with(Mockery::type('int'), 'cdcf_async_translate', [99, 100, 'it'])->andReturn(true);
        Functions\expect('spawn_cron')->once();
        Functions\expect('cdcf_activity_on_enqueued')->once()->with(99, 100, 'it');

        $this->assertTrue(cdcf_translation_queue_on_cron(99, 100, 'it'));
    }

    public function test_cron_queue_records_before_the_job_can_run(): void
    {
        // spawn_cron() can start the job at once: recorded afterwards, the
        // queued state would overwrite what the job had already written.
        $order = [];
        Functions\when('cdcf_activity_on_enqueued')->alias(
            static function () use (&$order): void {
                $order[] = 'recorded';
            }
        );
        Functions\when('wp_schedule_single_event')->alias(
            static function () use (&$order): bool {
                $order[] = 'scheduled';
                return true;
            }
        );
        Functions\when('spawn_cron')->alias(
            static function () use (&$order): void {
                $order[] = 'spawned';
            }
        );

        cdcf_translation_queue_on_cron(99, 100, 'it');

        $this->assertSame(['recorded', 'scheduled', 'spawned'], $order);
    }

    public function test_cron_queue_undoes_the_record_when_cron_refuses_the_event(): void
    {
        Functions\when('wp_schedule_single_event')->justReturn(false);
        Functions\when('wp_next_scheduled')->justReturn(false);
        Functions\expect('spawn_cron')->never();
        Functions\expect('cdcf_activity_on_enqueued')->once()->with(99, 100, 'it');
        Functions\expect('cdcf_activity_on_enqueue_failed')->once()->with(99, 100, 'it');

        $this->assertFalse(cdcf_translation_queue_on_cron(99, 100, 'it'));
    }

    public function test_a_failed_enqueue_marks_the_target_failed_and_settles_its_round(): void
    {
        $settled = null;
        Functions\when('cdcf_translation_round_settle_failed')->alias(
            static function (int $original_id, string $lang) use (&$settled): void {
                $settled = [$original_id, $lang];
            }
        );
        $this->meta['99'][CDCF_TRANSLATION_STATUS_META_KEY] = 'enqueued';

        cdcf_activity_on_enqueue_failed(99, 100, 'it');

        $this->assertSame('failed', $this->meta['99'][CDCF_TRANSLATION_STATUS_META_KEY]);
        $this->assertSame('The translation could not be queued.', $this->meta['99'][CDCF_TRANSLATION_ERROR_META_KEY]);
        $this->assertSame([100, 'it'], $settled);
    }

    public function test_cron_queue_accepts_the_same_event_already_waiting(): void
    {
        // WP-Cron refuses a duplicate of an event due within ten minutes.
        Functions\when('wp_schedule_single_event')->justReturn(false);
        Functions\expect('wp_next_scheduled')->once()
            ->with('cdcf_async_translate', [99, 100, 'it'])->andReturn(time() + 60);
        Functions\when('spawn_cron')->justReturn(null);
        Functions\expect('cdcf_activity_on_enqueued')->once();

        $this->assertTrue(cdcf_translation_queue_on_cron(99, 100, 'it'));
    }
}
