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

    private function read(string $route): mixed
    {
        $request = new WP_REST_Request();
        $request->set_route($route);
        return cdcf_guard_comment_reads(null, null, $request);
    }

    #[TestWith(['/wp/v2/comments', false, 401])]
    #[TestWith(['/wp/v2/comments/5', false, 401])]
    #[TestWith(['/wp/v2/comments', true, 403])]
    public function test_the_comment_list_is_for_moderators(string $route, bool $signed_in, int $status): void
    {
        $this->signed_in = $signed_in;
        $error = $this->read($route);
        $this->assertInstanceOf(WP_Error::class, $error);
        $this->assertSame(['rest_forbidden', $status], [$error->get_error_code(), $error->get_error_data()['status']]);

        $this->moderator = true;
        $this->assertNull($this->read($route));
    }

    #[TestWith(['/wp/v2/posts'])]
    #[TestWith(['/wp/v2/comments-x'])]
    #[TestWith(['/cdcf/v1/article-comments/5'])]
    public function test_other_routes_are_left_alone(string $route): void
    {
        $this->assertNull($this->read($route));
    }

    public function test_an_answer_given_before_stays(): void
    {
        $request = new WP_REST_Request();
        $request->set_route('/wp/v2/comments');
        $this->assertSame('earlier', cdcf_guard_comment_reads('earlier', null, $request));
    }

    public function test_pingbacks_are_not_offered(): void
    {
        $this->assertSame(
            ['wp.getPosts' => 'x'],
            cdcf_remove_pingback_methods(['pingback.ping' => 'a', 'pingback.extensions.getPingbacks' => 'b', 'wp.getPosts' => 'x'])
        );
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
