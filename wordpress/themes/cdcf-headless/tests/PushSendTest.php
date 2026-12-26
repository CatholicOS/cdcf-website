<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/push/send.php. cdcf_push_transmit() is the only
 * function that touches minishlink/web-push; it is replaced here.
 */
final class PushSendTest extends TestCase
{
    private array $event;
    private array $subs = [];
    private array $deleted = [];
    private array $results = [];
    private array $transmitted = [];
    private array $statuses = [];
    private array $payloads = [];
    private array $staleDeleted = [];
    /** @var list<float> request timeouts handed to cdcf_push_transmit */
    private array $timeouts = [];
    /** @var list<array<string, mixed>> rows handed to the cleanup functions */
    private array $snapshots = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->snapshots = [];
        $this->deleted = $this->results = $this->transmitted = $this->statuses = $this->payloads = $this->staleDeleted = $this->timeouts = [];
        $this->event = ['id' => 3, 'project_id' => 42, 'type' => 'decision_recorded', 'actor_user_id' => 8, 'entry_id' => null, 'data' => [], 'created_at' => 'x'];
        $this->subs = [];
        Functions\when('cdcf_review_get_event')->alias(fn(int $id) => $id === 3 ? $this->event : null);
        Functions\when('get_post')->alias(static fn($id) => (object) ['ID' => $id]);
        Functions\when('get_post_field')->justReturn('Liturgy <Helper> & Co');
        Functions\when('cdcf_review_can')->alias(static fn(int $uid) => $uid === 7);
        Functions\when('get_user_locale')->justReturn('it_IT');
        Functions\when('cdcf_review_is_referral')->justReturn(false);
        $this->prefs = [];
        Functions\when('get_user_meta')->alias(fn(int $uid, string $key) => $key === CDCF_NOTIFICATION_PREFS_META ? ($this->prefs[$uid] ?? '') : '');
        Functions\when('cdcf_push_enabled')->justReturn(true);
        Functions\when('cdcf_push_user_subscriptions')->alias(fn(int $uid) => $this->subs);
        Functions\when('cdcf_push_delete_by_id')->alias(function (array $sub): void {
            $this->deleted[] = $sub['id'];
            $this->snapshots[] = $sub;
        });
        Functions\when('cdcf_push_delete_if_stale')->alias(function (int $id, string $cutoff): void {
            $this->staleDeleted[] = [$id, $cutoff];
        });
        Functions\when('cdcf_push_record_result')->alias(function (array $sub, bool $ok): void {
            $this->results[] = [$sub['id'], $ok];
            $this->snapshots[] = $sub;
        });
        Functions\when('cdcf_push_transmit')->alias(function (array $sub, string $json, float $timeout = 10.0): int {
            $this->transmitted[] = [$sub['id'], $json];
            $this->timeouts[] = $timeout;
            return $this->statuses[$sub['id']] ?? 201;
        });
        $this->noticeQueue = [];
        $this->noticeQueued = true;
        Functions\when('cdcf_notice_enqueue')->alias(function (array $p): bool {
            $this->noticeQueue[] = $p;
            return $this->noticeQueued;
        });
        Functions\when('cdcf_review_enqueue_email')->alias(function (array $p): bool {
            $this->payloads[] = $p;
            return false;
        });
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    /** @var array<int, array> stored notification choices by user */
    private array $prefs = [];

    public function test_a_review_push_turned_off_while_queued_is_not_sent(): void
    {
        $this->subs = [$this->sub(1)];
        $this->prefs[7] = ['decisions' => ['push' => false]];

        $this->assertSame('skipped', cdcf_push_deliver_review(7, 3));
        $this->assertSame([], $this->transmitted);
    }

    public function test_a_notice_turned_off_is_neither_queued_nor_sent(): void
    {
        $this->subs = [$this->sub(1)];
        $this->prefs[3] = ['articles' => ['push' => false]];
        $this->noticeSetup();

        cdcf_push_send_notices('new_article', 77, [3, 4], [3 => 11, 4 => 12]);

        $this->assertSame([['push' => ['user_id' => 4, 'notice_id' => 12]]], $this->noticeQueue);
        $this->assertSame('skipped', cdcf_push_deliver_notice(3, 11));
        unset($GLOBALS['wpdb']);
    }

