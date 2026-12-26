<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/** Tests for includes/notices/notice-emails.php. */
final class NoticeEmailsTest extends TestCase
{
    private array $mails = [];
    private array $queued = [];
    private array $logs = [];
    /** @var array<int, array> */
    private array $prefs = [];
    private bool $queueUp = true;
    private bool $mailWorks = true;
    private string|false $status = 'publish';
    private string $email = 'reader@example.org';
    /** @var list<int> */
    private array $translationRecipients = [3];
    private FakeWpdb $wpdb;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->mails = $this->queued = $this->logs = [];
        $this->prefs = [3 => ['articles' => ['email' => true], 'translations' => ['email' => true]]];
        $GLOBALS['wpdb'] = $this->wpdb = new FakeWpdb();
        Functions\when('get_user_meta')->alias(fn(int $uid, string $key) => $key === CDCF_NOTIFICATION_PREFS_META ? ($this->prefs[$uid] ?? '') : '');
        Functions\when('cdcf_reader_language')->justReturn('it');
        Functions\when('site_url')->justReturn('https://cms.example.org');
        Functions\when('cdcf_translation_notice_recipients')->alias(fn() => $this->translationRecipients);
        Functions\when('get_post_status')->alias(fn() => $this->status);
        Functions\when('get_userdata')->alias(function (int $uid) {
            $u = new WP_User($uid);
            $u->user_email = $this->email;
            return $u;
        });
        Functions\when('is_email')->alias(static fn($e) => str_contains((string) $e, '@'));
        Functions\when('wp_mail')->alias(function (string $to, string $subject, string $body): bool {
            $this->mails[] = compact('to', 'subject', 'body');
            return $this->mailWorks;
        });
        Functions\when('cdcf_review_enqueue_email')->alias(function (array $p): bool {
            $this->queued[] = $p;
            return $this->queueUp;
        });
        Functions\when('error_log')->alias(function (string $m): bool {
            $this->logs[] = $m;
            return true;
        });
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function row(array $over = [], array $data = []): void
    {
        $this->wpdb->results[] = $over + [
            'id' => 11, 'user_id' => 3, 'kind' => 'new_article', 'post_id' => 77,
            'data' => json_encode($data + ['title' => 'Hello', 'lang' => 'de', 'link' => 'https://www.example.org/it/blog/x']),
        ];
    }

    public function test_only_readers_who_asked_are_queued_and_only_ids(): void
    {
        cdcf_notice_send_emails('new_article', 77, [3, 4], [3 => 11, 4 => 12]);

        $this->assertSame([['notice' => ['user_id' => 3, 'notice_id' => 11]]], $this->queued);
        $this->assertSame([], $this->mails);
    }

    public function test_the_email_is_in_the_reader_s_language_with_the_settings_link(): void
    {
        $this->row();

        $this->assertSame('sent', cdcf_notice_deliver_email(3, 11));
        $this->assertSame('reader@example.org', $this->mails[0]['to']);
        $this->assertSame('Nuovo articolo: Hello', $this->mails[0]['subject']);
        $this->assertStringContainsString('https://www.example.org/it/blog/x', $this->mails[0]['body']);
        $this->assertStringEndsWith(cdcf_notification_settings_url('it'), $this->mails[0]['body']);
    }

    public function test_a_substack_link_is_kept_and_a_cms_link_is_not(): void
    {
        $this->row([], ['link' => 'https://x.substack.com/p/y']);
        cdcf_notice_deliver_email(3, 11);
        $this->assertStringContainsString("https://x.substack.com/p/y\n", $this->mails[0]['body']);

        $this->row(['kind' => 'translation_failed'], ['link' => 'https://cms.example.org/team_member/x']);
        cdcf_notice_deliver_email(3, 11);
        $this->assertStringNotContainsString('cms.example.org', $this->mails[1]['body']);
        $this->assertStringContainsString(cdcf_notifications_url('it') . "\n", $this->mails[1]['body']);
        $this->assertStringContainsString('Lingua: Deutsch', $this->mails[1]['body']);
    }

    public function test_what_no_longer_applies_is_skipped(): void
    {
        $this->assertSame('skipped', cdcf_notice_deliver_email(3, 11), 'gone');
        $this->row(['user_id' => 9]);
        $this->assertSame('skipped', cdcf_notice_deliver_email(3, 11), 'someone else\'s');
        $this->row();
        $this->status = 'draft';
        $this->assertSame('skipped', cdcf_notice_deliver_email(3, 11), 'article withdrawn');
        $this->row(['kind' => 'translation_complete']);
        $this->status = false;
        $this->assertSame('skipped', cdcf_notice_deliver_email(3, 11), 'item deleted');
        $this->status = 'publish';
        $this->row(['kind' => 'translation_complete']);
        $this->translationRecipients = [4];
        $this->assertSame('skipped', cdcf_notice_deliver_email(3, 11), 'no longer told about this item');
        $this->row();
        $this->email = 'none';
        $this->assertSame('skipped', cdcf_notice_deliver_email(3, 11), 'no valid address');
        $this->email = 'reader@example.org';
        $this->row();
        $this->prefs = [];
        $this->assertSame('skipped', cdcf_notice_deliver_email(3, 11), 'turned off while queued');
        $this->assertSame([], $this->mails);
    }

    public function test_a_failed_send_is_retried_by_the_job_and_logs_no_address(): void
    {
        $this->mailWorks = false;
        $this->row();

        $error = null;
        try {
            (new CDCF_Review_Email_Job(['notice' => ['user_id' => 3, 'notice_id' => 11]]))->execute();
        } catch (RuntimeException $e) {
            $error = $e;
        }
        $this->assertNotNull($error, 'the job should throw');
        $this->assertStringNotContainsString('reader@example.org', $error->getMessage() . implode('', $this->logs));
    }

