<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\PreserveGlobalState;
use PHPUnit\Framework\Attributes\RunInSeparateProcess;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/handlers/activity.php: the caller's role, the activity
 * snapshot behind GET /cdcf/v1/activity, the administrators' retry, and the
 * events published for the queue's other jobs.
 */
final class ActivityHandlerTest extends TestCase
{
    private const ADMIN      = 1;
    private const EDITOR     = 3;
    private const BIO_OWNER  = 5;
    private const SUBSCRIBER = 7;
    private const OTHER      = 8;
    private const AUTHOR     = 9;

    private FakeWpdb $wpdb;
    private int $now;
    /** @var array<int, array{type: string, author: int, title: string, group: array<string, int>, round: array}> */
    private array $posts = [];
    /** @var array<int, array<string, mixed>> */
    private array $meta = [];
    private object $conn;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->wpdb = new FakeWpdb();
        $GLOBALS['wpdb'] = $this->wpdb;
        $this->now = time();
        $hour = 3600;
        $this->posts = [
            // The author's article: Italian done, Spanish failed once and
            // waiting for its automatic retry.
            10 => ['type' => 'post', 'author' => self::AUTHOR, 'title' => 'Liturgy and code',
                'group' => ['en' => 10, 'it' => 20, 'es' => 21],
                'round' => ['id' => 'a', 'started_at' => $this->now - 100, 'languages' => ['it' => 'completed', 'es' => 'queued']]],
            // Another author's draft.
            11 => ['type' => 'post', 'author' => self::OTHER, 'title' => 'Someone else’s draft',
                'group' => ['en' => 11, 'it' => 30],
                'round' => ['id' => 'b', 'started_at' => $this->now - 50, 'languages' => ['it' => 'queued']]],
            12 => ['type' => 'page', 'author' => self::ADMIN, 'title' => 'About',
                'group' => ['en' => 12, 'it' => 40],
                'round' => ['id' => 'c', 'started_at' => $this->now - 60, 'languages' => ['it' => 'queued']]],
            // The editor's own bio, and the bio owner's.
            13 => ['type' => 'team_member', 'author' => self::ADMIN, 'title' => 'Editor bio',
                'group' => ['en' => 13, 'it' => 50],
                'round' => ['id' => 'd', 'started_at' => $this->now - 70, 'languages' => ['it' => 'queued']]],
            14 => ['type' => 'team_member', 'author' => self::ADMIN, 'title' => 'Owner bio',
                'group' => ['en' => 14, 'it' => 60],
                'round' => ['id' => 'e', 'started_at' => $this->now - 80, 'languages' => ['it' => 'queued']]],
            // Finished two days ago: left out.
            15 => ['type' => 'post', 'author' => self::AUTHOR, 'title' => 'Old news',
                'group' => ['en' => 15, 'it' => 70],
                'round' => ['id' => 'f', 'started_at' => $this->now - 48 * $hour, 'languages' => ['it' => 'completed']]],
            // Failed for good two days ago: stays until a retry completes.
            16 => ['type' => 'post', 'author' => self::OTHER, 'title' => 'Stuck',
                'group' => ['en' => 16, 'it' => 80],
                'round' => ['id' => 'g', 'started_at' => $this->now - 48 * $hour, 'languages' => ['it' => 'failed']]],
        ];
        $this->meta = [
            20 => ['_cdcf_translation_status' => 'completed', '_cdcf_translation_source' => 10,
                '_cdcf_translation_step' => 3, '_cdcf_translation_steps' => 3, '_cdcf_translation_step_at' => $this->now - 90,
                '_cdcf_translation_attempt' => 1],
            21 => ['_cdcf_translation_status' => 'failed', '_cdcf_translation_source' => 10,
                '_cdcf_translation_step' => 1, '_cdcf_translation_steps' => 4, '_cdcf_translation_step_at' => $this->now - 80,
                '_cdcf_translation_attempt' => 1, '_cdcf_translation_error' => 'OpenAI timed out'],
            30 => ['_cdcf_translation_status' => 'processing', '_cdcf_translation_source' => 11],
            70 => ['_cdcf_translation_status' => 'completed', '_cdcf_translation_source' => 15],
            80 => ['_cdcf_translation_status' => 'failed', '_cdcf_translation_source' => 16,
                '_cdcf_translation_attempt' => 2, '_cdcf_translation_error' => 'Answer was missing a text'],
        ];