    private function sub(int $id, int $daysOld = 1): array
    {
        return [
            'id' => $id, 'endpoint' => "https://push.example/$id", 'p256dh' => 'P', 'auth' => 'A',
            'refreshed_at' => gmdate('Y-m-d H:i:s', time() - $daysOld * 86400), 'failures' => 0,
        ];
    }

    public function test_labels_exist_for_every_type_and_language(): void
    {
        foreach (['en', 'it', 'es', 'fr', 'pt', 'de'] as $lang) {
            foreach (['submission_received', 'referral_received', 'submitter_answered', 'decision_recorded', 'admin_override', 'reply_posted', 'reply_posted_to_you',
                'review_posted', 'review_edited', 'vote_changed', 'discussion_posted', 'attachment_added', 'question_sent'] as $type) {
                $this->assertNotEmpty(cdcf_push_review_label($type, $lang), "$type/$lang");
            }
        }
        $this->assertSame('New submission', cdcf_push_review_label('submission_received', 'en'));
        $this->assertSame('Nuova risposta alla tua revisione', cdcf_push_review_label('reply_posted_to_you', 'it'));
        $this->assertNull(cdcf_push_review_label('unknown_type', 'en'));
    }

    public function test_payload_has_label_raw_title_url_and_tag(): void
    {
        $p = cdcf_push_review_payload(7, 3);

        $this->assertSame('Decisione registrata', $p['title']);
        $this->assertSame('Liturgy <Helper> & Co', $p['body']);
        $this->assertSame(cdcf_review_workspace_url(42, 'it') . '#decision', $p['url']);
        $this->assertSame('review-42', $p['tag']);
        $this->assertSame(['title', 'body', 'url', 'tag'], array_keys($p));
    }

    public function test_payload_uses_referral_label_for_a_referral(): void
    {
        Functions\when('cdcf_review_is_referral')->justReturn(true);
        $this->event['type'] = 'submission_received';

        $this->assertSame('Nuova segnalazione', cdcf_push_review_payload(7, 3)['title']);
    }

    public function test_payload_of_a_discussion_post_links_to_it_without_its_text(): void
    {
        $this->event['type'] = 'discussion_posted';
        $this->event['entry_id'] = 5;

        $p = cdcf_push_review_payload(7, 3);

        $this->assertSame('Nuovo messaggio nella discussione', $p['title']);
        $this->assertSame('Liturgy <Helper> & Co', $p['body']);
        $this->assertSame(cdcf_review_workspace_url(42, 'it') . '#entry-5', $p['url']);
    }

    public function test_a_reply_is_called_yours_only_for_the_review_s_author(): void
    {
        $this->event['type'] = 'reply_posted';
        $this->event['entry_id'] = 5;
        $author = 7;
        Functions\when('cdcf_review_reply_parent_author')->alias(static function () use (&$author): ?int {
            return $author;
        });

        $this->assertSame('Nuova risposta alla tua revisione', cdcf_push_review_payload(7, 3)['title']);
        $author = 9;
        $this->assertSame('Nuova risposta a una revisione', cdcf_push_review_payload(7, 3)['title']);
        $author = null;
        $this->assertSame('Nuova risposta a una revisione', cdcf_push_review_payload(7, 3)['title']);
    }

    public function test_payload_is_null_for_unnotified_type_non_member_or_missing_event(): void
    {
        $this->event['type'] = 'unknown_type';
        $this->assertNull(cdcf_push_review_payload(7, 3));
        $this->event['type'] = 'decision_recorded';
        $this->assertNull(cdcf_push_review_payload(9, 3));
        $this->assertNull(cdcf_push_review_payload(7, 99));
    }

    public function test_a_gone_device_is_deleted_and_the_next_still_gets_it(): void
    {
        $this->subs = [$this->sub(1), $this->sub(2)];
        $this->statuses = [1 => 410, 2 => 201];

        $this->assertSame('sent', cdcf_push_deliver_review(7, 3));
        $this->assertSame([1], $this->deleted);
        $this->assertSame([[2, true]], $this->results);
        $this->assertCount(2, $this->transmitted);
    }

