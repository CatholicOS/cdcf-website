<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/activity/rounds.php: translation rounds on the
 * original, and the bell notices written when a language fails for good or
 * every language of a round has completed.
 */
final class TranslationRoundsTest extends TestCase
{
    private const ORIGINAL = 10;
    private const TARGETS  = ['it' => 20, 'es' => 21, 'fr' => 22, 'pt' => 23, 'de' => 24];

    private FakeWpdb $wpdb;
    /** @var array<int, array<string, mixed>> */
    private array $meta = [];
    private string $postType = 'post';
    private int $author = 9;
    /** @var list<int> */
    private array $admins = [1];
    /** @var list<int> */
    private array $editors = [3];
    private object $conn;
    /** @var array<string, int> The original's Polylang group. */
    private array $group = [];
    /** @var array<int, string> post_status by id; publish when absent. */
    private array $postStatus = [];

    /** @var (callable(): void)|null */
    private $raceOnce = null;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->wpdb = new FakeWpdb();
        $GLOBALS['wpdb'] = $this->wpdb;
        $this->meta = [];
        $this->group = ['en' => self::ORIGINAL] + self::TARGETS;
        $this->postStatus = [];
        Functions\when('get_post_status')->alias(fn ($id) => $this->postStatus[(int) $id] ?? 'publish');
        foreach (self::TARGETS as $id) {
            $this->meta[$id]['_cdcf_translation_source'] = self::ORIGINAL;
        }

        Functions\when('wp_json_encode')->alias('json_encode');
        Functions\when('wp_cache_delete')->justReturn(true);
        Functions\when('get_post_meta')->alias(fn ($id, $key) => $this->meta[$id][$key] ?? '');
        Functions\when('update_post_meta')->alias(function ($id, $key, $value, $prev = '') {
            if ($key === '_cdcf_translation_round' && $this->raceOnce !== null) {
                // Another process changes the round between read and write.
                ($this->raceOnce)();
                $this->raceOnce = null;
            }
            if ($prev !== '' && ($this->meta[$id][$key] ?? '') !== $prev) {
                return false;
            }
            $this->meta[$id][$key] = $value;
            return true;
        });
        Functions\when('add_post_meta')->alias(function ($id, $key, $value) {
            if (isset($this->meta[$id][$key])) {
                return false;
            }
            $this->meta[$id][$key] = $value;
            return true;
        });
        Functions\when('get_post_type')->alias(fn () => $this->postType);
        Functions\when('get_post_field')->alias(
            fn ($field, $id) => $field === 'post_author' ? (string) $this->author : 'Liturgy and code'
        );
        Functions\when('get_permalink')->justReturn('https://cms.example/liturgy-and-code/');
        Functions\when('pll_get_post_language')->alias(
            fn ($id) => array_search((int) $id, self::TARGETS, true) ?: 'en'
        );
        Functions\when('pll_languages_list')->justReturn(['en', 'it', 'es', 'fr', 'pt', 'de']);
        Functions\when('pll_get_post_translations')->alias(fn () => $this->group);
        Functions\when('get_users')->alias(function (array $args) {
            return match ($args['capability'] ?? '') {
                'manage_options'    => $this->admins,
                'edit_others_posts' => array_merge($this->admins, $this->editors),
                default             => [],
            };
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

    private function queue(string ...$langs): void
    {
        foreach ($langs as $lang) {
            $this->meta[self::TARGETS[$lang]]['_cdcf_translation_status'] = 'enqueued';
            cdcf_translation_round_join(self::ORIGINAL, $lang);
        }
    }

    /** Languages translated in an earlier, finished round. */
    private function translatedBefore(string ...$langs): void
    {
        foreach ($langs as $lang) {
            $this->meta[self::TARGETS[$lang]]['_cdcf_translation_status'] = 'completed';
        }
    }

    private function complete(string $lang): void
    {
        // The status setter writes the meta before announcing the change.
        $this->meta[self::TARGETS[$lang]]['_cdcf_translation_status'] = 'completed';
        cdcf_translation_round_on_status_changed(self::TARGETS[$lang], 'completed');
    }

    /** @return list<array{user_id:int, kind:string, post_id:int, data:array}> */
    private function notices(): array
    {
        return array_map(static fn ($i) => [
            'user_id' => (int) $i['data']['user_id'],
            'kind'    => (string) $i['data']['kind'],
            'post_id' => (int) $i['data']['post_id'],
            'data'    => json_decode((string) $i['data']['data'], true),
        ], $this->wpdb->inserts);
    }

    /** @return list<array<string, mixed>> */
    private function noticeEvents(): array
    {
        return array_values(array_filter($this->conn->events, static fn ($e) => ($e['type'] ?? '') === 'notice'));
    }

    public function test_success_notice_once_all_languages_complete(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $this->assertSame([], $this->notices());

        $this->complete('de');

        $notices = $this->notices();
        $this->assertSame([1, 3, 9], array_column($notices, 'user_id'));
        $this->assertSame('translation_complete', $notices[0]['kind']);
        $this->assertSame(self::ORIGINAL, $notices[0]['post_id']);
        $this->assertSame('Liturgy and code', $notices[0]['data']['title']);
        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], $notices[0]['data']['languages']);
        $this->assertSame('https://cms.example/liturgy-and-code/', $notices[0]['data']['link']);
        $this->assertSame('post', $notices[0]['data']['post_type']);

        $events = $this->noticeEvents();
        $this->assertCount(1, $events);
        $this->assertSame('translation_complete', $events[0]['kind']);
        $this->assertSame(self::ORIGINAL, $events[0]['post_id']);
        $this->assertSame('post', $events[0]['post_type']);
        $this->assertSame([1, 3, 9], $events[0]['recipient_ids']);

        // The same completion announced again writes nothing more.
        $this->complete('de');
        $this->assertCount(3, $this->notices());
        $this->assertStringContainsString("GET_LOCK('cdcf_round_10', 10)", implode("\n", $this->wpdb->queries));
    }

