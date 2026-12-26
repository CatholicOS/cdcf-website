<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/** Tests for includes/notices/preferences.php. */
final class NotificationPreferencesTest extends TestCase
{
    private const REVIEW_KINDS = ['decisions', 'answers', 'replies_to_me', 'discussion', 'reviews', 'attachments'];

    /** @var array<string, mixed> user meta, keyed "user:key" */
    private array $meta = [];
    private bool $member = true;
    private string $role = 'owner';
    private bool $writesHold = true;
    private bool $writer = true;
    private FakeWpdb $wpdb;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->meta = [];
        $GLOBALS['wpdb'] = $this->wpdb = new FakeWpdb();
        $this->wpdb->grantLocks = true;
        $this->member = $this->writesHold = true;
        $this->role = 'owner';
        Functions\when('get_user_meta')->alias(fn($u, $k) => $this->meta["$u:$k"] ?? '');
        Functions\when('update_user_meta')->alias(function ($u, $k, $v) {
            if ($this->writesHold) {
                $this->meta["$u:$k"] = $v;
            }
            return $this->writesHold;
        });
        Functions\when('delete_user_meta')->alias(function ($u, $k) {
            if ($this->writesHold) {
                unset($this->meta["$u:$k"]);
            }
            return $this->writesHold;
        });
        Functions\when('wp_cache_delete')->justReturn(true);
        Functions\when('get_current_user_id')->justReturn(5);
        Functions\when('rest_ensure_response')->returnArg(1);
        Functions\when('sanitize_key')->alias(static fn($k) => preg_replace('/[^a-z0-9_\-]/', '', strtolower((string) $k)));
        Functions\when('user_can')->alias(fn($user, string $cap): bool => $cap === 'edit_posts' && $this->writer);
        Functions\when('count_user_posts')->justReturn('0');
        Functions\when('cdcf_review_can')->alias(fn() => $this->member);
        Functions\when('cdcf_activity_role')->alias(fn() => $this->role);
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function stored(): mixed
    {
        return $this->meta['5:' . CDCF_NOTIFICATION_PREFS_META] ?? null;
    }

    private function put(mixed $settings): mixed
    {
        $r = new WP_REST_Request();
        $r->set_param('settings', cdcf_sanitize_notification_settings($settings));
        return cdcf_rest_notification_settings_put($r);
    }

    public function test_defaults_are_the_design_s(): void
    {
        $emailed = ['comments_waiting', 'comment_replies', 'decisions', 'answers', 'replies_to_me'];
        $expected = [];
        foreach (['comments_waiting', 'comments', 'comment_replies', ...self::REVIEW_KINDS, 'articles', 'translations'] as $kind) {
            $expected[$kind] = ['push' => true, 'email' => in_array($kind, $emailed, true)];
        }
        $this->assertSame($expected, cdcf_notification_defaults());
        $this->assertSame($expected, cdcf_notification_settings(5));
    }

    public function test_every_event_type_has_its_kind(): void
    {
        $map = [
            'submission_received' => 'decisions', 'decision_recorded' => 'decisions', 'admin_override' => 'decisions',
            'submitter_answered' => 'answers', 'discussion_posted' => 'discussion', 'reply_posted' => 'discussion',
            'review_posted' => 'reviews', 'review_edited' => 'reviews', 'vote_changed' => 'reviews',
            'attachment_added' => 'attachments', 'question_sent' => 'attachments',
            'comment_waiting' => 'comments_waiting', 'comment_posted' => 'comments',
            'comment_reply' => 'comment_replies', 'comment_approved' => 'comment_replies',
            'new_article' => 'articles', 'translation_complete' => 'translations', 'translation_failed' => 'translations',
        ];
        foreach ($map as $type => $kind) {
            $this->assertSame($kind, cdcf_notification_kind($type), $type);
        }
        $this->assertSame('replies_to_me', cdcf_notification_kind('reply_posted', true));
        $this->assertSame('discussion', cdcf_notification_kind('discussion_posted', true));
        $this->assertNull(cdcf_notification_kind('unknown'));
    }

    public function test_an_unreadable_value_reads_as_the_defaults(): void
    {
        foreach (['garbage', 7, ['decisions' => 'no'], ['old_kind' => ['push' => false]], ['decisions' => ['push' => 'no']]] as $value) {
            $this->meta['5:' . CDCF_NOTIFICATION_PREFS_META] = $value;
            $this->assertSame(cdcf_notification_defaults(), cdcf_notification_settings(5));
        }
    }

    public function test_an_unknown_kind_or_channel_is_not_wanted(): void
    {
        $this->assertFalse(cdcf_notification_wants(5, 'unknown', 'push'));
        $this->assertFalse(cdcf_notification_wants(5, 'decisions', 'sms'));
    }

