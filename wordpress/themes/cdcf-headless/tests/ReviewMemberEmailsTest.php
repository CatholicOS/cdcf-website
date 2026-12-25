<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

final class ReviewMemberEmailsTest extends TestCase
{
    private array $mails = [];
    private array $sent = [];
    private array $users = [];
    private ?array $event = null;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->mails = $this->sent = [];
        $this->users = [
            7 => ['email' => 'tech@example.org', 'name' => 'Dr. T', 'locale' => 'it_IT'],
            8 => ['email' => 'board@example.org', 'name' => 'Fr. A', 'locale' => 'en_US'],
            9 => ['email' => 'eccl@example.org', 'name' => 'Sr. E', 'locale' => 'xx'],
        ];
        $this->event = ['id' => 3, 'project_id' => 40, 'type' => 'decision_recorded', 'actor_user_id' => 8, 'entry_id' => null, 'data' => ['decision' => 'cdcf'], 'created_at' => 'x'];
        Functions\when('cdcf_review_member_user_ids')->justReturn([7, 8, 9]);
        Functions\when('cdcf_review_can')->alias(fn(int $uid) => isset($this->users[$uid]));
        Functions\when('cdcf_review_get_event')->alias(fn(int $id) => $id === 3 ? $this->event : null);
        Functions\when('get_userdata')->alias(function (int $uid) {
            if (!isset($this->users[$uid])) {
                return false;
            }
            $u = new WP_User($uid);
            $u->display_name = $this->users[$uid]['name'];
            $u->user_email = $this->users[$uid]['email'];
            return $u;
        });
        Functions\when('get_user_locale')->alias(fn(int $uid) => $this->users[$uid]['locale'] ?? 'en_US');
        Functions\when('is_email')->alias(static fn($e) => is_string($e) && str_contains($e, '@'));
        Functions\when('get_post_field')->justReturn('Liturgy Helper');
        Functions\when('get_post')->alias(static fn($id) => (object) ['ID' => $id]);
        Functions\when('wp_mail')->alias(function (string $to, string $subject, string $body): bool {
            $this->mails[] = compact('to', 'subject', 'body');
            return true;
        });
        Functions\when('cdcf_review_enqueue_email')->justReturn(false);
        Functions\when('cdcf_review_is_referral')->justReturn(false);
        $this->pushed = [];
        $this->prefs = [];
        Functions\when('get_user_meta')->alias(fn(int $uid, string $key) => $key === CDCF_NOTIFICATION_PREFS_META ? ($this->prefs[$uid] ?? '') : '');
        Functions\when('cdcf_review_reply_parent_author')->justReturn(7);
        Functions\when('cdcf_push_send_review')->alias(function (int $uid, int $eid): string {
            $this->pushed[] = [$uid, $eid];
            if ($this->pushThrows) {
                throw new \RuntimeException('boom');
            }
            return 'queued';
        });
    }

    private array $pushed = [];
    /** @var array<int, array> stored notification choices by user */
    private array $prefs = [];

    public function test_each_channel_follows_its_own_choice(): void
    {
        $this->prefs = [7 => ['decisions' => ['push' => false]], 9 => ['decisions' => ['email' => false]]];

        cdcf_review_email_members_on_event(3, 40, 'decision_recorded', 8, null, ['decision' => 'cdcf']);

        $this->assertSame(['tech@example.org'], array_column($this->mails, 'to'));
        $this->assertSame([[9, 3]], $this->pushed);
    }

    public function test_a_reply_to_someone_else_s_review_follows_the_discussion_choice(): void
    {
        $this->event = ['id' => 3, 'project_id' => 40, 'type' => 'reply_posted', 'actor_user_id' => 8, 'entry_id' => 5, 'data' => [], 'created_at' => 'x'];
        $this->prefs = [7 => ['replies_to_me' => ['email' => false, 'push' => false]], 9 => ['discussion' => ['email' => true]]];

        cdcf_review_email_members_on_event(3, 40, 'reply_posted', 8, 5, []);

        $this->assertSame([[9, 3]], $this->pushed);
        $this->assertSame(['eccl@example.org'], array_column($this->mails, 'to'));
        $this->assertSame('New reply to a review: Liturgy Helper', $this->mails[0]['subject']);
        $this->assertStringContainsString('Fr. A replied to a review of "Liturgy Helper"', $this->mails[0]['body']);
    }

    public function test_an_email_turned_off_while_queued_is_not_sent(): void
    {
        $this->prefs = [7 => ['decisions' => ['email' => false]]];

        $this->assertSame('skipped', cdcf_review_deliver_member_email(7, 3));
        $this->assertSame([], $this->mails);
    }

    public function test_the_email_ends_with_the_settings_link(): void
    {
        cdcf_review_deliver_member_email(7, 3);

        $this->assertStringEndsWith($this->base() . '/it/notifications/settings', $this->mails[0]['body']);
    }

    private bool $pushThrows = false;

    private function base(): string
    {
        return defined('CDCF_FRONTEND_URL') ? rtrim((string) CDCF_FRONTEND_URL, '/') : 'http://localhost:3000';
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    public function test_key_events_email_every_member_but_the_actor(): void
    {
        $this->assertSame([7, 9], cdcf_review_member_recipients('decision_recorded', 8, null, 'email'));
        $this->assertSame([7, 8, 9], cdcf_review_member_recipients('submission_received', null, null, 'email'));
        $this->assertSame([], cdcf_review_member_recipients('review_posted', 7, 5, 'email'));
    }

    public function test_a_reply_emails_the_review_author_unless_they_wrote_it(): void
    {
        Functions\when('cdcf_review_reply_parent_author')->justReturn(7);

        $this->assertSame([7], cdcf_review_member_recipients('reply_posted', 8, 5, 'email'));
        $this->assertSame([], cdcf_review_member_recipients('reply_posted', 7, 5, 'email'));
    }

    public function test_a_reply_to_a_former_members_review_emails_nobody(): void
    {
        Functions\when('cdcf_review_reply_parent_author')->justReturn(55);

        $this->assertSame([], cdcf_review_member_recipients('reply_posted', 8, 5, 'email'));
    }

    public function test_listener_sends_each_recipient_in_their_language(): void
    {
        cdcf_review_email_members_on_event(3, 40, 'decision_recorded', 8, null, ['decision' => 'cdcf']);

        $this->assertSame(['tech@example.org', 'eccl@example.org'], array_column($this->mails, 'to'));
        $this->assertSame('Decisione registrata: Liturgy Helper', $this->mails[0]['subject']);
        $this->assertStringContainsString('Fr. A ha registrato la decisione', $this->mails[0]['body']);
        $this->assertStringContainsString($this->base() . '/it/review/40', $this->mails[0]['body']);
        $this->assertSame('Decision recorded: Liturgy Helper', $this->mails[1]['subject']);
        $this->assertStringContainsString($this->base() . '/review/40', $this->mails[1]['body']);
    }

    public function test_submission_received_on_a_referral_uses_the_referral_wording(): void
    {
        Functions\when('cdcf_review_is_referral')->justReturn(true);
        $this->event['type'] = 'submission_received';
        $this->event['actor_user_id'] = null;

        $this->assertSame([7, 8, 9], cdcf_review_member_recipients('submission_received', null, null, 'email'));
        $this->assertSame('sent', cdcf_review_deliver_member_email(8, 3));
        $this->assertSame('New community project referral to review: Liturgy Helper', $this->mails[0]['subject']);
        $this->assertStringContainsString('has been referred for council review', $this->mails[0]['body']);
    }

    public function test_backfilled_overrides_are_never_emailed(): void
    {
        cdcf_review_email_members_on_event(3, 40, 'admin_override', null, null, ['decision' => 'cdcf', 'backfill' => true]);

        $this->assertSame([], $this->mails);
    }

    public function test_queued_job_holds_only_ids(): void
    {
        $payloads = [];
        Functions\when('cdcf_review_enqueue_email')->alias(function (array $p) use (&$payloads): bool {
            $payloads[] = $p;
            return true;
        });

        $this->assertSame('queued', cdcf_review_send_member_email(7, 3));
        $this->assertSame([['member' => ['user_id' => 7, 'event_id' => 3]]], $payloads);
        $this->assertSame([], $this->mails);
    }

    public function test_reply_link_points_at_the_entry(): void
    {
        $this->event = ['id' => 3, 'project_id' => 40, 'type' => 'reply_posted', 'actor_user_id' => 8, 'entry_id' => 5, 'data' => [], 'created_at' => 'x'];

        $this->assertSame('sent', cdcf_review_deliver_member_email(7, 3));
        $this->assertStringContainsString($this->base() . '/it/review/40#entry-5', $this->mails[0]['body']);
    }

    public function test_answer_link_points_at_the_answer(): void
    {
        $this->event = ['id' => 3, 'project_id' => 40, 'type' => 'submitter_answered', 'actor_user_id' => null, 'entry_id' => 22, 'data' => [], 'created_at' => 'x'];

        $this->assertSame('sent', cdcf_review_deliver_member_email(7, 3));
        $this->assertStringContainsString($this->base() . '/it/review/40#entry-22', $this->mails[0]['body']);
    }

    public function test_decision_link_points_at_the_decision(): void
    {
        $this->assertSame('sent', cdcf_review_deliver_member_email(7, 3));
        $this->assertStringContainsString($this->base() . '/it/review/40#decision', $this->mails[0]['body']);
    }

    public function test_new_submission_link_opens_the_workspace(): void
    {
        $this->event = ['id' => 3, 'project_id' => 40, 'type' => 'submission_received', 'actor_user_id' => null, 'entry_id' => null, 'data' => [], 'created_at' => 'x'];

        $this->assertSame('sent', cdcf_review_deliver_member_email(7, 3));
        $this->assertMatchesRegularExpression('#/it/review/40\s#', $this->mails[0]['body']);
    }

    public function test_send_time_checks_skip_without_failing(): void
    {
        $this->assertSame('skipped', cdcf_review_deliver_member_email(7, 999), 'event gone');
        $this->assertSame('skipped', cdcf_review_deliver_member_email(55, 3), 'no longer a member');
        $this->users[9]['email'] = 'not-an-address';
        $this->assertSame('skipped', cdcf_review_deliver_member_email(9, 3), 'no valid address');
        $this->event['type'] = 'review_posted';
        $this->assertSame('skipped', cdcf_review_deliver_member_email(7, 3), 'type not emailed by default');
        $this->assertSame([], $this->mails);
    }

    public function test_a_project_no_longer_there_sends_nothing(): void
    {
        Functions\when('get_post')->justReturn(null);

        $this->assertSame('skipped', cdcf_review_deliver_member_email(7, 3));
        $this->assertSame([], $this->mails);
    }

    public function test_a_deleted_actor_is_named_generically(): void
    {
        $this->event['actor_user_id'] = 55;

        cdcf_review_deliver_member_email(8, 3);

        $this->assertStringContainsString('Someone recorded the decision', $this->mails[0]['body']);
    }

    public function test_mail_failure_is_failed_and_logs_no_address(): void
    {
        Functions\when('wp_mail')->justReturn(false);
        $logs = [];
        Patchwork\redefine('error_log', function (string $m) use (&$logs): bool {
            $logs[] = $m;
            return true;
        });

        $this->assertSame('failed', cdcf_review_deliver_member_email(7, 3));
        $this->assertNotEmpty($logs);
        $this->assertStringNotContainsString('tech@example.org', implode("\n", $logs));
    }

    public function test_a_throwing_mailer_never_fails_the_request_and_the_rest_still_send(): void
    {
        Functions\when('wp_mail')->alias(function (string $to, string $subject, string $body): bool {
            if ($to === 'tech@example.org') {
                throw new RuntimeException('smtp down for tech@example.org');
            }
            $this->mails[] = compact('to', 'subject', 'body');
            return true;
        });
        $logs = [];
        Patchwork\redefine('error_log', function (string $m) use (&$logs): bool {
            $logs[] = $m;
            return true;
        });

        cdcf_review_email_members_on_event(3, 40, 'decision_recorded', 8, null, ['decision' => 'cdcf']);

        $this->assertSame(['eccl@example.org'], array_column($this->mails, 'to'));
        $this->assertNotEmpty($logs);
        $this->assertStringNotContainsString('tech@example.org', implode("\n", $logs), 'exception text is never logged');
    }

    public function test_user_language(): void
    {
        $this->assertSame('it', cdcf_review_user_language(7));
        $this->assertSame('en', cdcf_review_user_language(9));
    }

    public function test_event_hook_also_pushes_once_per_recipient(): void
    {
        cdcf_review_email_members_on_event(3, 40, 'decision_recorded', 8, null, ['decision' => 'cdcf']);

        $this->assertSame([[7, 3], [9, 3]], $this->pushed);
    }

    /** @dataProvider bellOnlyEmailTypes */
    public function test_every_other_bell_event_is_pushed_but_not_emailed(string $type): void
    {
        cdcf_review_email_members_on_event(3, 40, $type, 8, 5, []);

        $this->assertSame([[7, 3], [9, 3]], $this->pushed);
        $this->assertSame([], $this->mails);
    }

    /** @return array<string, array{string}> */
    public static function bellOnlyEmailTypes(): array
    {
        $types = ['review_posted', 'review_edited', 'vote_changed', 'discussion_posted', 'attachment_added', 'question_sent'];
        return array_combine($types, array_map(static fn(string $t): array => [$t], $types));
    }

    public function test_a_reply_is_emailed_to_the_review_author_and_pushed_to_everyone_else_too(): void
    {
        Functions\when('cdcf_review_reply_parent_author')->justReturn(7);
        $this->event = ['id' => 3, 'project_id' => 40, 'type' => 'reply_posted', 'actor_user_id' => 8, 'entry_id' => 5, 'data' => [], 'created_at' => 'x'];

        cdcf_review_email_members_on_event(3, 40, 'reply_posted', 8, 5, []);

        $this->assertSame(['tech@example.org'], array_column($this->mails, 'to'));
        $this->assertSame([[7, 3], [9, 3]], $this->pushed);
    }

    public function test_a_throwing_push_still_emails_every_recipient(): void
    {
        $this->pushThrows = true;
        Patchwork\redefine('error_log', static fn(string $msg): bool => true);
        Functions\when('cdcf_review_send_member_email')->alias(function (int $uid, int $eid): string {
            $this->mails[] = ['to' => $uid];
            return 'sent';
        });

        cdcf_review_email_members_on_event(3, 40, 'decision_recorded', 8, null, ['decision' => 'cdcf']);

        $this->assertSame([7, 9], array_column($this->mails, 'to'));
        $this->assertCount(2, $this->pushed);
    }

    public function test_every_email_goes_out_before_any_push(): void
    {
        $order = [];
        Functions\when('cdcf_review_send_member_email')->alias(function (int $uid) use (&$order): string {
            $order[] = "email $uid";
            return 'sent';
        });
        Functions\when('cdcf_push_send_review')->alias(function (int $uid) use (&$order): string {
            $order[] = "push $uid";
            return 'queued';
        });

        cdcf_review_email_members_on_event(3, 40, 'decision_recorded', 8, null, ['decision' => 'cdcf']);

        $this->assertSame(['email 7', 'email 9', 'push 7', 'push 9'], $order);
    }

    public function test_a_backfilled_event_neither_emails_nor_pushes(): void
    {
        cdcf_review_email_members_on_event(3, 40, 'admin_override', null, null, ['backfill' => true]);

        $this->assertSame([], $this->pushed);
        $this->assertSame([], $this->mails);
    }

    public function test_the_event_s_pushes_share_one_inline_budget(): void
    {
        $budgets = [];
        Functions\when('cdcf_push_send_review')->alias(function (int $uid, int $eid, ?CDCF_Push_Inline_Budget $budget = null) use (&$budgets): string {
            $budgets[] = $budget;
            return 'sent';
        });

        cdcf_review_email_members_on_event(3, 40, 'decision_recorded', 8, null, ['decision' => 'cdcf']);

        $this->assertCount(2, $budgets);
        $this->assertInstanceOf(CDCF_Push_Inline_Budget::class, $budgets[0]);
        $this->assertSame($budgets[0], $budgets[1]);
    }
}