    public function test_failure_notice_on_giving_up_only(): void
    {
        $this->queue('it', 'de');
        // An attempt that fails and will be retried only changes the status.
        cdcf_translation_round_on_status_changed(self::TARGETS['de'], 'failed');
        $this->assertSame([], $this->notices());

        cdcf_translation_round_on_gave_up(self::TARGETS['de'], 'de');

        $notices = $this->notices();
        $this->assertSame([1, 9], array_column($notices, 'user_id'));
        $this->assertSame('translation_failed', $notices[0]['kind']);
        $this->assertSame(self::ORIGINAL, $notices[0]['post_id']);
        $this->assertSame('de', $notices[0]['data']['lang']);
        // The worker's diagnostic stays on the post's own status, not in the notice.
        $this->assertArrayNotHasKey('error', $notices[0]['data']);
        $this->assertSame('Liturgy and code', $notices[0]['data']['title']);
        $this->assertSame('failed', $this->meta[self::ORIGINAL]['_cdcf_translation_round']['languages']['de']);
        $this->assertSame([1, 9], $this->noticeEvents()[0]['recipient_ids']);
        // The website settles only this language, not the others retrying.
        $this->assertSame('de', $this->noticeEvents()[0]['lang']);

        // A broken payload names no post: ignored.
        cdcf_translation_round_on_gave_up(0, 'de');
        $this->assertCount(2, $this->notices());
    }