        Functions\when('wp_json_encode')->alias('json_encode');
        Functions\when('maybe_unserialize')->alias(
            static fn ($v) => is_string($v) && ($u = @unserialize($v)) !== false ? $u : $v
        );
        Functions\when('wp_date')->alias(static fn (string $f, ?int $t = null) => gmdate($f, $t ?? time()));
        Functions\when('get_post_meta')->alias(fn ($id, $key) => $this->meta[(int) $id][$key] ?? '');
        Functions\when('get_post_type')->alias(fn ($id) => $this->typeOf((int) $id));
        Functions\when('get_post_status')->alias(fn ($id) => $this->typeOf((int) $id) === '' ? false : 'publish');
        Functions\when('get_post_field')->alias(function ($field, $id) {
            $post = $this->posts[(int) $id] ?? null;
            if ($post === null) {
                return '';
            }
            return $field === 'post_author' ? (string) $post['author'] : $post['title'];
        });
        Functions\when('get_permalink')->alias(static fn ($id) => "https://cms.example/?p={$id}");
        Functions\when('pll_get_post_translations')->alias(fn ($id) => $this->groupOf((int) $id));
        Functions\when('pll_get_post')->alias(fn ($id, $lang) => $this->groupOf((int) $id)[$lang] ?? 0);
        Functions\when('pll_get_post_language')->alias(function ($id) {
            foreach ($this->posts as $post) {
                $lang = array_search((int) $id, $post['group'], true);
                if ($lang !== false) {
                    return $lang;
                }
            }
            return '';
        });
        Functions\when('get_users')->alias(
            static fn (array $args) => ($args['meta_key'] ?? '') === 'author_team_member'
                ? [(string) self::EDITOR, (string) self::BIO_OWNER]
                : []
        );
        Functions\when('get_user_meta')->alias(static function ($uid, $key) {
            if ($key !== 'author_team_member') {
                return '';
            }
            return match ((int) $uid) {
                self::EDITOR    => ['13'],
                self::BIO_OWNER => ['14'],
                default         => '',
            };
        });
        Functions\when('user_can')->alias(static function ($uid, $cap) {
            $caps = match ((int) $uid) {
                self::ADMIN  => ['manage_options', 'edit_others_posts', 'edit_posts'],
                self::EDITOR => ['edit_others_posts', 'edit_posts'],
                self::AUTHOR, self::OTHER => ['edit_posts'],
                default      => [],
            };
            return in_array($cap, $caps, true);
        });
        Functions\when('get_posts')->alias(static function (array $args) {
            $authors = [self::AUTHOR => [10, 15], self::OTHER => [11, 16]];
            return array_slice($authors[(int) ($args['author'] ?? 0)] ?? [], 0, 1);
        });

        $this->conn = new class () {
            /** @var list<array<string, mixed>> */
            public array $events = [];

            public function publish(string $channel, string $message): int
            {
                $this->events[] = json_decode($message, true);
                return 1;
            }
        };
        Monkey\Filters\expectApplied('cdcf_activity_redis')->andReturn($this->conn);
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function typeOf(int $id): string
    {
        if (isset($this->posts[$id])) {
            return $this->posts[$id]['type'];
        }
        foreach ($this->posts as $post) {
            if (in_array($id, $post['group'], true)) {
                return $post['type'];
            }
        }
        return '';
    }

    /** @return array<string, int> */
    private function groupOf(int $id): array
    {
        foreach ($this->posts as $post) {
            if (in_array($id, $post['group'], true)) {
                return $post['group'];
            }
        }
        return [];
    }

    /** Script the rounds query: one row per original with a round. */
    private function scriptRounds(): void
    {
        $rows = [];
        foreach ($this->posts as $id => $post) {
            $rows[] = ['post_id' => (string) $id, 'meta_value' => serialize($post['round'])];
        }
        $this->wpdb->results[] = $rows;
    }

