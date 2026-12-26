<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/activity/publish.php.
 */
final class ActivityPublishTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('wp_json_encode')->alias('json_encode');
        Functions\when('update_post_meta')->justReturn(true);
        Functions\when('delete_post_meta')->justReturn(true);
        // A failed publish suspends the rest of the request's; each test is
        // a request of its own.
        cdcf_activity_publish_suspended(false);
    }

    protected function tearDown(): void
    {
        // Leave no suspension behind for the test classes that follow.
        cdcf_activity_publish_suspended(false);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function fakeConnection(bool $throws = false): object
    {
        return new class ($throws) {
            /** @var list<array{0:string,1:string}> */
            public array $published = [];

            public int $attempts = 0;

            public function __construct(private bool $throws)
            {
            }

            public function publish(string $channel, string $message): int
            {
                $this->attempts++;
                if ($this->throws) {
                    throw new RuntimeException('connection lost');
                }
                $this->published[] = [$channel, $message];
                return 1;
            }
        };
    }

    public function test_publish_sends_json_on_the_channel(): void
    {
        $conn = $this->fakeConnection();
        Monkey\Filters\expectApplied('cdcf_activity_redis')->andReturn($conn);

        $before = microtime(true);
        $this->assertTrue(cdcf_activity_publish(['type' => 'translation', 'post_id' => 20]));
        $after = microtime(true);

        $this->assertSame('cdcf:activity', $conn->published[0][0]);
        $decoded = json_decode($conn->published[0][1], true);
        $this->assertSame(20, $decoded['post_id']);
        // Sub-second, so that the website can order events against a snapshot.
        // JSON writes a whole second (1700000000.0) as an integer, which the
        // website reads alike: only the value is checked.
        $this->assertIsNumeric($decoded['at']);
        $this->assertGreaterThanOrEqual($before, $decoded['at']);
        $this->assertLessThanOrEqual($after, $decoded['at']);
    }

    public function test_publish_survives_a_connection_that_throws(): void
    {
        $conn = $this->fakeConnection(true);
        Monkey\Filters\expectApplied('cdcf_activity_redis')->andReturn($conn);

        $this->assertFalse(cdcf_activity_publish(['type' => 'translation']));
    }

    public function test_a_failed_publish_suspends_the_rest_of_the_request(): void
    {
        // A connection that drops can make each command wait for a reconnect
        // timeout: after one failure, the request publishes nothing more.
        $conn = $this->fakeConnection(true);
        Monkey\Filters\expectApplied('cdcf_activity_redis')->andReturn($conn);

        $this->assertFalse(cdcf_activity_publish(['type' => 'translation']));
        $this->assertFalse(cdcf_activity_publish(['type' => 'translation']));
        $this->assertFalse(cdcf_activity_publish(['type' => 'job']));

        $this->assertSame(1, $conn->attempts);
        $this->assertTrue(cdcf_activity_publish_suspended());
    }

    public function test_publish_without_redis_returns_false(): void
    {
        Monkey\Filters\expectApplied('cdcf_activity_redis')->andReturn(null);

        $this->assertFalse(cdcf_activity_publish(['type' => 'translation']));
    }

    #[\PHPUnit\Framework\Attributes\TestWith(['post'])]
    #[\PHPUnit\Framework\Attributes\TestWith(['event'])]
    public function test_owner_of_an_article_or_event_is_its_author(string $type): void
    {
        Functions\when('get_post_type')->justReturn($type);
        Functions\when('get_post_field')->justReturn('7');

        $this->assertSame([7], cdcf_activity_owner_ids(10));
    }

    public function test_owners_of_a_bio_are_the_linked_users(): void
    {
        Functions\when('get_post_type')->justReturn('team_member');
        Functions\when('pll_get_post_translations')->justReturn(['en' => 10, 'it' => 11]);
        Functions\when('get_users')->justReturn(['4', '5', '6']);
        Functions\when('get_user_meta')->alias(function ($uid) {
            return [4 => [11], 5 => ['99'], 6 => ['10']][$uid] ?? [];
        });

        $this->assertSame([4, 6], cdcf_activity_owner_ids(10));
    }

    public function test_a_page_has_no_owners(): void
    {
        Functions\when('get_post_type')->justReturn('page');

        $this->assertSame([], cdcf_activity_owner_ids(10));
    }

    public function test_a_status_change_is_published(): void
    {
        $conn = $this->fakeConnection();
        Monkey\Filters\expectApplied('cdcf_activity_redis')->andReturn($conn);
        $meta = [
            '_cdcf_translation_source'  => 10,
            '_cdcf_translation_step'    => 3,
            '_cdcf_translation_steps'   => 4,
            '_cdcf_translation_step_at' => 1700000000,
            '_cdcf_translation_attempt' => 2,
            '_cdcf_translation_error'   => '',
        ];
        Functions\when('get_post_meta')->alias(fn ($id, $key) => $meta[$key] ?? '');
        Functions\when('get_post_type')->justReturn('post');
        Functions\when('get_post_field')->justReturn('7');
        Functions\when('pll_get_post_language')->justReturn('de');

        cdcf_activity_on_status_changed(20, 'completed');

        $event = json_decode($conn->published[0][1], true);
        $this->assertSame('completed', $event['status']);
        $this->assertSame('translation', $event['type']);
        $this->assertSame(20, $event['post_id']);
        $this->assertSame(10, $event['original_id']);
        $this->assertSame('de', $event['lang']);
        $this->assertSame(3, $event['step']);
        $this->assertSame(4, $event['steps']);
        $this->assertSame(2, $event['attempt']);
        $this->assertSame([7], $event['owner_ids']);
    }

    public function test_a_setter_announces_the_status_change(): void
    {
        Monkey\Actions\expectDone('cdcf_translation_status_changed')->once()->with(20, 'completed');

        cdcf_translation_status_set_completed(20);
        $this->addToAssertionCount(1);
    }

    public function test_the_original_falls_back_to_the_default_language_post(): void
    {
        Functions\when('get_post_meta')->justReturn('');
        Functions\when('get_post_type')->justReturn('post');
        Functions\when('get_post_field')->justReturn('7');
        Functions\when('pll_get_post_language')->justReturn('de');
        Functions\when('pll_default_language')->justReturn('en');
        Functions\when('pll_get_post')->justReturn(10);

        $event = cdcf_activity_translation_event(20);

        $this->assertSame(10, $event['original_id']);
        $this->assertSame(0, $event['attempt']);
    }
}