    public function test_round_with_a_failure_completes_after_a_retry(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        cdcf_translation_round_on_gave_up(self::TARGETS['de'], 'de');
        $this->wpdb->inserts = [];

        // The administrator's Retry queues de again: it rejoins the open round.
        $this->queue('de');
        $this->complete('de');

        $notices = $this->notices();
        $this->assertSame(['translation_complete'], array_values(array_unique(array_column($notices, 'kind'))));
        $this->assertSame([1, 3, 9], array_column($notices, 'user_id'));
        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], $notices[0]['data']['languages']);
    }

    public function test_retry_after_a_finished_round_is_a_round_of_one(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $firstRound = $this->meta[self::ORIGINAL]['_cdcf_translation_round']['id'];
        $this->wpdb->inserts = [];
        $this->conn->events  = [];

        $this->queue('de');
        $round = $this->meta[self::ORIGINAL]['_cdcf_translation_round'];
        $this->assertNotSame($firstRound, $round['id']);
        $this->assertSame(['de' => 'queued'], $round['languages']);

        $this->complete('de');

        $this->assertSame([], $this->notices());
        $this->assertSame([], $this->noticeEvents());
    }

    public function test_two_lone_retries_after_an_announced_round_send_nothing(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->inserts = [];
        $this->conn->events  = [];

        $this->queue('de');
        $this->complete('de');
        $this->queue('de');
        $this->complete('de');

        $this->assertSame([], $this->notices());
        $this->assertSame([], $this->noticeEvents());
    }

    public function test_success_after_a_failure_of_a_lone_retranslation_is_announced(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->inserts = [];
        $this->conn->events  = [];

        // German translated again alone, and its last attempt fails.
        $this->queue('de');
        $this->meta[self::TARGETS['de']]['_cdcf_translation_status'] = 'failed';
        cdcf_translation_round_on_gave_up(self::TARGETS['de'], 'de');
        $this->assertSame(['translation_failed', 'translation_failed'], array_column($this->notices(), 'kind'));
        $this->wpdb->inserts = [];
        $this->conn->events  = [];

        // The failure was reported: the Retry that succeeds is news.
        $this->queue('de');
        $this->complete('de');

        $this->assertSame(['translation_complete'], array_values(array_unique(array_column($this->notices(), 'kind'))));
        $this->assertCount(1, $this->noticeEvents());
    }

    public function test_success_after_a_refused_lone_retranslation_is_announced(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->inserts = [];
        $this->conn->events  = [];

        // German translated again alone, and the queue refuses the job.
        Functions\when('cdcf_translation_status_set_failed')->alias(function ($id): void {
            $this->meta[(int) $id]['_cdcf_translation_status'] = 'failed';
        });
        $this->queue('de');
        cdcf_activity_on_enqueue_failed(self::TARGETS['de'], self::ORIGINAL, 'de');
        $this->assertSame('failed', $this->meta[self::ORIGINAL]['_cdcf_translation_round']['languages']['de']);

        // It is shown as failed: the Retry that succeeds is news.
        $this->queue('de');
        $this->complete('de');

        $this->assertSame(['translation_complete'], array_values(array_unique(array_column($this->notices(), 'kind'))));
        $this->assertCount(1, $this->noticeEvents());
    }

    public function test_recording_a_failure_writes_the_round_once(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->queue('de');
        $writes = 0;
        Functions\when('update_post_meta')->alias(function ($id, $key, $value) use (&$writes) {
            if ($key === '_cdcf_translation_round') {
                $writes++;
            }
            $this->meta[$id][$key] = $value;
            return true;
        });

        // One read and one write, so that a writer between them, should the
        // lock be lost, has less to undo.
        cdcf_translation_round_settle_failed(self::ORIGINAL, 'de');

        $this->assertSame(1, $writes);
        $round = $this->meta[self::ORIGINAL]['_cdcf_translation_round'];
        $this->assertSame('failed', $round['languages']['de']);
        $this->assertNotContains('de', $round['repeats']);
    }

    public function test_a_failure_from_an_earlier_round_still_clears_its_language_from_repeats(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->queue('it');

        // A German job of the earlier round gives up after the Italian round began.
        cdcf_translation_round_settle_failed(self::ORIGINAL, 'de');

        $round = $this->meta[self::ORIGINAL]['_cdcf_translation_round'];
        $this->assertSame(['it' => 'queued'], $round['languages']);
        $this->assertNotContains('de', $round['repeats']);
    }

    public function test_a_change_made_between_read_and_write_is_kept(): void
    {
        $this->queue('it', 'es');
        $this->raceOnce = function (): void {
            // Italian completes in another process, without the lock.
            $this->meta[self::ORIGINAL]['_cdcf_translation_round']['languages']['it'] = 'completed';
        };

        cdcf_translation_round_settle_failed(self::ORIGINAL, 'es');

        $this->assertSame(
            ['it' => 'completed', 'es' => 'failed'],
            $this->meta[self::ORIGINAL]['_cdcf_translation_round']['languages']
        );
    }

    public function test_the_round_keeps_the_time_it_finished(): void
    {
        $this->queue('it', 'es');
        $this->complete('it');
        $this->assertArrayNotHasKey('finished_at', $this->meta[self::ORIGINAL]['_cdcf_translation_round']);

        $before = time();
        $this->complete('es');

        $this->assertGreaterThanOrEqual($before, $this->meta[self::ORIGINAL]['_cdcf_translation_round']['finished_at']);
    }

    public function test_the_announcement_marks_only_the_round_that_produced_it(): void
    {
        $this->queue('it');
        $this->complete('it');
        $finished = $this->meta[self::ORIGINAL]['_cdcf_translation_round']['id'];
        // A new round starts before the first is marked announced.
        $this->queue('es');

        cdcf_translation_round_mark_announced(self::ORIGINAL, $finished);

        $this->assertArrayNotHasKey('announced', $this->meta[self::ORIGINAL]['_cdcf_translation_round']);
    }

    public function test_a_success_notice_that_was_not_stored_is_sent_by_the_next_retry(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->failInsert = true;
        $this->complete('de');
        $this->assertArrayNotHasKey('announced', $this->meta[self::ORIGINAL]['_cdcf_translation_round']);

        $this->wpdb->failInsert = false;
        $this->queue('de');
        $this->complete('de');

        $this->assertCount(3, $this->notices());
    }

    public function test_lone_retries_of_different_languages_after_an_announced_round_send_nothing(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->inserts = [];
        $this->conn->events  = [];

        $this->queue('de');
        $this->complete('de');
        $this->queue('it');
        $this->complete('it');

        $this->assertSame([], $this->notices());
        $this->assertSame([], $this->noticeEvents());
    }

    public function test_translating_everything_again_after_a_finished_round_notifies_again(): void
    {
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->inserts = [];

        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }

        $this->assertCount(3, $this->notices());
    }

    public function test_no_success_notice_while_another_language_is_missing(): void
    {
        unset($this->group['pt']);
        $this->translatedBefore('it', 'es', 'fr');
        $this->queue('de');
        $this->complete('de');

        $this->assertSame([], $this->notices());
        $this->assertSame([], $this->noticeEvents());
    }

    public function test_no_success_notice_while_another_language_is_not_completed(): void
    {
        $this->translatedBefore('it', 'es', 'fr');
        $this->meta[self::TARGETS['pt']]['_cdcf_translation_status'] = 'failed';
        $this->queue('de');
        $this->complete('de');

        $this->assertSame([], $this->notices());
    }

    public function test_a_published_translation_without_status_counts_as_done(): void
    {
        // pt predates the status meta: no _cdcf_translation_status at all.
        $this->translatedBefore('it', 'es', 'fr');
        $this->queue('de');
        $this->complete('de');

        $this->assertSame([1, 3, 9], array_column($this->notices(), 'user_id'));
    }

    public function test_lone_retry_after_an_unannounced_round_can_announce(): void
    {
        // pt predates the status meta and is still a draft: de's round ends unannounced.
        $this->translatedBefore('it', 'es', 'fr');
        $this->postStatus[self::TARGETS['pt']] = 'draft';
        $this->queue('de');
        $this->complete('de');
        $this->assertSame([], $this->notices());

        // pt is published; a retry of de now completes every language.
        $this->postStatus[self::TARGETS['pt']] = 'publish';
        $this->queue('de');
        $this->complete('de');

        $this->assertSame([1, 3, 9], array_column($this->notices(), 'user_id'));
        $this->assertCount(1, $this->noticeEvents());
        $this->assertTrue($this->meta[self::ORIGINAL]['_cdcf_translation_round']['announced']);
    }

    public function test_an_unpublished_translation_without_status_does_not_count(): void
    {
        $this->translatedBefore('it', 'es', 'fr');
        $this->postStatus[self::TARGETS['pt']] = 'draft';
        $this->queue('de');
        $this->complete('de');

        $this->assertSame([], $this->notices());
    }

    public function test_early_completion_before_others_join_sends_one_notice(): void
    {
        // Only the Italian translation exists yet.
        $this->group = ['en' => self::ORIGINAL, 'it' => self::TARGETS['it']];
        $this->queue('it');
        $this->complete('it');
        $this->assertSame([], $this->notices());

        $this->group = ['en' => self::ORIGINAL] + self::TARGETS;
        $this->queue('es', 'fr', 'pt', 'de');
        foreach (['es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }

        $notices = $this->notices();
        $this->assertSame([1, 3, 9], array_column($notices, 'user_id'));
        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], $notices[0]['data']['languages']);
        $this->assertCount(1, $this->noticeEvents());
    }

    public function test_admin_who_is_the_author_is_notified_once(): void
    {
        $this->author = 1;
        $this->translatedBefore('it', 'es', 'fr', 'pt');
        $this->queue('de');
        $this->complete('de');
        cdcf_translation_round_on_gave_up(self::TARGETS['de'], 'de');

        $byKind = [];
        foreach ($this->notices() as $n) {
            $byKind[$n['kind']][] = $n['user_id'];
        }
        $this->assertSame([1, 3], $byKind['translation_complete']);
        $this->assertSame([1], $byKind['translation_failed']);
        $this->assertSame([1, 3], $this->noticeEvents()[0]['recipient_ids']);
        $this->assertSame([1], $this->noticeEvents()[1]['recipient_ids']);
    }

    public function test_editors_get_success_for_articles_events_and_pages_only(): void
    {
        $this->postType = 'project';
        $this->assertSame([1], cdcf_translation_notice_recipients(self::ORIGINAL, 'translation_complete'));
        $this->assertSame([1], cdcf_translation_notice_recipients(self::ORIGINAL, 'translation_failed'));

        $this->postType = 'page';
        $this->assertSame([1, 3], cdcf_translation_notice_recipients(self::ORIGINAL, 'translation_complete'));
        $this->assertSame([1], cdcf_translation_notice_recipients(self::ORIGINAL, 'translation_failed'));

        foreach (['post', 'event'] as $type) {
            $this->postType = $type;
            $this->assertSame([1, 3, 9], cdcf_translation_notice_recipients(self::ORIGINAL, 'translation_complete'));
            $this->assertSame([1, 9], cdcf_translation_notice_recipients(self::ORIGINAL, 'translation_failed'));
        }
    }

    public function test_bio_owner_gets_no_notice(): void
    {
        $this->postType = 'team_member';
        // A user linked to this bio must never be asked for.
        Functions\when('get_user_meta')->justReturn([self::ORIGINAL]);

        $this->assertSame([1], cdcf_translation_notice_recipients(self::ORIGINAL, 'translation_complete'));
        $this->assertSame([1], cdcf_translation_notice_recipients(self::ORIGINAL, 'translation_failed'));

        $this->translatedBefore('it', 'es', 'fr', 'pt');
        $this->queue('de');
        $this->complete('de');
        $this->assertSame([1], array_column($this->notices(), 'user_id'));
    }

    public function test_a_listener_that_fails_does_not_throw(): void
    {
        $this->queue('de');
        Functions\when('get_users')->alias(static function () {
            throw new RuntimeException('database gone');
        });

        cdcf_translation_round_on_status_changed(self::TARGETS['de'], 'completed');
        cdcf_translation_round_on_gave_up(self::TARGETS['de'], 'de');

        $this->assertSame([], $this->notices());
    }

    public function test_a_retry_after_a_partly_stored_notice_writes_only_the_missing_ones(): void
    {
        $this->wpdb->grantLocks = true;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $first = $this->meta[self::ORIGINAL]['_cdcf_translation_round'];
        $this->wpdb->failInsert = true;
        $this->complete('de');

        $this->wpdb->failInsert = false;
        $this->queue('de');
        $this->assertMatchesRegularExpression('/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{6}$/', $first['notice_from']);
        $this->assertSame($first['notice_from'], $this->meta[self::ORIGINAL]['_cdcf_translation_round']['notice_since']);
        // Users 1 and 3 hold the notice of the first attempt.
        $this->wpdb->results[] = ['1', '3'];
        $this->complete('de');

        $this->assertSame([9], array_column($this->notices(), 'user_id'));
        $held = array_values(array_filter($this->wpdb->queries, static fn ($q) => str_starts_with($q, 'SELECT DISTINCT user_id')));
        $this->assertCount(1, $held);
        $this->assertStringContainsString("kind = 'translation_complete' AND post_id = 10", $held[0]);
        $this->assertStringContainsString("created_at >= '" . $first['notice_from'] . "'", $held[0]);
        $this->assertStringContainsString('user_id IN (1,3,9)', $held[0]);
        $this->assertTrue($this->meta[self::ORIGINAL]['_cdcf_translation_round']['announced']);
    }

    public function test_a_retry_whose_recipients_all_hold_the_notice_writes_none_and_announces(): void
    {
        $this->wpdb->grantLocks = true;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->failInsert = true;
        $this->complete('de');

        $this->wpdb->failInsert = false;
        $this->queue('de');
        $this->wpdb->results[] = ['1', '3', '9'];
        $this->conn->events = [];
        $this->complete('de');

        $this->assertSame([], $this->notices());
        $this->assertSame([], $this->noticeEvents());
        $this->assertTrue($this->meta[self::ORIGINAL]['_cdcf_translation_round']['announced']);
    }

    public function test_a_round_after_an_announced_one_asks_no_one_what_they_hold(): void
    {
        $this->wpdb->grantLocks = true;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->inserts = [];

        $this->queue('it', 'es', 'fr', 'pt', 'de');
        $this->assertArrayNotHasKey('notice_since', $this->meta[self::ORIGINAL]['_cdcf_translation_round']);
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }

        $this->assertCount(3, $this->notices());
        $this->assertSame([], array_filter($this->wpdb->queries, static fn ($q) => str_starts_with($q, 'SELECT DISTINCT user_id')));
    }

    public function test_a_failed_holder_lookup_writes_nothing_and_leaves_the_round_unannounced(): void
    {
        $this->wpdb->grantLocks = true;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->failInsert = true;
        $this->complete('de');

        $this->wpdb->failInsert = false;
        $this->queue('de');
        $this->wpdb->failGetCol = true;
        $this->conn->events = [];
        $this->complete('de');

        $this->assertSame([], $this->notices());
        $this->assertSame([], $this->noticeEvents());
        $this->assertArrayNotHasKey('announced', $this->meta[self::ORIGINAL]['_cdcf_translation_round']);

        // The next retry finds who holds it and writes the rest.
        $this->wpdb->failGetCol = false;
        $this->queue('de');
        $this->wpdb->results[] = ['1'];
        $this->complete('de');

        $this->assertSame([3, 9], array_column($this->notices(), 'user_id'));
        $this->assertTrue($this->meta[self::ORIGINAL]['_cdcf_translation_round']['announced']);
    }

    public function test_a_new_round_after_a_partly_stored_notice_notifies_everyone(): void
    {
        $this->wpdb->grantLocks = true;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->failInsert = true;
        $this->complete('de');

        // The article is edited and translated again: a new completion.
        $this->wpdb->failInsert = false;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }

        $this->assertSame([1, 3, 9], array_column($this->notices(), 'user_id'));
        $this->assertSame([], array_filter($this->wpdb->queries, static fn ($q) => str_starts_with($q, 'SELECT DISTINCT user_id')));
        $this->assertTrue($this->meta[self::ORIGINAL]['_cdcf_translation_round']['announced']);
    }

    public function test_a_lone_retry_after_a_new_round_failed_looks_only_since_that_round(): void
    {
        $this->wpdb->grantLocks = true;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt', 'de'] as $lang) {
            $this->complete($lang);
        }
        $this->wpdb->inserts = [];

        // A new full round, whose notice is stored for no one.
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $second = $this->meta[self::ORIGINAL]['_cdcf_translation_round'];
        $this->wpdb->failInsert = true;
        $this->complete('de');
        $this->wpdb->failInsert = false;

        $this->queue('de');
        $this->complete('de');

        $held = array_values(array_filter($this->wpdb->queries, static fn ($q) => str_starts_with($q, 'SELECT DISTINCT user_id')));
        $this->assertCount(1, $held);
        $this->assertStringContainsString("created_at >= '" . $second['notice_from'] . "'", $held[0]);
        $this->assertSame([1, 3, 9], array_column($this->notices(), 'user_id'));
    }

    public function test_a_chain_of_lone_retries_keeps_the_first_boundary(): void
    {
        $this->wpdb->grantLocks = true;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $first = $this->meta[self::ORIGINAL]['_cdcf_translation_round'];
        $this->wpdb->failInsert = true;
        $this->complete('de');
        $this->queue('de');
        $this->complete('de');
        $this->wpdb->failInsert = false;

        $this->queue('de');
        $this->assertSame($first['notice_from'], $this->meta[self::ORIGINAL]['_cdcf_translation_round']['notice_since']);
        $this->complete('de');

        $this->assertSame([1, 3, 9], array_column($this->notices(), 'user_id'));
        $this->assertTrue($this->meta[self::ORIGINAL]['_cdcf_translation_round']['announced']);
    }

    public function test_a_reported_failure_of_a_lone_retry_moves_its_holder_boundary(): void
    {
        $this->wpdb->grantLocks = true;
        $this->queue('it', 'es', 'fr', 'pt', 'de');
        foreach (['it', 'es', 'fr', 'pt'] as $lang) {
            $this->complete($lang);
        }
        $first = $this->meta[self::ORIGINAL]['_cdcf_translation_round'];
        // Stored for no one, then retried alone, and that retry fails for good.
        $this->wpdb->failInsert = true;
        $this->complete('de');
        $this->wpdb->failInsert = false;
        $this->queue('de');
        $this->meta[self::TARGETS['de']]['_cdcf_translation_status'] = 'failed';
        cdcf_translation_round_on_gave_up(self::TARGETS['de'], 'de');
        $boundary = (string) $this->meta[self::ORIGINAL]['_cdcf_translation_round']['notice_since'];
        $this->assertGreaterThan($first['notice_from'], $boundary);
        $this->wpdb->inserts = [];

        // The Retry that succeeds is news to those who held the earlier
        // notice: only notices written since the failure count as held.
        $this->queue('de');
        $this->complete('de');

        $held = array_values(array_filter($this->wpdb->queries, static fn ($q) => str_starts_with($q, 'SELECT DISTINCT user_id')));
        $this->assertCount(1, $held);
        $this->assertStringContainsString("created_at >= '" . $boundary . "'", $held[0]);
        $this->assertSame([1, 3, 9], array_column($this->notices(), 'user_id'));
        $this->assertTrue($this->meta[self::ORIGINAL]['_cdcf_translation_round']['announced']);
    }
}
