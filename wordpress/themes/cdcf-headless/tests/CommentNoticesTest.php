<?php

declare(strict_types=1);

use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\TestWith;

/** Tests for includes/comments/notices.php. */
final class CommentNoticesTest extends CommentsTestCase
{
    /** Who is signed in. */
    private int $actor = 0;
    /** @var array<int, string> */
    private array $languages = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->comments->onTransition[] = 'cdcf_comment_on_transition';
        Functions\when('get_current_user_id')->alias(fn(): int => $this->actor);
        Functions\when('get_users')->alias(function (array $args): array {
            $this->assertSame(['capability' => 'edit_others_posts', 'fields' => 'ID'], $args);
            return [(string) self::ED];
        });
        Functions\when('get_user_meta')->alias(function ($id, $key, $single) {
            return $key === CDCF_READER_LANGUAGE_META ? ($this->languages[(int) $id] ?? '') : ($this->userMeta[(int) $id][$key] ?? '');
        });
        Functions\when('get_permalink')->alias(static fn($id): string => 'https://example.org/' . ((int) $id === self::ITALIAN ? 'it/' : '') . 'blog/a');
        Functions\when('wp_json_encode')->alias(static fn($v) => json_encode($v));
        Functions\when('do_action')->justReturn(null);
        Functions\when('error_log')->justReturn(true);
    }

    /** @return list<string> "user kind", sorted */
    private function told(): array
    {
        $told = array_map(static fn(array $i): string => "{$i['data']['user_id']} {$i['data']['kind']}", $this->db->inserts);
        sort($told);
        $this->db->inserts = [];
        return $told;
    }

    private function writes(int $user, string $status, int $answers = 0): int
    {
        $this->actor = $user;
        $id = $this->comments->add($user, self::ARTICLE, $status, $answers ? ['_cdcf_thread' => $answers, '_cdcf_answers' => $answers] : []);
        cdcf_comment_added($this->comments->rows[$id]);
        return $id;
    }

    private function decide(int $moderator, int $id, string $status): void
    {
        $this->actor = $moderator;
        $this->comments->setStatus($id, $status);
    }

    public function test_a_waiting_comment_reaches_every_moderator_once(): void
    {
        $this->writes(self::RITA, '0');
        $this->assertSame(['1 comment_waiting', '2 comment_waiting'], $this->told());

        $this->posts[self::ARTICLE]->post_author = self::ED;
        $this->writes(self::RITA, '0');
        $this->assertSame(['2 comment_waiting'], $this->told());
    }

    public function test_a_published_comment_reaches_the_author(): void
    {
        $this->writes(self::RITA, '1');
        $this->assertSame(['1 comment_posted'], $this->told());
        $this->writes(self::ANN, '1');
        $this->assertSame([], $this->told());
    }

    public function test_an_answer_reaches_the_person_answered(): void
    {
        $ritas = $this->comments->add(self::RITA, self::ARTICLE);
        $anns = $this->comments->add(self::ANN, self::ARTICLE);
        $this->writes(self::ANN, '1', $ritas);
        $this->assertSame(['3 comment_reply'], $this->told());
        $this->writes(self::SAM, '1', $ritas);
        $this->assertSame(['1 comment_posted', '3 comment_reply'], $this->told());
        $this->writes(self::SAM, '1', $anns);
        $this->assertSame(['1 comment_reply'], $this->told(), 'one notice, not two');
        $this->writes(self::RITA, '1', $ritas);
        $this->assertSame(['1 comment_posted'], $this->told(), 'answering oneself');
    }

    public function test_approving_tells_the_writer_and_the_person_answered(): void
    {
        $sams = $this->comments->add(self::SAM, self::ARTICLE);
        $id = $this->writes(self::RITA, '0', $sams);
        $this->assertSame(['1 comment_waiting', '2 comment_waiting'], $this->told());
        $this->decide(self::ED, $id, '1');
        $this->assertSame(['3 comment_approved', '4 comment_reply'], $this->told());
    }

    public function test_a_moderator_who_was_told_it_waits_is_not_told_again(): void
    {
        $anns = $this->comments->add(self::ANN, self::ARTICLE);
        $id = $this->writes(self::RITA, '0', $anns);
        $this->told();
        // Marking them read, then who holds one.
        $this->db->results = [1, ['1', '2']];
        $this->decide(self::ED, $id, '1');
        $this->assertSame(['3 comment_approved'], $this->told());
        $this->assertNotEmpty(array_filter($this->db->queries, static fn(string $q): bool =>
            str_starts_with($q, 'SELECT DISTINCT user_id FROM wp_cdcf_notifications') && str_contains($q, "kind = 'comment_waiting'")
            && str_contains($q, "{\\\"comment\\\":{$id},%")));
    }

    public function test_one_who_became_a_moderator_since_is_told_of_the_answer(): void
    {
        $eds = $this->comments->add(self::ED, self::ARTICLE);
        $id = $this->writes(self::RITA, '0', $eds);
        $this->told();
        $this->db->results = [1, ['1']];
        $this->decide(self::ANN, $id, '1');
        $this->assertSame(['2 comment_reply', '3 comment_approved'], $this->told());
    }

    public function test_one_approved_while_the_notices_were_written_waits_no_more(): void
    {
        $this->comments->onFresh = function (int $id): void {
            $this->comments->rows[$id]->comment_approved = '1';
        };
        $this->writes(self::RITA, '0');
        [$sql] = $this->markedRead();
        $this->assertStringContainsString("kind = 'comment_waiting'", $sql);

        $this->comments->onFresh = null;
        $this->writes(self::RITA, '0');
        $this->assertSame([], $this->markedRead());
    }

    public function test_nobody_is_told_twice(): void
    {
        $id = $this->writes(self::RITA, '0');
        $this->decide(self::ED, $id, '1');
        $this->told();
        foreach (['trash', '1', 'spam', '0', '1'] as $status) {
            $this->decide(self::ED, $id, $status);
        }
        $this->assertSame([], $this->told());
    }

    #[TestWith(['trash'])]
    #[TestWith(['spam'])]
    public function test_rejecting_tells_nobody(string $status): void
    {
        $id = $this->writes(self::RITA, '0');
        $this->told();
        $this->decide(self::ED, $id, $status);
        $this->assertSame([], $this->told());
    }

    public function test_approving_after_all_tells_the_writer(): void
    {
        $id = $this->writes(self::RITA, '0');
        $this->told();
        $this->decide(self::ED, $id, 'spam');
        $this->decide(self::ED, $id, '1');
        $this->assertSame(['3 comment_approved'], $this->told());
    }

    /** @return list<string> */
    private function markedRead(): array
    {
        $sql = array_values(array_filter($this->db->queries, static fn(string $q): bool => str_contains($q, 'SET read_at')));
        $this->db->queries = [];
        return $sql;
    }

    public function test_a_decision_marks_the_notice_read_for_everyone(): void
    {
        $id = $this->writes(self::RITA, '0');
        $this->markedRead();
        $this->decide(self::ED, $id, '1');
        [$sql] = $this->markedRead();
        $this->assertStringContainsString("post_id = 5 AND data LIKE '{\\\"comment\\\":{$id},%'", $sql);
        $this->assertStringContainsString("kind = 'comment_waiting'", $sql);
        $this->assertStringContainsString('read_at IS NULL', $sql);
        $this->assertStringNotContainsString('user_id', $sql);
    }

    public function test_a_comment_that_is_gone_leaves_no_unread_notices(): void
    {
        $id = $this->writes(self::RITA, '1');
        $this->markedRead();
        wp_delete_comment($id, true);
        [$sql] = $this->markedRead();
        $this->assertStringNotContainsString('kind =', $sql);
        $this->assertStringContainsString("{\\\"comment\\\":{$id},%", $sql);
    }

    public function test_the_notice_carries_the_comment_first_and_no_name_or_text(): void
    {
        $id = $this->writes(self::RITA, '1');
        $this->assertSame(
            json_encode(['comment' => $id, 'title' => 'Article 5', 'link' => "https://example.org/blog/a#comment-{$id}"]),
            $this->db->inserts[0]['data']['data']
        );
        $this->assertSame(self::ARTICLE, $this->db->inserts[0]['data']['post_id']);
    }

    public function test_the_link_is_in_the_readers_language(): void
    {
        $this->languages = [self::ANN => 'it', self::ED => 'fr'];
        $id = $this->writes(self::RITA, '0');
        $data = array_column(array_column($this->db->inserts, 'data'), 'data', 'user_id');
        $this->assertSame(["https://example.org/it/blog/a#comment-{$id}", 'Article 6'], [json_decode($data[self::ANN])->link, json_decode($data[self::ANN])->title]);
        $this->assertSame("https://example.org/blog/a#comment-{$id}", json_decode($data[self::ED])->link);

        $this->posts[self::ITALIAN]->post_status = 'draft';
        $this->db->inserts = [];
        $id = $this->writes(self::RITA, '1');
        $this->assertSame("https://example.org/blog/a#comment-{$id}", json_decode($this->db->inserts[0]['data']['data'])->link);
    }

    #[TestWith(['comment_waiting', '0', true])]
    #[TestWith(['comment_waiting', '1', false])]
    #[TestWith(['comment_posted', '1', true])]
    #[TestWith(['comment_reply', 'trash', false])]
    #[TestWith(['comment_approved', 'spam', false])]
    #[TestWith(['new_article', '1', true])]
    public function test_what_is_still_true(string $type, string $status, bool $true): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, $status);
        $this->assertSame($true, cdcf_comment_notice_still_true($type, ['comment' => $id], self::ED));
    }

    public function test_a_waiting_comment_is_for_present_moderators(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, '0');
        $true = fn(int $user): bool => cdcf_comment_notice_still_true('comment_waiting', ['comment' => $id], $user);
        $this->assertSame([true, true, false], array_map($true, [self::ANN, self::ED, self::SAM]));
    }

    /** Its title and address are no longer everybody's to know. */
    public function test_a_notice_about_a_closed_article_is_for_its_moderators(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE);
        $true = fn(int $user): bool => cdcf_comment_notice_still_true('comment_reply', ['comment' => $id], $user);
        $this->assertSame([true, true], array_map($true, [self::SAM, self::ED]));
        $this->posts[self::ARTICLE]->post_password = 'secret';
        $this->assertSame([false, true], array_map($true, [self::SAM, self::ED]));
    }

    public function test_an_erased_comments_notice_is_no_longer_true(): void
    {
        $this->assertFalse(cdcf_comment_notice_still_true('comment_posted', ['comment' => 99], self::ED));
    }

    public function test_the_list_adds_the_writers_present_name(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE);
        $former = $this->comments->add(0, self::ARTICLE);
        $item = static fn(string $kind, int $c): array => ['kind' => $kind, 'data' => ['comment' => $c, 'title' => 'T']];
        $items = cdcf_comment_notice_names([$item('comment_posted', $id), $item('comment_reply', $former), $item('comment_reply', 99), ['kind' => 'new_article', 'data' => ['title' => 'T']]], self::ANN);
        $this->assertSame(['Rita', '', '', null], array_map(static fn(array $i) => $i['data']['name'] ?? null, $items));
    }

    /** The list may be of one who was a moderator, or of a comment put aside since. */
    #[TestWith(['comment_waiting'])]
    #[TestWith(['comment_posted'])]
    #[TestWith(['comment_reply'])]
    public function test_the_writer_of_a_comment_not_public_is_named_to_moderators_only(string $kind): void
    {
        $name = function (string $status, int $reader) use ($kind): string {
            $id = $this->comments->add(self::RITA, self::ARTICLE, $status);
            return cdcf_comment_notice_names([['kind' => $kind, 'data' => ['comment' => $id]]], $reader)[0]['data']['name'];
        };
        $this->assertSame(['Rita', '', 'Rita', ''], [$name('0', self::ED), $name('0', self::SAM), $name('1', self::SAM), $name('spam', self::SAM)]);
    }

    public function test_a_closed_conversation_names_nobody_to_others(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE);
        $name = fn(int $reader): string => cdcf_comment_notice_names([['kind' => 'comment_reply', 'data' => ['comment' => $id]]], $reader)[0]['data']['name'];
        $this->posts[self::ARTICLE]->post_password = 'secret';
        $this->assertSame(['', 'Rita', 'Rita'], [$name(self::SAM), $name(self::ANN), $name(self::ED)]);
    }

    public function test_a_failure_does_not_reach_the_comment(): void
    {
        Functions\when('get_users')->alias(static fn() => throw new RuntimeException('secret'));
        $id = $this->writes(self::RITA, '0');
        $this->assertSame('0', $this->comments->rows[$id]->comment_approved);
    }

    public function test_comments_elsewhere_are_not_announced(): void
    {
        $this->posts[9] = $this->post(9, 'publish', 'page');
        $id = $this->comments->add(self::RITA, 9, '0');
        $this->decide(self::ED, $id, '1');
        $this->assertSame([], $this->told());
    }

    /** The Italian version has a password, but the conversation is public by the original. */
    public function test_a_notice_does_not_name_a_version_behind_a_password(): void
    {
        $this->languages[self::ANN] = 'it';
        $this->posts[self::ITALIAN]->post_password = 'secret';
        $this->writes(self::RITA, '1');
        $data = json_decode($this->db->inserts[0]['data']['data'], true);
        $this->assertSame('Article 5', $data['title']);
        $this->assertStringNotContainsString('/it/', $data['link']);
    }

    public function test_an_approval_that_no_longer_stands_is_not_announced(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, 'spam');
        $approved = clone $this->comments->rows[$id];
        $approved->comment_approved = '1';
        $this->actor = self::ED;
        cdcf_comment_on_transition('approved', 'unapproved', $approved);
        $this->assertSame([], $this->told());

        // One that stands is still announced.
        $this->decide(self::ED, $id, '1');
        $this->assertSame(['3 comment_approved'], $this->told());
    }

    /** The other decision marked the notices read before there were any. */
    #[TestWith(['0'])]
    #[TestWith(['1'])]
    public function test_notices_of_a_comment_put_aside_while_they_are_written_are_read(string $first): void
    {
        $id = 0;
        Functions\when('get_permalink')->alias(function () use (&$id): string {
            $id = $id ?: (int) array_key_last($this->comments->rows);
            if ($this->comments->rows[$id]->comment_approved === '1') {
                $this->comments->setStatus($id, 'spam');
            }
            return 'https://example.org/blog/a';
        });
        $written = $this->writes(self::RITA, $first);
        if ($first === '0') {
            $this->decide(self::ED, $written, '1');
        }
        $this->assertNotSame([], $this->told());
        $kinds = array_map(static fn(string $q): string => match (true) {
            str_starts_with($q, 'INSERT') => 'written',
            str_contains($q, 'SET read_at') && !str_contains($q, 'kind =') => 'all read',
            default => '',
        }, $this->db->queries);
        $this->assertSame('all read', array_values(array_filter($kinds))[count(array_filter($kinds)) - 1]);
    }

    /** Its title may be new, and is no longer for everyone. */
    public function test_a_notice_does_not_name_an_article_its_reader_cannot_open(): void
    {
        $id = $this->writes(self::RITA, '0');
        $this->told();
        $this->posts[self::ARTICLE]->post_password = 'secret';
        $this->decide(self::ED, $id, '1');
        $this->assertSame([], $this->told());
    }
}