    public function test_a_stale_row_is_deleted_without_a_transmit(): void
    {
        $this->subs = [$this->sub(1, 61)];

        $this->assertSame('skipped', cdcf_push_deliver_review(7, 3));
        $this->assertSame([], $this->deleted);
        $this->assertCount(1, $this->staleDeleted);
        $this->assertSame(1, $this->staleDeleted[0][0]);
        $this->assertEqualsWithDelta(time() - 60 * 86400, strtotime($this->staleDeleted[0][1] . ' UTC'), 5);
        $this->assertSame([], $this->transmitted);
    }

    public function test_a_queued_delivery_is_skipped_when_push_is_disabled(): void
    {
        Functions\when('cdcf_push_enabled')->justReturn(false);
        $this->subs = [$this->sub(1), $this->sub(2, 61)];

        $this->assertSame('skipped', cdcf_push_deliver_review(7, 3));
        $this->assertSame([], $this->results);
        $this->assertSame([], $this->deleted);
        $this->assertSame([], $this->staleDeleted);
        $this->assertSame([], $this->transmitted);
    }

    public function test_a_server_error_records_a_failure(): void
    {
        $this->subs = [$this->sub(1)];
        $this->statuses = [1 => 500];

        $this->assertSame('failed', cdcf_push_deliver_review(7, 3));
        $this->assertSame([[1, false]], $this->results);
        $this->assertSame([], $this->deleted);
    }

    public function test_a_transport_error_records_a_failure(): void
    {
        $this->subs = [$this->sub(1)];
        $this->statuses = [1 => 0];

        $this->assertSame('failed', cdcf_push_deliver_review(7, 3));
    }

    public function test_the_transmitted_json_is_the_payload(): void
    {
        $this->subs = [$this->sub(1)];
        cdcf_push_deliver_review(7, 3);

        $this->assertSame(cdcf_push_review_payload(7, 3), json_decode($this->transmitted[0][1], true));
    }

    public function test_a_non_member_gets_nothing(): void
    {
        $this->subs = [$this->sub(1)];

        $this->assertSame('skipped', cdcf_push_deliver_review(9, 3));
        $this->assertSame([], $this->transmitted);
    }

    public function test_send_does_nothing_when_keys_are_unset(): void
    {
        Functions\when('cdcf_push_enabled')->justReturn(false);
        $this->subs = [$this->sub(1)];

        $this->assertSame('skipped', cdcf_push_send_review(7, 3));
        $this->assertSame([], $this->transmitted);
        $this->assertSame([], $this->payloads);
    }

    public function test_send_skips_a_user_with_no_devices(): void
    {
        $this->subs = [];

        $this->assertSame('skipped', cdcf_push_send_review(7, 3));
        $this->assertSame([], $this->payloads);
    }

    public function test_send_queues_only_ids_when_the_queue_is_available(): void
    {
        $this->subs = [$this->sub(1)];
        Functions\when('cdcf_review_enqueue_email')->alias(function (array $p): bool {
            $this->payloads[] = $p;
            return true;
        });

        $this->assertSame('queued', cdcf_push_send_review(7, 3));
        $this->assertSame([['push' => ['user_id' => 7, 'event_id' => 3]]], $this->payloads);
        $this->assertSame([], $this->transmitted);
    }

    public function test_send_delivers_inline_without_the_queue(): void
    {
        $this->subs = [$this->sub(1)];

        $this->assertSame('sent', cdcf_push_send_review(7, 3));
        $this->assertCount(1, $this->transmitted);
    }

    public function test_the_subscription_uses_aes128gcm(): void
    {
        $sub = cdcf_push_build_subscription($this->sub(1));

        $this->assertSame('aes128gcm', $sub->getContentEncoding());
        $this->assertSame('https://push.example/1', $sub->getEndpoint());
    }

    // ---- general notices ----

    private array $noticeQueue = [];
    private bool $noticeQueued = true;
    private FakeWpdb $noticeDb;

