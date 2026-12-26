<?php

declare(strict_types=1);

use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\TestWith;

/** Tests for includes/handlers/comments.php. */
final class CommentsHandlerTest extends CommentsTestCase
{
    private int $me = 0;
    /** @var list<int> */
    private array $told = [];

    protected function setUp(): void
    {
        parent::setUp();
        Functions\when('get_current_user_id')->alias(fn(): int => $this->me);
        Functions\when('clean_comment_cache')->justReturn(null);
        Functions\when('cdcf_comment_added')->alias(function (WP_Comment $c): void {
            $this->told[] = (int) $c->comment_ID;
        });
    }

    /** @param array<string, mixed> $params */
    private function request(array $params): WP_REST_Request
    {
        $r = new WP_REST_Request();
        foreach ($params as $key => $value) {
            $r->set_param($key, $value);
        }
        return $r;
    }

    private function post_comment(int $post, string $text, int $reply_to = 0): mixed
    {
        return cdcf_rest_comments_add($this->request(['post' => $post, 'text' => $text, 'reply_to' => $reply_to]));
    }

    public function test_a_visitor_reads_but_does_not_write(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, '1', [], 60, 'Hi');
        $answer = cdcf_rest_comments_get($this->request(['post' => self::ARTICLE]));
        $data = $answer->get_data();
        $this->assertSame([$id], array_column($data['comments'], 'id'));
        unset($data['comments']);
        $this->assertSame(
            ['open' => true, 'can' => ['write' => false, 'moderate' => false], 'name_needed' => false, 'waiting_max' => 3],
            $data
        );
        $this->assertSame('private, no-store', $answer->get_headers()['Cache-Control']);
    }

    public function test_what_a_signed_in_person_may_do(): void
    {
        foreach ([[self::RITA, false, false], [self::ED, true, false], [self::UNNAMED, false, true]] as [$who, $moderate, $name]) {
            $this->me = $who;
            $data = cdcf_rest_comments_get($this->request(['post' => self::ARTICLE]))->get_data();
            $this->assertSame([['write' => true, 'moderate' => $moderate], $name], [$data['can'], $data['name_needed']]);
        }
        $this->posts[self::ARTICLE]->comment_status = 'closed';
        $data = cdcf_rest_comments_get($this->request(['post' => self::ARTICLE]))->get_data();
        $this->assertSame([false, false], [$data['open'], $data['can']['write']]);
    }

    public function test_a_translation_shows_and_adds_to_its_originals_conversation(): void
    {
        $this->me = self::ANN;
        $answer = $this->post_comment(self::ITALIAN, 'Ciao');
        $this->assertSame(201, $answer->get_status());
        $added = $answer->get_data()['added'];
        $this->assertSame([$added], $this->told);
        $this->assertSame([self::ARTICLE, 'it'], [(int) $this->comments->rows[$added]->comment_post_ID, $this->comments->meta[$added]['_cdcf_comment_lang']]);
        $this->assertSame([$added], array_column($answer->get_data()['comments'], 'id'));
        $this->assertSame([$added], array_column(cdcf_rest_comments_get($this->request(['post' => self::ARTICLE]))->get_data()['comments'], 'id'));
    }

    public function test_a_repeated_request_tells_nobody_again(): void
    {
        $this->me = self::RITA;
        $first = $this->post_comment(self::ARTICLE, 'Hi')->get_data()['added'];
        $this->assertSame($first, $this->post_comment(self::ARTICLE, 'Hi')->get_data()['added']);
        $this->assertSame([$first], $this->told);
    }

    #[TestWith(['draft', 'post'])]
    #[TestWith(['publish', 'page'])]
    public function test_a_draft_or_page_has_none(string $status, string $type): void
    {
        $this->posts[8] = $this->post(8, $status, $type);
        $this->me = self::ED;
        $this->assertRefused(404, 'article_not_found', cdcf_rest_comments_get($this->request(['post' => 8])));
        $this->assertRefused(404, 'article_not_found', $this->post_comment(8, 'Hi'));
    }

    public function test_a_refusal_is_passed_on(): void
    {
        $this->me = self::RITA;
        $this->assertRefused(400, 'empty_comment', $this->post_comment(self::ARTICLE, ''));
        $this->assertSame([], $this->told);
    }

    public function test_every_change_answers_with_the_conversation(): void
    {
        $this->me = self::ANN;
        $id = $this->comments->add(self::RITA, self::ARTICLE, '0');
        $data = cdcf_rest_comments_moderate($this->request(['id' => $id, 'action' => 'approve']))->get_data();
        $this->assertSame([false], array_column($data['comments'], 'waiting'));
        $this->assertTrue($data['can']['moderate']);

        $data = cdcf_rest_comments_delete($this->request(['id' => $id]))->get_data();
        $this->assertSame([], $data['comments']);
        $this->assertRefused(404, 'comment_not_found', cdcf_rest_comments_delete($this->request(['id' => $id])));
        $this->assertRefused(404, 'comment_not_found', cdcf_rest_comments_moderate($this->request(['id' => 99, 'action' => 'spam'])));
    }

    /** The answer to a deletion is no way around a password or a withdrawal. */
    #[TestWith(['secret', 'publish', 'publish', 0])]
    #[TestWith(['', 'draft', 'draft', 0])]
    #[TestWith(['', 'draft', 'publish', 1])]
    public function test_deleting_shows_only_a_public_conversation(string $password, string $original, string $translation, int $seen): void
    {
        $this->comments->add(self::SAM, self::ARTICLE);
        [$first, $second] = [$this->comments->add(self::RITA, self::ARTICLE), $this->comments->add(self::ANN, self::ARTICLE)];
        $this->posts[self::ARTICLE]->post_password = $password;
        $this->posts[self::ARTICLE]->post_status = $original;
        $this->posts[self::ITALIAN]->post_status = $translation;
        $this->me = self::RITA;
        $this->assertCount($seen * 2, cdcf_rest_comments_delete($this->request(['id' => $first]))->get_data()['comments']);
        $this->assertArrayNotHasKey($first, $this->comments->rows);
        $this->me = self::ANN;
        $this->assertCount(1, cdcf_rest_comments_delete($this->request(['id' => $second]))->get_data()['comments'], 'its author moderates it');
    }

    public function test_the_public_name(): void
    {
        Functions\when('wp_update_user')->justReturn(9);
        $this->me = self::UNNAMED;
        $this->assertSame(['name' => 'Nina'], cdcf_rest_public_name($this->request(['name' => 'Nina']))->get_data());
        $this->assertRefused(400, 'invalid_name', cdcf_rest_public_name($this->request(['name' => 'x@y'])));
    }
}