    /** @return list<int> */
    private function originalIds(array $snapshot): array
    {
        $ids = array_map(static fn ($i) => $i['original_id'], $snapshot['items']);
        sort($ids);
        return $ids;
    }

    public function test_role_of_an_admin_editor_author_bio_owner_and_subscriber(): void
    {
        $this->assertSame('admin', cdcf_activity_role(self::ADMIN));
        $this->assertSame('editor', cdcf_activity_role(self::EDITOR));
        $this->assertSame('owner', cdcf_activity_role(self::AUTHOR));
        $this->assertSame('owner', cdcf_activity_role(self::BIO_OWNER));
        $this->assertSame('none', cdcf_activity_role(self::SUBSCRIBER));
        $this->assertSame('none', cdcf_activity_role(0));
    }

    public function test_author_snapshot_holds_only_their_articles(): void
    {
        $this->scriptRounds();

        $before   = microtime(true);
        $snapshot = cdcf_activity_snapshot(self::AUTHOR);
        $after    = microtime(true);

        $this->assertSame('owner', $snapshot['role']);
        $this->assertSame(self::AUTHOR, $snapshot['user_id']);
        $this->assertIsFloat($snapshot['generated_at']);
        $this->assertGreaterThanOrEqual($before, $snapshot['generated_at']);
        $this->assertLessThanOrEqual($after, $snapshot['generated_at']);
        $this->assertSame([10], $this->originalIds($snapshot));
        $this->assertSame([], $snapshot['jobs']);
        $json = json_encode($snapshot);
        $this->assertStringNotContainsString('Someone else', $json);
        $this->assertStringNotContainsString('Stuck', $json);

        $item = $snapshot['items'][0];
        $this->assertSame('post', $item['post_type']);
        $this->assertSame('Liturgy and code', $item['title']);
        $this->assertSame('https://cms.example/?p=10', $item['link']);
        $this->assertSame($this->now - 100, $item['round_started_at']);
        $this->assertSame([
            ['lang' => 'it', 'post_id' => 20, 'status' => 'completed', 'step' => 3, 'steps' => 3,
                'step_at' => $this->now - 90, 'attempt' => 1, 'error' => ''],
            // Failed, but the round still has it queued: a retry is pending.
            // The error text is for administrators only.
            ['lang' => 'es', 'post_id' => 21, 'status' => 'retrying', 'step' => 1, 'steps' => 4,
                'step_at' => $this->now - 80, 'attempt' => 1, 'error' => ''],
        ], $item['languages']);
        $this->assertStringNotContainsString('OpenAI timed out', $json);
    }

    public function test_events_are_followed_like_articles(): void
    {
        $this->posts[90] = ['type' => 'event', 'author' => self::AUTHOR, 'title' => 'Hackathon',
            'group' => ['it' => 90, 'en' => 91],
            'round' => ['id' => 'h', 'started_at' => $this->now - 30, 'languages' => ['en' => 'queued']]];
        foreach ([[self::AUTHOR, true], [self::EDITOR, true], [self::OTHER, false], [self::BIO_OWNER, false]] as [$user, $sees]) {
            $this->scriptRounds();
            $this->assertSame($sees, in_array(90, $this->originalIds(cdcf_activity_snapshot($user)), true), "user $user");
        }
    }

    public function test_the_author_of_an_event_alone_is_an_owner(): void
    {
        Functions\when('get_posts')->alias(static fn (array $args): array =>
            in_array('event', (array) $args['post_type'], true) && $args['author'] === self::SUBSCRIBER ? [90] : []);

        $this->assertSame('owner', cdcf_activity_role(self::SUBSCRIBER));
    }

    public function test_bio_owner_snapshot_holds_only_their_bio(): void
    {
        $this->scriptRounds();

        $snapshot = cdcf_activity_snapshot(self::BIO_OWNER);

        $this->assertSame('owner', $snapshot['role']);
        $this->assertSame([14], $this->originalIds($snapshot));
    }