    private function noticeSetup(string $lang = 'it', array $row = []): void
    {
        $this->noticeDb = new FakeWpdb();
        $GLOBALS['wpdb'] = $this->noticeDb;
        $this->noticeDb->results[] = $row + [
            'id' => 11, 'user_id' => 3, 'kind' => 'new_article', 'post_id' => 77,
            'data' => json_encode(['title' => 'Hello <b>', 'link' => 'http://localhost:3000/it/x', 'lang' => $lang]),
        ];
        Functions\when('cdcf_reader_language')->justReturn($lang);
        Functions\when('wp_json_encode')->alias(static fn($v) => json_encode($v));
    }

    public function test_notices_are_pushed_only_to_users_with_devices(): void
    {
        $this->noticeQueue = [];
        $this->noticeQueued = true;
        Functions\when('cdcf_push_user_subscriptions')->alias(fn(int $uid) => $uid === 3 ? [$this->sub(1)] : []);

        cdcf_push_send_notices('new_article', 77, [3, 4], [3 => 11, 4 => 12]);

        $this->assertSame([['push' => ['user_id' => 3, 'notice_id' => 11]]], $this->noticeQueue);
    }

    public function test_nothing_is_queued_when_push_is_off(): void
    {
        $this->noticeQueue = [];
        Functions\when('cdcf_push_enabled')->justReturn(false);
        $this->subs = [$this->sub(1)];

        cdcf_push_send_notices('new_article', 77, [3], [3 => 11]);

        $this->assertSame([], $this->noticeQueue);
    }

    public function test_review_kinds_are_not_pushed_here(): void
    {
        $this->noticeQueue = [];
        $this->subs = [$this->sub(1)];

        cdcf_push_send_notices('review_x', 77, [3], [3 => 11]);

        $this->assertSame([], $this->noticeQueue);
    }

    public function test_a_user_without_a_notice_id_is_skipped(): void
    {
        $this->noticeQueue = [];
        $this->subs = [$this->sub(1)];

        cdcf_push_send_notices('new_article', 77, [3], []);

        $this->assertSame([], $this->noticeQueue);
    }

    public function test_without_the_queue_the_notice_is_delivered_inline(): void
    {
        $this->noticeQueue = [];
        $this->noticeQueued = false;
        $this->subs = [$this->sub(1)];
        $this->noticeSetup();

        cdcf_push_send_notices('new_article', 77, [3], [3 => 11]);

        $this->assertCount(1, $this->transmitted);
        unset($GLOBALS['wpdb']);
    }

    public function test_a_new_article_push_reads_in_the_readers_language(): void
    {
        $this->noticeSetup('it');

        $p = cdcf_push_notice_payload(3, 11);

        $this->assertSame('Nuovo articolo', $p['title']);
        $this->assertSame('Hello <b>', $p['body']);
        $this->assertSame('http://localhost:3000/it/x', $p['url']);
        $this->assertSame('notice-new_article-77', $p['tag']);
        $this->assertSame(['title', 'body', 'url', 'tag'], array_keys($p));
        unset($GLOBALS['wpdb']);
    }

    public function test_a_substack_link_opens_the_notifications_page(): void
    {
        $row = ['data' => json_encode(['title' => 'T', 'link' => 'https://example.substack.com/p/x'])];
        $this->noticeSetup('it', $row);
        $this->assertSame('/it/notifications', cdcf_push_notice_payload(3, 11)['url']);

        $this->noticeSetup('en', $row);
        $this->assertSame('/notifications', cdcf_push_notice_payload(3, 11)['url']);
        unset($GLOBALS['wpdb']);
    }

    public function test_a_link_off_the_websites_host_opens_the_notifications_page(): void
    {
        foreach (['https://cms.catholicdigitalcommons.org/team_member/x/', 'https://blog.example.com/p/x'] as $link) {
            $this->noticeSetup('it', ['data' => json_encode(['title' => 'T', 'link' => $link])]);
            $this->assertSame('/it/notifications', cdcf_push_notice_payload(3, 11)['url'], $link);
        }
        unset($GLOBALS['wpdb']);
    }