    public function test_without_the_queue_sending_stops_when_the_time_is_up(): void
    {
        $this->queueUp = false;
        $all = array_fill_keys([3, 4, 5, 6], ['articles' => ['email' => true]]);
        $this->prefs = $all;
        $sent = [];
        Functions\when('cdcf_notice_deliver_email')->alias(function (int $uid) use (&$sent): string {
            $sent[] = $uid;
            if ($uid === 3) {
                throw new RuntimeException('smtp for reader@example.org');
            }
            return 'sent';
        });
        $clock = [100.0, 100.0, 102.0, 105.5, 106.0];
        Functions\when('cdcf_push_clock')->alias(function () use (&$clock): float {
            return array_shift($clock) ?? 200.0;
        });

        cdcf_notice_send_emails('new_article', 77, [3, 4, 5, 6], [3 => 11, 4 => 12, 5 => 13, 6 => 14]);

        $this->assertSame([3, 4], $sent);
        $this->assertCount(1, $this->queued, 'the queue is tried once');
        $this->assertSame(['[cdcf-notice] email raised an error', '[cdcf-notice] inline email time budget spent; 2 emails skipped'], $this->logs);
    }

    public function test_a_failed_read_is_retried_not_taken_for_a_missing_notice(): void
    {
        $this->wpdb->last_error = 'Lost connection to MySQL server for SELECT secret';

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('a notification could not be read');
        (new CDCF_Review_Email_Job(['notice' => ['user_id' => 3, 'notice_id' => 11]]))->execute();
    }

    public function test_an_inline_email_gets_a_connection_with_a_deadline_only_for_itself(): void
    {
        $own    = new \PHPMailer\PHPMailer\SMTP();
        $mailer = new class ($own) {
            public function __construct(private \PHPMailer\PHPMailer\SMTP $smtp)
            {
            }
            public function getSMTPInstance(): \PHPMailer\PHPMailer\SMTP
            {
                return $this->smtp;
            }
            public function setSMTPInstance(\PHPMailer\PHPMailer\SMTP $smtp): void
            {
                $this->smtp = $smtp;
            }
        };
        $limit = null;
        Functions\when('add_action')->alias(function (string $hook, callable $fn) use (&$limit): bool {
            $this->assertSame('phpmailer_init', $hook);
            $limit = $fn;
            return true;
        });
        Functions\when('remove_action')->alias(function (string $hook, callable $fn) use (&$limit): bool {
            $this->assertSame($limit, $fn);
            $limit = null;
            return true;
        });
        $during = null;
        Functions\when('cdcf_notice_deliver_email')->alias(function () use (&$limit, &$during, $mailer): string {
            $limit($mailer);
            $during = $mailer->getSMTPInstance();
            throw new RuntimeException('timed out');
        });

        $error = null;
        try {
            cdcf_notice_deliver_email_inline(3, 11, 1002.4);
        } catch (RuntimeException $e) {
            $error = $e->getMessage();
        }

        $this->assertSame('timed out', $error, 'the failure reaches the caller');
        $this->assertNotNull($during);
        $this->assertNotSame($own, $during);
        $this->assertSame($own, $mailer->getSMTPInstance(), 'the connection is put back');
        $this->assertNull($limit, 'the hook is removed');
    }

    public function test_the_answers_of_a_slow_mail_server_share_one_deadline(): void
    {
        $now = 1000.0;
        Functions\when('cdcf_push_clock')->alias(static function () use (&$now): float {
            return $now;
        });
        $smtp = cdcf_smtp_until(1005.0);

        $this->assertTrue($smtp->connect('mail.example.org', 465, 300));
        $this->assertSame(5, $smtp->connectTimeout);
        foreach ([[1000.0, 5], [1002.0, 3], [1004.5, 1]] as [$now, $limit]) {
            $this->assertSame('250 OK', $smtp->read());
            $this->assertSame([$limit, $limit], [$smtp->Timeout, $smtp->Timelimit]);
        }
        $now = 1005.0;
        $this->assertSame('', $smtp->read(), 'no more waiting once the time is up');
        $this->assertFalse($smtp->connect('mail.example.org', 465, 300));
    }

    public function test_a_comment_notice_is_sent_only_while_it_is_true(): void
    {
        $this->prefs = [];
        // Approved meanwhile, or the reader is no longer a moderator.
        foreach ([['0', true, 'sent'], ['1', true, 'skipped'], ['0', false, 'skipped']] as [$approved, $moderates, $outcome]) {
            Functions\when('user_can')->justReturn($moderates);
            Functions\when('get_post')->justReturn(null);
            Functions\when('get_comment')->justReturn(new WP_Comment(['comment_approved' => $approved]));
            $this->row(['kind' => 'comment_waiting'], ['comment' => 5]);
            $this->assertSame($outcome, cdcf_notice_deliver_email(3, 11));
        }
        $this->assertCount(1, $this->mails);
        $this->assertStringContainsString('"Hello"', $this->mails[0]['body']);
    }

    public function test_every_language_has_every_kind(): void
    {
        $all = cdcf_notice_email_strings();
        $this->assertSame(cdcf_reader_languages(), array_keys($all));
        foreach ($all as $lang => $kinds) {
            $this->assertSame(['new_article', 'translation_complete', 'translation_failed', ...CDCF_COMMENT_NOTICES], array_keys($kinds), $lang);
            foreach ($kinds as $t) {
                $this->assertStringContainsString('{title}', $t['subject']);
                $this->assertStringContainsString('{link}', $t['body']);
                $this->assertStringEndsWith('{settings}', $t['body']);
            }
        }
    }
}