    public function test_editor_snapshot_holds_every_article_and_no_jobs(): void
    {
        $this->scriptRounds();
        // Were the jobs table read, it would answer this.
        $this->wpdb->results[] = [['job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'status' => 'completed',
            'created_at' => '2026-12-18 10:00:00', 'updated_at' => '2026-12-18 10:00:05']];

        $snapshot = cdcf_activity_snapshot(self::EDITOR);

        $this->assertSame('editor', $snapshot['role']);
        // Every article (finished old one aside), and the editor's own bio;
        // not the page nor someone else's bio.
        $this->assertSame([10, 11, 13, 16], $this->originalIds($snapshot));
        $this->assertSame([], $snapshot['jobs']);
        $this->assertCount(1, $this->wpdb->queries);
    }

    public function test_admin_snapshot_lists_jobs_without_payload(): void
    {
        $this->scriptRounds();
        $this->wpdb->results[] = [
            ['job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'status' => 'completed',
                'created_at' => '2026-12-18 10:00:00', 'updated_at' => '2026-12-18 10:00:05'],
        ];

        $snapshot = cdcf_activity_snapshot(self::ADMIN);

        $this->assertSame('admin', $snapshot['role']);
        $this->assertSame([10, 11, 12, 13, 14, 16], $this->originalIds($snapshot));
        // Newest round first.
        $this->assertSame(11, $snapshot['items'][0]['original_id']);
        $this->assertSame([[
            'job_id'     => 'j1',
            'job_type'   => 'cdcf_review_email',
            'status'     => 'completed',
            'created_at' => strtotime('2026-12-18 10:00:00 UTC'),
            'updated_at' => strtotime('2026-12-18 10:00:05 UTC'),
        ]], $snapshot['jobs']);

        $sql = $this->wpdb->queries[1];
        $this->assertStringContainsString('wp_redis_queue_jobs', $sql);
        $this->assertStringContainsString("job_type <> 'cdcf_translation'", $sql);
        $this->assertStringContainsString('updated_at >=', $sql);
        $this->assertDoesNotMatchRegularExpression('/payload|result|\*/', $sql);
    }

    public function test_job_times_of_finished_jobs_are_read_in_site_time(): void
    {
        // redis-queue 2.0.1 writes created_at and the queued/processing
        // updated_at with date() (UTC), but a completed or failed job's
        // updated_at with current_time('mysql') (site time).
        Functions\when('wp_timezone')->justReturn(new DateTimeZone('Europe/Rome'));
        $this->scriptRounds();
        $this->wpdb->results[] = [
            ['job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'status' => 'completed',
                'created_at' => '2026-12-18 10:00:00', 'updated_at' => '2026-12-18 11:00:05'],
            ['job_id' => 'j2', 'job_type' => 'cdcf_review_email', 'status' => 'failed',
                'created_at' => '2026-12-18 10:00:00', 'updated_at' => '2026-12-18 11:00:06'],
            ['job_id' => 'j3', 'job_type' => 'cdcf_review_email', 'status' => 'processing',
                'created_at' => '2026-12-18 10:00:00', 'updated_at' => '2026-12-18 10:00:07'],
        ];

        $jobs = cdcf_activity_snapshot(self::ADMIN)['jobs'];

        $utc = static fn (string $t): int => (new DateTimeImmutable($t, new DateTimeZone('UTC')))->getTimestamp();
        $this->assertSame($utc('2026-12-18 10:00:00'), $jobs[0]['created_at']);
        $this->assertSame($utc('2026-12-18 10:00:05'), $jobs[0]['updated_at']);
        $this->assertSame($utc('2026-12-18 10:00:06'), $jobs[1]['updated_at']);
        $this->assertSame($utc('2026-12-18 10:00:07'), $jobs[2]['updated_at']);
    }

    public function test_subscriber_snapshot_is_empty(): void
    {
        $snapshot = cdcf_activity_snapshot(self::SUBSCRIBER);

        $this->assertIsFloat($snapshot['generated_at']);
        unset($snapshot['generated_at']);
        $this->assertSame(['role' => 'none', 'user_id' => self::SUBSCRIBER, 'items' => [], 'jobs' => []], $snapshot);
        $this->assertSame([], $this->wpdb->queries);
    }