    public function test_a_website_link_is_kept(): void
    {
        $this->noticeSetup('en', ['data' => json_encode(['title' => 'T', 'link' => 'http://LOCALHOST:3000/blog/x'])]);
        $this->assertSame('http://LOCALHOST:3000/blog/x', cdcf_push_notice_payload(3, 11)['url']);
        unset($GLOBALS['wpdb']);
    }

    public function test_the_tag_differs_by_kind(): void
    {
        $this->noticeSetup('en', ['kind' => 'translation_complete']);
        $this->assertSame('notice-translation_complete-77', cdcf_push_notice_payload(3, 11)['tag']);
        unset($GLOBALS['wpdb']);
    }

    public function test_a_throw_during_inline_push_does_not_escape(): void
    {
        $this->noticeQueued = false;
        $this->subs = [$this->sub(1)];
        $this->noticeSetup();
        Functions\when('cdcf_push_transmit')->alias(static function (): int {
            throw new RuntimeException('endpoint https://secret');
        });
        Functions\when('error_log')->justReturn(true);

        cdcf_push_send_notices('new_article', 77, [3], [3 => 11]);

        $this->addToAssertionCount(1);
        unset($GLOBALS['wpdb']);
    }

    public function test_someone_elses_notice_is_not_pushed(): void
    {
        $this->noticeSetup('it', ['user_id' => 9]);

        $this->assertNull(cdcf_push_notice_payload(3, 11));
        unset($GLOBALS['wpdb']);
    }

    public function test_a_comment_push_has_its_own_tag_and_is_sent_only_while_true(): void
    {
        $row = ['kind' => 'comment_reply', 'data' => json_encode(['comment' => 5, 'title' => 'Hello', 'link' => 'http://localhost:3000/it/x#comment-5'])];
        // Its reader can see the conversation; whether they can is for CommentNoticesTest.
        Functions\when('user_can')->justReturn(true);
        foreach (['1', 'trash'] as $approved) {
            Functions\when('get_comment')->justReturn(new WP_Comment(['comment_approved' => $approved]));
            $this->noticeSetup('it', $row);
            $payloads[] = cdcf_push_notice_payload(3, 11);
        }
        $this->assertSame('notice-comment_reply-77-5', $payloads[0]['tag']);
        $this->assertSame('http://localhost:3000/it/x#comment-5', $payloads[0]['url']);
        $this->assertNull($payloads[1]);
        unset($GLOBALS['wpdb']);
    }

    public function test_notice_labels_cover_every_kind_and_language(): void
    {
        $labels = cdcf_push_notice_labels();
        foreach (['en', 'it', 'es', 'fr', 'pt', 'de'] as $lang) {
            foreach (['new_article', 'translation_complete', 'translation_failed', ...CDCF_COMMENT_NOTICES] as $kind) {
                $this->assertContains($kind, cdcf_push_notice_kinds());
                $this->assertNotEmpty($labels[$lang][$kind] ?? '', "$kind/$lang");
            }
        }
    }

    public function test_cleanup_gets_the_row_as_it_was_sent(): void
    {
        $this->subs = [$this->sub(1), $this->sub(2), $this->sub(3)];
        $this->statuses = [1 => 410, 2 => 500, 3 => 201];

        cdcf_push_deliver_json(7, '{}');

        $this->assertCount(3, $this->snapshots);
        foreach ($this->snapshots as $i => $row) {
            $this->assertSame($this->subs[$i], $row);
        }
    }

    public function test_inline_pushes_stop_once_their_time_budget_is_spent(): void
    {
        $this->assertSame(5, CDCF_PUSH_INLINE_BUDGET_SECONDS);
        $this->noticeQueued = false;
        $this->subs = [$this->sub(1)];
        $delivered = [];
        Functions\when('cdcf_push_deliver_notice')->alias(function (int $uid) use (&$delivered): string {
            $delivered[] = $uid;
            return 'sent';
        });
        // The start, then a reading before each inline push.
        $clock = [100.0, 100.0, 102.0, 105.5, 106.0];
        Functions\when('cdcf_push_clock')->alias(function () use (&$clock): float {
            return array_shift($clock) ?? 200.0;
        });
        $logged = [];
        Functions\when('error_log')->alias(function (string $m) use (&$logged): bool {
            $logged[] = $m;
            return true;
        });

        cdcf_push_send_notices('new_article', 77, [3, 4, 5, 6], [3 => 11, 4 => 12, 5 => 13, 6 => 14]);

        $this->assertSame([3, 4], $delivered);
        $this->assertSame(['[cdcf-push] inline push time budget spent; 2 pushes skipped'], $logged);
    }

