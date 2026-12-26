<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\TestWith;
use PHPUnit\Framework\TestCase;

/** Tests for includes/comments/lockdown.php. */
final class CommentLockdownTest extends TestCase
{
    private bool $moderator = false;
    private bool $signed_in = false;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('current_user_can')->alias(fn(string $cap): bool => $cap === 'moderate_comments' && $this->moderator);
        Functions\when('is_user_logged_in')->alias(fn(): bool => $this->signed_in);
        Functions\when('rest_convert_error_to_response')->alias(static fn(WP_Error $error): WP_REST_Response => new WP_REST_Response(
            ['code' => $error->get_error_code(), 'message' => $error->get_error_message()],
            $error->get_error_data()['status']
        ));
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    public function test_a_comment_made_the_wordpress_way_is_refused(): void
    {
        $error = cdcf_refuse_wp_comment();
        $this->assertSame(['comments_on_website', 403], [$error->get_error_code(), $error->get_error_data()['status']]);
    }

    /** WPGraphQL lets a comment's writer change it, which would skip the approval. */
    public function test_a_comment_can_be_changed_by_moderators_only(): void
    {
        $data = ['comment_content' => 'x', 'comment_author' => 'Rita', 'comment_author_email' => 'rita@example.org', 'comment_author_url' => 'https://x', 'comment_author_IP' => '10.0.0.1'];
        $error = cdcf_guard_comment_change($data);
        $this->assertInstanceOf(WP_Error::class, $error);
        $this->assertSame(['comments_on_website', 403], [$error->get_error_code(), $error->get_error_data()['status']]);

        $this->moderator = true;
        $this->assertSame(
            ['comment_content' => 'x', 'comment_author' => '', 'comment_author_email' => '', 'comment_author_url' => '', 'comment_author_IP' => ''],
            cdcf_guard_comment_change($data),
            'nothing about the writer is stored'
        );
        $earlier = new WP_Error('earlier', 'x');
        $this->assertSame($earlier, cdcf_guard_comment_change($earlier));
    }

    public function test_graphql_has_no_comment_mutations(): void
    {
        $this->assertSame(
            ['other', 'createComment', 'updateComment', 'deleteComment', 'restoreComment'],
            cdcf_exclude_comment_mutations(['other'])
        );
    }

    /** A batch request can only handle an answer, not an error. */
    private function assertRefused(string $code, int $status, mixed $answer): void
    {
        $this->assertInstanceOf(WP_REST_Response::class, $answer);
        $this->assertSame([$code, $status], [$answer->get_data()['code'], $answer->get_status()]);
    }

    private function ask(string $route, string $method = 'GET'): mixed
    {
        $request = new WP_REST_Request();
        $request->set_method($method);
        $request->set_route($route);
        return cdcf_guard_comment_routes(null, null, $request);
    }

    #[TestWith(['/wp/v2/comments', false, 401])]
    #[TestWith(['/wp/v2/comments/5', false, 401])]
    #[TestWith(['/wp/v2/comments', true, 403])]
    // WordPress finds its routes in any letter case.
    #[TestWith(['/wp/v2/Comments', false, 401])]
    #[TestWith(['/WP/v2/comments/5', false, 401])]
    public function test_the_comment_list_is_for_moderators(string $route, bool $signed_in, int $status): void
    {
        $this->signed_in = $signed_in;
        $this->assertRefused('rest_forbidden', $status, $this->ask($route));

        $this->moderator = true;
        $this->assertNull($this->ask($route));
    }

    /** A comment's text is changed in wp-admin only, by moderators too. */
    #[TestWith(['POST'])]
    #[TestWith(['PUT'])]
    #[TestWith(['PATCH'])]
    #[TestWith(['DELETE'])]
    public function test_rest_writes_no_comment_even_for_moderators(string $method): void
    {
        $this->signed_in = $this->moderator = true;
        foreach (['/wp/v2/comments', '/wp/v2/Comments/5'] as $route) {
            $this->assertRefused('comments_on_website', 403, $this->ask($route, $method));
        }
        $this->assertNull($this->ask('/wp/v2/posts/5', $method));
    }

    #[TestWith(['HEAD'])]
    #[TestWith(['OPTIONS'])]
    public function test_moderators_may_ask_about_the_list(string $method): void
    {
        $this->moderator = true;
        $this->assertNull($this->ask('/wp/v2/comments', $method));
    }

    #[TestWith(['/wp/v2/posts'])]
    #[TestWith(['/wp/v2/comments-x'])]
    #[TestWith(['/cdcf/v1/article-comments/5'])]
    public function test_other_routes_are_left_alone(string $route): void
    {
        $this->assertNull($this->ask($route));
    }

    public function test_an_answer_given_before_stays(): void
    {
        $request = new WP_REST_Request();
        $request->set_route('/wp/v2/comments');
        $this->assertSame('earlier', cdcf_guard_comment_routes('earlier', null, $request));
        // WordPress takes an empty one for none, and goes on.
        foreach ([false, 0, '', []] as $empty) {
            $this->assertRefused('rest_forbidden', 401, cdcf_guard_comment_routes($empty, null, $request));
        }
    }

    /** wp.getComments would list the approved ones to any account. */
    public function test_xmlrpc_has_neither_comments_nor_pingbacks(): void
    {
        $closed = [
            'pingback.ping', 'pingback.extensions.getPingbacks', 'wp.getCommentCount', 'wp.getComment', 'wp.getComments',
            'wp.deleteComment', 'wp.editComment', 'wp.newComment', 'wp.getCommentStatusList',
        ];
        $this->assertSame(['wp.getPosts' => 'x'], cdcf_remove_comment_methods(array_fill_keys($closed, 'a') + ['wp.getPosts' => 'x']));
        $this->assertSame(['Vary' => 'Accept'], cdcf_remove_pingback_header(['X-Pingback' => 'https://x/xmlrpc.php', 'Vary' => 'Accept']));
    }

    public function test_graphql_shows_comments_to_moderators_only(): void
    {
        $comments = new \WPGraphQL\Data\Connection\CommentConnectionResolver();
        $this->assertTrue(cdcf_hide_graphql_comment(false, 'CommentObject'));
        $this->assertFalse(cdcf_hide_graphql_comment(false, 'PostObject'));
        $this->assertFalse(cdcf_run_comment_connection(true, $comments));
        $this->assertTrue(cdcf_run_comment_connection(true, new stdClass()));

        $this->moderator = true;
        $this->assertFalse(cdcf_hide_graphql_comment(false, 'CommentObject'));
        $this->assertTrue(cdcf_hide_graphql_comment(true, 'CommentObject'));
        $this->assertTrue(cdcf_run_comment_connection(true, $comments));
        $this->assertFalse(cdcf_run_comment_connection(false, $comments));
    }

    /** They would show the stored name after its account is gone. */
    public function test_there_are_no_comment_feeds(): void
    {
        $answers = [];
        Functions\when('wp_die')->alias(static function ($message, $title, $args) use (&$answers): void {
            $answers[] = $args['response'];
        });
        Functions\when('is_comment_feed')->justReturn(false);
        cdcf_close_comment_feeds();
        $this->assertSame([], $answers);
        Functions\when('is_comment_feed')->justReturn(true);
        cdcf_close_comment_feeds();
        $this->assertSame([404], $answers);
    }
}