    public function test_finished_round_older_than_a_day_is_left_out_but_a_failure_stays(): void
    {
        $this->scriptRounds();
        $this->wpdb->results[] = [];

        $snapshot = cdcf_activity_snapshot(self::ADMIN);

        $ids = $this->originalIds($snapshot);
        $this->assertNotContains(15, $ids);
        $this->assertContains(16, $ids);
        $stuck = array_values(array_filter($snapshot['items'], static fn ($i) => $i['original_id'] === 16))[0];
        $this->assertSame('failed', $stuck['languages'][0]['status']);
        $this->assertSame(2, $stuck['languages'][0]['attempt']);
        $this->assertSame('Answer was missing a text', $stuck['languages'][0]['error']);
    }

    public function test_round_that_finished_lately_stays_for_a_day_from_when_it_finished(): void
    {
        // Queued two days ago, completed an hour ago (after a Retry).
        $this->posts[19] = ['type' => 'post', 'author' => self::OTHER, 'title' => 'Late',
            'group' => ['en' => 19, 'it' => 93],
            'round' => ['id' => 'j', 'started_at' => $this->now - 48 * 3600,
                'finished_at' => $this->now - 3600, 'languages' => ['it' => 'completed']]];
        $this->meta[93] = ['_cdcf_translation_status' => 'completed', '_cdcf_translation_source' => 19];
        $this->scriptRounds();
        $this->wpdb->results[] = [];

        $snapshot = cdcf_activity_snapshot(self::ADMIN);

        $this->assertContains(19, $this->originalIds($snapshot));
        $this->assertNotContains(15, $this->originalIds($snapshot));
    }

    public function test_unfinished_round_older_than_a_day_stays_until_it_completes(): void
    {
        $twoDays = $this->now - 48 * 3600;
        // An old failure an administrator retried: back to queued in the
        // same round, which keeps its old start.
        $this->posts[17] = ['type' => 'post', 'author' => self::OTHER, 'title' => 'Retried',
            'group' => ['en' => 17, 'it' => 90],
            'round' => ['id' => 'h', 'started_at' => $twoDays, 'languages' => ['it' => 'queued']]];
        $this->meta[90] = ['_cdcf_translation_status' => 'enqueued', '_cdcf_translation_source' => 17];
        // A translation whose worker died: still processing two days on.
        $this->posts[18] = ['type' => 'post', 'author' => self::OTHER, 'title' => 'Orphaned',
            'group' => ['en' => 18, 'it' => 91, 'es' => 92],
            'round' => ['id' => 'i', 'started_at' => $twoDays, 'languages' => ['it' => 'completed', 'es' => 'queued']]];
        $this->meta[91] = ['_cdcf_translation_status' => 'completed', '_cdcf_translation_source' => 18];
        $this->meta[92] = ['_cdcf_translation_status' => 'processing', '_cdcf_translation_source' => 18];
        $this->scriptRounds();
        $this->wpdb->results[] = [];

        $snapshot = cdcf_activity_snapshot(self::ADMIN);

        $ids = $this->originalIds($snapshot);
        $this->assertContains(17, $ids);
        $this->assertContains(18, $ids);
        // Every language completed two days ago: left out.
        $this->assertNotContains(15, $ids);
        $retried = array_values(array_filter($snapshot['items'], static fn ($i) => $i['original_id'] === 17))[0];
        $this->assertSame('enqueued', $retried['languages'][0]['status']);
    }