    /** A clock that reads the given values in turn, then a late time. */
    private function clock(array $readings): void
    {
        Functions\when('cdcf_push_clock')->alias(function () use (&$readings): float {
            return array_shift($readings) ?? 999.0;
        });
    }

    public function test_without_a_budget_each_device_gets_the_full_timeout(): void
    {
        $this->subs = [$this->sub(1), $this->sub(2)];
        $this->clock([]);

        cdcf_push_deliver_json(7, '{}');

        $this->assertSame([10.0, 10.0], $this->timeouts);
    }

    public function test_a_budget_caps_each_request_and_skips_devices_past_it(): void
    {
        $this->subs = [$this->sub(1), $this->sub(2), $this->sub(3), $this->sub(4)];
        // Deadline 105; readings before devices 1-4.
        $this->clock([94.0, 103.5, 104.5, 106.0]);
        $budget = new CDCF_Push_Inline_Budget(105.0);

        $this->assertSame('sent', cdcf_push_deliver_json(7, '{}', $budget));

        $this->assertSame([1, 2], array_column($this->transmitted, 0));
        $this->assertSame([10.0, 1.5], $this->timeouts);
        $this->assertSame(2, $budget->skipped);
    }

    public function test_a_started_budget_ends_the_inline_budget_from_now(): void
    {
        $this->clock([200.0]);

        $budget = cdcf_push_inline_budget_start();

        $this->assertSame(200.0 + CDCF_PUSH_INLINE_BUDGET_SECONDS, $budget->deadline);
        $this->assertSame(0, $budget->skipped);
    }

    public function test_a_budget_spent_before_any_device_sends_nothing(): void
    {
        $this->subs = [$this->sub(1)];
        $this->clock([110.0]);
        $budget = new CDCF_Push_Inline_Budget(105.0);

        $this->assertSame('skipped', cdcf_push_deliver_json(7, '{}', $budget));

        $this->assertSame([], $this->transmitted);
        $this->assertSame(1, $budget->skipped);
    }

    public function test_inline_notices_share_one_budget_across_recipients(): void
    {
        $this->noticeQueued = false;
        $this->subs = [$this->sub(1), $this->sub(2)];
        $this->noticeSetup();
        // Start 100 (deadline 105); recipient 3: check 100, devices 101 and
        // 104.2 (under the floor); recipient 4: check 105.5, both devices.
        $this->clock([100.0, 100.0, 101.0, 104.2, 105.5]);
        $logged = [];
        Functions\when('error_log')->alias(function (string $m) use (&$logged): bool {
            $logged[] = $m;
            return true;
        });

        cdcf_push_send_notices('new_article', 77, [3, 4], [3 => 11, 4 => 11]);

        $this->assertCount(1, $this->transmitted);
        $this->assertSame([4.0], $this->timeouts);
        $this->assertSame(['[cdcf-push] inline push time budget spent; 3 pushes skipped'], $logged);
        unset($GLOBALS['wpdb']);
    }

    public function test_an_inline_review_push_past_its_budget_is_skipped(): void
    {
        $this->subs = [$this->sub(1)];
        $this->clock([110.0]);
        $budget = new CDCF_Push_Inline_Budget(105.0);

        $this->assertSame('skipped', cdcf_push_send_review(7, 3, $budget));

        $this->assertSame([], $this->transmitted);
        $this->assertSame(1, $budget->skipped);
    }

    public function test_an_inline_review_push_within_its_budget_caps_the_timeout(): void
    {
        $this->subs = [$this->sub(1)];
        $this->clock([102.0, 102.0]);
        $budget = new CDCF_Push_Inline_Budget(105.0);

        $this->assertSame('sent', cdcf_push_send_review(7, 3, $budget));

        $this->assertSame([3.0], $this->timeouts);
    }
}
