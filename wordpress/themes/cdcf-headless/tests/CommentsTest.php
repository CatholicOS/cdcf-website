<?php

declare(strict_types=1);

use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\TestWith;

/** Tests for includes/comments/comments.php: writing and reading. */
final class CommentsTest extends CommentsTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Functions\when('cdcf_comment_added')->justReturn(null);
    }

    private function state(WP_Comment $comment): string
    {
        return (string) $comment->comment_approved;
    }

    /** @return list<array<string, mixed>> */
    private function seenBy(int $viewer): array
    {
        return cdcf_conversation(self::ARTICLE, $viewer);
    }

    // Which article

    public function test_all_versions_share_the_originals_conversation(): void
    {
        $this->assertSame(self::ARTICLE, cdcf_commented_article(self::ARTICLE));
        $this->assertSame(self::ARTICLE, cdcf_commented_article(self::ITALIAN));
    }

    public function test_only_public_articles_have_one(): void
    {
        $this->posts[7] = $this->post(7, 'draft');
        $this->posts[8] = $this->post(8, 'publish', 'page');
        $this->assertSame([0, 0, 0], array_map('cdcf_commented_article', [7, 8, 99]));
    }

    #[TestWith([self::ARTICLE])]
    #[TestWith([self::ITALIAN])]
    public function test_an_article_behind_a_password_has_none(int $locked): void
    {
        $this->posts[$locked]->post_password = 'secret';
        $this->assertSame(0, cdcf_commented_article($locked));
        $this->assertSame(0, cdcf_commented_article(self::ITALIAN), 'nor by a version, when it is the original');
    }

    // Who waits

    public function test_a_first_comment_waits(): void
    {
        $this->assertSame('0', $this->state($this->write(self::RITA)));
    }

    public function test_an_approved_person_does_not_wait(): void
    {
        $this->comments->add(self::RITA, 77);
        $this->assertSame('1', $this->state($this->write(self::RITA)));
    }

    #[TestWith([self::ANN])]
    #[TestWith([self::ED])]
    public function test_a_moderator_does_not_wait_on_their_article(int $moderator): void
    {
        $this->assertSame('1', $this->state($this->write($moderator, 'https://a.org https://b.org https://c.org')));
    }

    public function test_an_author_is_a_reader_elsewhere(): void
    {
        $this->posts[self::ARTICLE]->post_author = self::SAM;
        $this->assertSame('0', $this->state($this->write(self::ANN)));
    }

    public function test_after_spam_a_person_waits_until_approved_again(): void
    {
        $this->comments->add(self::RITA, self::ARTICLE);
        $spam = $this->comments->add(self::RITA, self::ARTICLE);
        $this->comments->setStatus($spam, 'spam');
        $next = $this->write(self::RITA, 'one');
        $this->assertSame('0', $this->state($next));

        $this->comments->setStatus((int) $next->comment_ID, '1');
        $this->assertSame('1', $this->state($this->write(self::RITA, 'two')));
    }

    #[TestWith(['https://a.org http://b.org', '1'])]
    #[TestWith(['https://a.org HTTP://b.org https://c.org', '0'])]
    public function test_more_links_than_wordpress_allows_wait(string $text, string $status): void
    {
        $this->comments->add(self::RITA, self::ARTICLE);
        $this->assertSame($status, $this->state($this->write(self::RITA, $text)));
    }

    // What is stored

    public function test_stores_no_name_and_no_addresses(): void
    {
        $this->write(self::RITA, 'Ciao', 0, 'it');
        $row = $this->comments->inserted[0];
        foreach (['comment_author', 'comment_author_email', 'comment_author_IP', 'comment_author_url', 'comment_agent'] as $field) {
            $this->assertSame('', $row[$field], $field);
        }
        $this->assertSame([self::RITA, self::ARTICLE, 'comment'], [$row['user_id'], $row['comment_post_ID'], $row['comment_type']]);
        $this->assertSame('it', $row['comment_meta']['_cdcf_comment_lang']);
    }

    public function test_text_comes_back_as_typed(): void
    {
        $text = "a <b> & \"q\" 'x' &amp; List<String> C:\\new\n\n<script>alert(1)</script> 😀";
        $comment = $this->write(self::ANN, $text);
        $this->assertStringNotContainsString('<', $comment->comment_content);
        $this->assertSame($text, cdcf_comment_plain($comment));
        $this->assertSame($text, $this->seenBy(0)[0]['text']);
    }

    public function test_text_is_tidied(): void
    {
        $this->assertSame("a\nb\n\nc", cdcf_sanitize_comment_text("  a\r\nb\n\n\n\n\nc\x07\n "));
        $this->assertSame('', cdcf_sanitize_comment_text(['a']));
    }

    // Refusals

    /** @return array<string, array{int, string, string, Closure(self): void}> */
    public static function refusals(): array
    {
        $nothing = static function (): void {};
        return [
            'empty'     => [400, 'empty_comment', " \n ", $nothing],
            'too long'  => [400, 'comment_too_long', str_repeat('é', 5001), $nothing],
            'closed'    => [403, 'comments_closed', 'Hi', static function (self $t): void {
                $t->posts[self::ARTICLE]->comment_status = 'closed';
            }],
            'no name'   => [409, 'name_needed', 'Hi', static function (self $t): void {
                $t->users[self::RITA]->display_name = 'rita@example.org';
            }],
            'a fourth waiting' => [429, 'too_many_waiting', 'Hi', static function (self $t): void {
                foreach ([1, 2, 3] as $i) {
                    $t->comments->add(self::RITA, 70 + $i, '0');
                }
            }],
            'database'  => [500, 'comment_not_saved', 'Hi', static function (self $t): void {
                $t->comments->failInsert = true;
            }],
        ];
    }

    #[DataProvider('refusals')]
    public function test_refusals(int $status, string $code, string $text, Closure $given): void
    {
        $given($this);
        $this->assertRefused($status, $code, $this->write(self::RITA, $text));
        $this->assertSame([], $this->comments->inserted);
    }

    public function test_5000_characters_are_allowed(): void
    {
        $this->assertInstanceOf(WP_Comment::class, $this->write(self::RITA, str_repeat('é', 5000)));
    }

    public function test_a_sixth_in_ten_minutes_is_refused_also_after_deleting(): void
    {
        $this->comments->add(self::RITA, self::ARTICLE);
        for ($i = 0; $i < 5; $i++) {
            $made = $this->write(self::RITA, "text $i");
            wp_delete_comment((int) $made->comment_ID, true);
        }
        $this->assertRefused(429, 'too_fast', $this->write(self::RITA, 'text 6'));

        $this->userMeta[self::RITA]['_cdcf_comment_times'] = array_map(
            static fn(int $t): int => $t - 601,
            $this->userMeta[self::RITA]['_cdcf_comment_times']
        );
        $this->assertInstanceOf(WP_Comment::class, $this->write(self::RITA, 'text 7'));
    }

    public function test_the_author_may_answer_many_readers(): void
    {
        for ($i = 0; $i < 8; $i++) {
            $this->assertInstanceOf(WP_Comment::class, $this->write(self::ANN, "answer $i"));
        }
    }

    public function test_the_limits_hold_when_two_requests_overlap(): void
    {
        $this->write(self::RITA);
        $this->assertSame(['get:cdcf_comment_3', 'release:cdcf_comment_3'], $this->db->locks);
        $this->db->grantLocks = false;
        $this->db->results = ['0'];
        $this->assertRefused(503, 'comment_not_saved', $this->write(self::RITA, 'other'));
    }

    // Threads

    public function test_an_answer_to_an_answer_joins_the_thread(): void
    {
        $first = $this->comments->add(self::RITA, self::ARTICLE);
        $answer = $this->write(self::ANN, 'Yes', $first);
        $again = $this->write(self::ED, 'Indeed', (int) $answer->comment_ID);
        $this->assertSame([$first, $first], [(int) $answer->comment_parent, (int) $again->comment_parent]);
        $seen = $this->seenBy(0);
        $this->assertSame([$first, $first, $first], array_column($seen, 'thread'));
        $this->assertSame(['', '', 'Ann'], array_column($seen, 'answers'));
    }

    #[TestWith(['0', self::ARTICLE])]
    #[TestWith(['spam', self::ARTICLE])]
    #[TestWith(['1', 77])]
    public function test_only_a_public_comment_of_this_article_is_answered(string $status, int $post): void
    {
        $other = $this->comments->add(self::RITA, $post, $status);
        $this->assertRefused(404, 'comment_not_found', $this->write(self::ANN, 'Hi', $other));
    }

    public function test_the_same_comment_sent_twice_is_one(): void
    {
        $first = $this->write(self::RITA, 'Same');
        $this->assertSame($first->comment_ID, $this->write(self::RITA, 'Same')->comment_ID);
        $this->assertCount(1, $this->comments->inserted);

        $this->comments->rows[(int) $first->comment_ID]->comment_date_gmt = gmdate('Y-m-d H:i:s', time() - 601);
        $this->assertNotSame($first->comment_ID, $this->write(self::RITA, 'Same')->comment_ID);
    }

    public function test_the_same_words_to_two_people_are_two(): void
    {
        [$a, $b] = [$this->comments->add(self::RITA, self::ARTICLE), $this->comments->add(self::SAM, self::ARTICLE)];
        $this->write(self::ANN, 'Thank you', $a);
        $this->write(self::ANN, 'Thank you', $b);
        $this->assertCount(2, $this->comments->inserted);
    }

    // Reading

    public function test_who_sees_what(): void
    {
        $public = $this->comments->add(self::SAM, self::ARTICLE);
        $waiting = $this->comments->add(self::RITA, self::ARTICLE, '0');
        $this->comments->add(self::RITA, self::ARTICLE, 'spam');
        $this->comments->add(self::RITA, self::ARTICLE, 'trash');
        $ids = fn(int $viewer): array => array_column($this->seenBy($viewer), 'id');
        $this->assertSame([$public], $ids(0));
        $this->assertSame([$public], $ids(self::SAM));
        foreach ([self::RITA, self::ANN, self::ED] as $viewer) {
            $this->assertSame([$public, $waiting], $ids($viewer));
        }
    }

    public function test_an_entry(): void
    {
        $id = $this->comments->add(self::ANN, self::ARTICLE, '1', ['_cdcf_comment_lang' => 'it'], 0, 'Ciao');
        $this->comments->rows[$id]->comment_date_gmt = '2026-12-26 10:00:00';
        $this->assertSame([[
            'id' => $id, 'thread' => $id, 'name' => 'Ann', 'is_author' => true, 'mine' => true, 'waiting' => false,
            'deleted' => false, 'lang' => 'it', 'date' => '2026-12-26T10:00:00Z', 'text' => 'Ciao', 'answers' => '',
        ]], $this->seenBy(self::ANN));
        $this->assertFalse($this->seenBy(0)[0]['mine']);
    }

    public function test_threads_are_in_order_with_their_answers(): void
    {
        $a = $this->comments->add(self::RITA, self::ARTICLE);
        $b = $this->comments->add(self::SAM, self::ARTICLE);
        $a1 = $this->comments->add(self::ANN, self::ARTICLE, '1', ['_cdcf_thread' => $a, '_cdcf_answers' => $a]);
        $this->assertSame([$a, $a1, $b], array_column($this->seenBy(0), 'id'));
    }

    public function test_a_former_member_and_an_address_have_no_name(): void
    {
        $this->comments->add(0, self::ARTICLE);
        $this->comments->add(44, self::ARTICLE);
        $this->comments->add(self::UNNAMED, self::ARTICLE);
        $this->assertSame(['', '', ''], array_column($this->seenBy(0), 'name'));
        $this->assertFalse($this->seenBy(0)[0]['mine']);
    }

    #[TestWith(['trash'])]
    #[TestWith(['spam'])]
    #[TestWith(['0'])]
    #[TestWith(['erased'])]
    public function test_a_thread_outlives_its_first_comment(string $fate): void
    {
        $first = $this->comments->add(self::RITA, self::ARTICLE, '1', [], 9, 'secret');
        $answer = $this->comments->add(self::ANN, self::ARTICLE, '1', ['_cdcf_thread' => $first, '_cdcf_answers' => $first]);
        $lonely = $this->comments->add(self::SAM, self::ARTICLE);
        foreach ([$first, $lonely] as $id) {
            $fate === 'erased' ? wp_delete_comment($id, true) : $this->comments->setStatus($id, $fate);
        }
        $seen = $this->seenBy(0);
        $this->assertSame([$first, $answer], array_column($seen, 'id'));
        $this->assertSame([true, '', '', false], [$seen[0]['deleted'], $seen[0]['name'], $seen[0]['text'], $seen[0]['mine']]);
        $this->assertSame([$first, false, ''], [$seen[1]['thread'], $seen[1]['deleted'], $seen[1]['answers']]);

        $next = $this->write(self::ED, 'Go on', $answer);
        $this->assertSame($first, end($this->comments->meta)['_cdcf_thread'], (string) $next->comment_ID);
    }

    /** WordPress stores a name escaped, but the website shows it as text. */
    public function test_a_name_is_given_as_it_was_typed(): void
    {
        $this->users[self::RITA]->display_name = 'Tom &amp; Ann';
        $this->assertSame('Tom & Ann', cdcf_public_name(self::RITA));
        $this->users[self::RITA]->display_name = 'tom&#64;example.org';
        $this->assertSame('', cdcf_public_name(self::RITA), 'an address is no name, however it is stored');
    }

    /** Else an answer would stand as a thread of its own. */
    #[TestWith(['_cdcf_thread'])]
    #[TestWith(['_cdcf_answers'])]
    public function test_an_answer_stored_in_part_is_taken_back(string $lost): void
    {
        $sams = $this->comments->add(self::SAM, self::ARTICLE);
        $this->comments->loseMeta = $lost;
        $this->assertRefused(500, 'comment_not_saved', $this->write(self::ANN, 'Hello', $sams));
        $this->assertSame([$sams], array_keys($this->comments->rows));
        $this->assertSame([], $this->userMeta[self::ANN]['_cdcf_comment_times'] ?? []);
    }

    public function test_one_sent_while_an_earlier_one_became_spam_waits(): void
    {
        $this->comments->add(self::RITA, self::ARTICLE);
        $this->comments->onInsert = fn() => $this->userMeta[self::RITA]['_cdcf_comments_distrusted'] = '1';
        $this->assertSame('0', $this->write(self::RITA)->comment_approved);
        $this->comments->onInsert = null;
        $this->assertSame('1', $this->write(self::ANN)->comment_approved);
    }

    /** Whatever goes wrong afterwards, nothing is public that should wait. */
    public function test_every_comment_is_stored_as_one_that_waits(): void
    {
        $this->assertSame('1', $this->write(self::ANN)->comment_approved);
        $this->assertSame(0, $this->comments->inserted[0]['comment_approved']);
    }

    public function test_one_that_cannot_be_published_waits(): void
    {
        $this->comments->add(self::RITA, self::ARTICLE);
        $this->comments->failStatus = true;
        $made = $this->write(self::RITA);
        $this->assertSame('0', $made->comment_approved);
        $this->assertArrayHasKey((int) $made->comment_ID, $this->comments->rows);
    }

    #[TestWith(['spam'])]
    #[TestWith(['1'])]
    public function test_a_decision_made_while_it_was_being_stored_stands(string $decision): void
    {
        $this->comments->add(self::RITA, self::ARTICLE);
        $this->comments->onPublish = fn(int $id) => $this->comments->setStatus($id, $decision);
        $made = $this->write(self::RITA);
        $this->assertSame($decision, $made->comment_approved);
        $this->assertSame($decision, $this->comments->rows[(int) $made->comment_ID]->comment_approved);
    }

    public function test_one_stored_in_part_that_cannot_be_taken_back_is_not_public(): void
    {
        $this->comments->loseMeta = '_cdcf_comment_lang';
        $this->comments->failDelete = true;
        $this->assertRefused(500, 'comment_not_saved', $this->write(self::ANN));
        $this->assertSame([], $this->seenBy(0));

        $this->comments->loseMeta = '';
        $again = $this->write(self::ANN);
        $this->assertSame(['1', 2], [$again->comment_approved, (int) $again->comment_ID], 'nor given back for the same text');
    }

    public function test_an_answer_left_without_its_thread_is_not_given_back(): void
    {
        $sams = $this->comments->add(self::SAM, self::ARTICLE);
        $id = $this->comments->add(self::ANN, self::ARTICLE, '0', ['_cdcf_comment_lang' => 'en', '_cdcf_answers' => $sams], 5, 'Hello');
        $again = $this->write(self::ANN, 'Hello', $sams);
        $this->assertNotSame($id, (int) $again->comment_ID);
        $this->assertSame($again->comment_ID, $this->write(self::ANN, 'Hello', $sams)->comment_ID, 'a whole one is');
    }
}