    public function test_a_language_whose_translation_is_gone_is_left_out(): void
    {
        $twoDays = $this->now - 48 * 3600;
        // Spanish was deleted while queued: an old round that is otherwise
        // complete is no longer listed, and a recent one no longer shows it.
        $this->posts[17] = ['type' => 'post', 'author' => self::OTHER, 'title' => 'Spanish deleted',
            'group' => ['en' => 17, 'it' => 90],
            'round' => ['id' => 'h', 'started_at' => $twoDays, 'languages' => ['it' => 'completed', 'es' => 'queued']]];
        $this->meta[90] = ['_cdcf_translation_status' => 'completed', '_cdcf_translation_source' => 17];
        $this->posts[18] = ['type' => 'post', 'author' => self::OTHER, 'title' => 'Recent',
            'group' => ['en' => 18, 'it' => 91],
            'round' => ['id' => 'i', 'started_at' => $this->now - 30, 'languages' => ['it' => 'queued', 'es' => 'queued']]];
        $this->meta[91] = ['_cdcf_translation_status' => 'processing', '_cdcf_translation_source' => 18];
        // Every language gone: nothing to show.
        $this->posts[19] = ['type' => 'post', 'author' => self::OTHER, 'title' => 'All gone',
            'group' => ['en' => 19],
            'round' => ['id' => 'j', 'started_at' => $this->now - 30, 'languages' => ['it' => 'queued']]];
        $this->scriptRounds();
        $this->wpdb->results[] = [];

        $snapshot = cdcf_activity_snapshot(self::ADMIN);

        $ids = $this->originalIds($snapshot);
        $this->assertNotContains(17, $ids);
        $this->assertNotContains(19, $ids);
        $recent = array_values(array_filter($snapshot['items'], static fn ($i) => $i['original_id'] === 18))[0];
        $this->assertSame(['it'], array_column($recent['languages'], 'lang'));
    }

    public function test_snapshot_route_answers_for_the_caller(): void
    {
        Functions\when('get_current_user_id')->justReturn(self::SUBSCRIBER);

        $response = cdcf_rest_activity(new WP_REST_Request());

        $this->assertSame('none', $response->get_data()['role']);
    }

    public function test_retry_requires_admin_and_requeues_the_language(): void
    {
        Functions\when('current_user_can')->alias(static fn ($cap) => false);
        $this->assertFalse(cdcf_rest_activity_retry_permission());
        Functions\when('current_user_can')->alias(static fn ($cap) => $cap === 'manage_options');
        $this->assertTrue(cdcf_rest_activity_retry_permission());

        Functions\when('get_post')->alias(fn ($id) => $this->typeOf((int) $id) === '' ? null : (object) ['ID' => (int) $id]);
        // The source is an original: no `translated_from` on it or its group.
        Functions\when('get_field')->justReturn('');
        Functions\expect('cdcf_enqueue_translation')->once()->with(21, 10, 'es')->andReturn('redis');

        $request = new WP_REST_Request();
        $request->set_param('post_id', 21);
        $response = cdcf_rest_activity_retry($request);

        $this->assertSame(['post_id' => 21, 'queued' => 'es'], $response->get_data());
    }

    public function test_retry_of_a_target_now_under_another_original_than_shown_conflicts(): void
    {
        Functions\when('get_post')->alias(fn ($id) => $this->typeOf((int) $id) === '' ? null : (object) ['ID' => (int) $id]);
        Functions\when('get_field')->justReturn('');
        Functions\expect('cdcf_enqueue_translation')->never();

        // The panel showed it under 15; it has since become 10's translation.
        $request = new WP_REST_Request();
        $request->set_param('post_id', 21);
        $request->set_param('original_id', 15);
        $response = cdcf_rest_activity_retry($request);

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('moved', $response->get_error_code());
        $this->assertSame(409, $response->get_error_data()['status']);
    }