    public function test_only_what_differs_from_the_defaults_is_stored(): void
    {
        $out = $this->put(['decisions' => ['push' => true, 'email' => false], 'articles' => ['push' => true, 'email' => true]]);

        $this->assertSame(['decisions' => ['email' => false], 'articles' => ['email' => true]], $this->stored());
        $this->assertFalse($out['settings']['decisions']['email']);
        $this->assertFalse(cdcf_notification_wants(5, 'decisions', 'email'));
        $this->assertTrue(cdcf_notification_wants(5, 'decisions', 'push'));

        $this->put(cdcf_notification_defaults());
        $this->assertNull($this->stored());
    }

    public function test_kinds_left_out_keep_their_choice(): void
    {
        $this->put(['decisions' => ['push' => false, 'email' => true]]);
        $this->put(['articles' => ['push' => false, 'email' => false]]);

        $this->assertSame(['decisions' => ['push' => false], 'articles' => ['push' => false]], $this->stored());
    }

    /** @dataProvider invalid */
    public function test_invalid_input_is_refused_and_stores_nothing(mixed $settings): void
    {
        $out = $this->put($settings);

        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame(400, $out->get_error_data()['status']);
        $this->assertNull($this->stored());
    }

    public static function invalid(): array
    {
        return [
            'empty'           => [[]],
            'not an object'   => ['x'],
            'unknown kind'    => [['decisions' => ['push' => false], 'other' => ['push' => false]]],
            'unknown channel' => [['decisions' => ['sms' => false]]],
            'not a boolean'   => [['decisions' => ['push' => 'false']]],
            'kind not object' => [['decisions' => false]],
        ];
    }

    public function test_a_former_member_sees_no_review_kind_and_keeps_what_was_stored(): void
    {
        $this->put(['reviews' => ['push' => false, 'email' => false]]);
        $this->member = false;

        $this->assertSame(['comments_waiting', 'comments', 'comment_replies', 'articles', 'translations'], array_keys(cdcf_notification_settings(5)));
        $this->put(['reviews' => ['push' => true, 'email' => true], 'articles' => ['push' => false, 'email' => false]]);

        $this->assertSame(['reviews' => ['push' => false], 'articles' => ['push' => false]], $this->stored());
    }

    public function test_translations_need_an_activity_role(): void
    {
        $this->member = false;
        $this->role = 'none';

        $this->assertSame(['comments_waiting', 'comments', 'comment_replies', 'articles'], array_keys(cdcf_notification_settings(5)));
    }

    public function test_a_reader_is_offered_answers_but_no_comments_to_moderate(): void
    {
        $this->member = false;
        $this->role = 'none';
        $this->writer = false;

        $this->assertSame(['comment_replies', 'articles'], array_keys(cdcf_notification_settings(5)));
    }

    public function test_a_write_that_does_not_hold_is_a_500(): void
    {
        $this->writesHold = false;
        $out = $this->put(['decisions' => ['push' => false]]);

        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame(500, $out->get_error_data()['status']);
    }

    public function test_a_save_keeps_what_another_request_stored_before_the_lock(): void
    {
        $cached = true;
        $this->meta['5:' . CDCF_NOTIFICATION_PREFS_META] = ['discussion' => ['push' => false]];
        Functions\when('get_user_meta')->alias(function ($u, $k) use (&$cached) {
            return $cached ? '' : ($this->meta["$u:$k"] ?? '');
        });
        Functions\when('wp_cache_delete')->alias(function () use (&$cached): bool {
            $this->assertSame(['get:cdcf_notification_prefs_5'], $this->wpdb->locks, 'read again only under the lock');
            $cached = false;
            return true;
        });

        $this->assertTrue(cdcf_save_notification_settings(5, ['articles' => ['email' => true]]));

        $this->assertSame(['discussion' => ['push' => false], 'articles' => ['email' => true]], $this->stored());
        $this->assertSame(['get:cdcf_notification_prefs_5', 'release:cdcf_notification_prefs_5'], $this->wpdb->locks);
    }

    public function test_a_busy_lock_stores_nothing_and_is_a_500(): void
    {
        $this->wpdb->grantLocks = false;
        $this->wpdb->results = ['0'];
        Functions\when('error_log')->justReturn(true);

        $this->assertSame(500, $this->put(['articles' => ['email' => true]])->get_error_data()['status']);
        $this->assertNull($this->stored());
    }

    public function test_get_answers_the_caller_s_settings(): void
    {
        $this->assertSame(
            ['settings' => cdcf_notification_defaults()],
            cdcf_rest_notification_settings_get(new WP_REST_Request())
        );
    }

    /** Their articles' comments still reach them, so they must be able to say no. */
    public function test_an_author_who_may_no_longer_write_keeps_the_choice(): void
    {
        $this->writer = $this->member = false;
        $this->role = 'none';
        foreach ([0 => ['comment_replies', 'articles'], 2 => ['comments_waiting', 'comments', 'comment_replies', 'articles']] as $articles => $kinds) {
            Functions\when('count_user_posts')->justReturn((string) $articles);
            $this->assertSame($kinds, cdcf_notification_visible_kinds(5));
        }
    }
}