    /**
     * Without the queue plugin: separate process, so that no earlier test
     * has declared cdcf_enqueue_translation().
     */
    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_retry_without_the_queue_plugin_records_what_the_plugin_would(): void
    {
        Functions\when('get_post')->alias(fn ($id) => $this->typeOf((int) $id) === '' ? null : (object) ['ID' => (int) $id]);
        Functions\when('get_field')->justReturn('');
        Functions\expect('wp_schedule_single_event')->once()
            ->with(Mockery::type('int'), 'cdcf_async_translate', [21, 10, 'es'])->andReturn(true);
        Functions\expect('spawn_cron')->once();
        // Source, queued status and round, as the plugin's listener records them.
        Functions\expect('cdcf_activity_on_enqueued')->once()->with(21, 10, 'es');

        $request = new WP_REST_Request();
        $request->set_param('post_id', 21);
        $response = cdcf_rest_activity_retry($request);

        $this->assertSame(['post_id' => 21, 'queued' => 'es'], $response->get_data());
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_retry_without_the_queue_plugin_fails_when_cron_refuses_the_event(): void
    {
        Patchwork\redefine('error_log', static fn(string $msg): bool => true);
        Functions\when('get_post')->alias(fn ($id) => $this->typeOf((int) $id) === '' ? null : (object) ['ID' => (int) $id]);
        Functions\when('get_field')->justReturn('');
        Functions\when('wp_schedule_single_event')->justReturn(false);
        Functions\when('wp_next_scheduled')->justReturn(false);
        Functions\expect('spawn_cron')->never();
        // Recorded before scheduling, then undone.
        Functions\expect('cdcf_activity_on_enqueued')->once();
        Functions\expect('cdcf_activity_on_enqueue_failed')->once();

        $request = new WP_REST_Request();
        $request->set_param('post_id', 21);
        $result = cdcf_rest_activity_retry($request);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame(503, $result->get_error_data()['status']);
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_retry_without_the_queue_plugin_accepts_the_same_event_already_waiting(): void
    {
        Functions\when('get_post')->alias(fn ($id) => $this->typeOf((int) $id) === '' ? null : (object) ['ID' => (int) $id]);
        Functions\when('get_field')->justReturn('');
        // WP-Cron refuses a duplicate of an event due within ten minutes.
        Functions\when('wp_schedule_single_event')->justReturn(false);
        Functions\when('wp_next_scheduled')->justReturn(time());
        Functions\when('spawn_cron')->justReturn(null);
        Functions\expect('cdcf_activity_on_enqueued')->once();

        $request = new WP_REST_Request();
        $request->set_param('post_id', 21);
        $response = cdcf_rest_activity_retry($request);

        $this->assertSame(['post_id' => 21, 'queued' => 'es'], $response->get_data());
    }

    public function test_retry_of_a_target_that_left_its_original_conflicts(): void
    {
        Functions\when('get_post')->alias(fn ($id) => (object) ['ID' => (int) $id]);
        Functions\when('get_field')->justReturn('');
        // Post 21 still names 10 as its source, but 10's Spanish is now 22.
        $this->posts[10]['group']['es'] = 22;
        $this->meta[22] = ['_cdcf_translation_source' => 10];
        Functions\when('pll_get_post_language')->justReturn('es');
        Functions\expect('cdcf_enqueue_translation')->never();

        $request = new WP_REST_Request();
        $request->set_param('post_id', 21);
        $result = cdcf_rest_activity_retry($request);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('not_a_translation', $result->get_error_code());
        $this->assertSame(409, $result->get_error_data()['status']);
    }

    public function test_retry_answers_503_when_the_queue_plugin_could_not_queue_it(): void
    {
        Functions\when('get_post')->alias(fn ($id) => $this->typeOf((int) $id) === '' ? null : (object) ['ID' => (int) $id]);
        Functions\when('get_field')->justReturn('');
        Functions\expect('cdcf_enqueue_translation')->once()->andReturn('');

        $request = new WP_REST_Request();
        $request->set_param('post_id', 21);
        $result = cdcf_rest_activity_retry($request);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame(503, $result->get_error_data()['status']);
    }

    public function test_retry_of_an_unknown_post_is_not_found(): void
    {
        Functions\when('get_post')->justReturn(null);
        Functions\expect('cdcf_enqueue_translation')->never();

        $request = new WP_REST_Request();
        $request->set_param('post_id', 999);
        $result = cdcf_rest_activity_retry($request);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame(404, $result->get_error_data()['status']);
    }

    public function test_retry_of_a_post_that_is_no_translation_target_conflicts(): void
    {
        Functions\when('get_post')->alias(fn ($id) => (object) ['ID' => (int) $id]);
        Functions\expect('cdcf_enqueue_translation')->never();

        $request = new WP_REST_Request();
        $request->set_param('post_id', 10);
        $result = cdcf_rest_activity_retry($request);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame(409, $result->get_error_data()['status']);
    }

    public function test_retry_from_a_source_that_is_not_the_original_conflicts(): void
    {
        Functions\when('get_post')->alias(fn ($id) => (object) ['ID' => (int) $id]);
        Functions\when('cdcf_refuse_unless_original')->justReturn(
            new WP_Error('not_the_original', 'Only the original of an article can be translated.', ['status' => 409])
        );
        Functions\expect('cdcf_enqueue_translation')->never();

        $request = new WP_REST_Request();
        $request->set_param('post_id', 21);
        $result = cdcf_rest_activity_retry($request);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('not_the_original', $result->get_error_code());
        $this->assertSame(409, $result->get_error_data()['status']);
    }

    public function test_job_events_skip_translation_jobs(): void
    {
        $job = static fn (string $type) => new class ($type) {
            public function __construct(private string $type)
            {
            }

            public function get_job_type(): string
            {
                return $this->type;
            }
        };

        cdcf_activity_on_job_enqueued('t1', $job('cdcf_translation'));
        cdcf_activity_on_job_dequeued(['job_id' => 't1', 'job_type' => 'cdcf_translation', 'payload' => ['post_id' => 1]]);
        $this->wpdb->results[] = 'cdcf_translation';
        cdcf_activity_on_job_completed('t1', null);
        $this->assertSame([], $this->conn->events);

        cdcf_activity_on_job_enqueued('j1', $job('cdcf_review_email'));
        cdcf_activity_on_job_dequeued(['job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'payload' => ['to' => 'a@example.org']]);
        $this->wpdb->results[] = 'cdcf_review_email';
        cdcf_activity_on_job_completed('j1', null);
        cdcf_activity_on_job_retried('j1', $job('cdcf_review_email'), 1, 30);
        $this->wpdb->results[] = 'cdcf_review_email';
        cdcf_activity_on_job_permanently_failed('j1', null);

        $events = array_map(static function ($e) {
            unset($e['at']);
            return $e;
        }, $this->conn->events);
        $this->assertSame([
            ['type' => 'job', 'job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'status' => 'queued'],
            ['type' => 'job', 'job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'status' => 'processing'],
            ['type' => 'job', 'job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'status' => 'completed'],
            ['type' => 'job', 'job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'status' => 'retried'],
            ['type' => 'job', 'job_id' => 'j1', 'job_type' => 'cdcf_review_email', 'status' => 'failed'],
        ], $events);
        $this->assertStringNotContainsString('example.org', json_encode($this->conn->events));
        // The job type is read alone, never the payload or result.
        foreach ($this->wpdb->queries as $sql) {
            $this->assertDoesNotMatchRegularExpression('/payload|result|\*/', $sql);
        }
    }

    public function test_a_retried_job_is_published_as_retried(): void
    {
        $job = new class () {
            public function get_job_type(): string
            {
                return 'cdcf_review_email';
            }
        };

        // redis-queue 2.0.1 retry_job(): the copy is enqueued under a new id,
        // then the old id is reported retried.
        cdcf_activity_on_job_enqueued('new', $job);
        cdcf_activity_on_job_retried('old', $job, 1, 30);

        $events = array_map(static fn ($e) => [$e['job_id'], $e['status']], $this->conn->events);
        // The old id ends; only the new one stays active.
        $this->assertSame([['new', 'queued'], ['old', 'retried']], $events);
    }

    public function test_job_listener_swallows_its_own_errors(): void
    {
        $bad = new class () {
            public function get_job_type(): string
            {
                throw new RuntimeException('boom');
            }
        };

        $log = ini_set('error_log', '/dev/null');
        try {
            cdcf_activity_on_job_enqueued('j2', $bad);
        } finally {
            ini_set('error_log', (string) $log);
        }

        $this->assertSame([], $this->conn->events);
    }
}
