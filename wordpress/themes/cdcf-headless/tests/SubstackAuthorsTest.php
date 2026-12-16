<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for the public list of Substack authors
 * (includes/substack-authors.php).
 */
final class SubstackAuthorsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('absint')->alias(static fn($v): int => abs((int) $v));
        Functions\when('get_user_meta')->justReturn('marcodelpin71');
        Functions\when('get_field')->justReturn([]);
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        Mockery::close();
        parent::tearDown();
    }

    private function user(array $fields = []): object
    {
        return (object) array_merge([
            'ID'            => 38,
            'user_login'    => 'private@example.org',
            'user_nicename' => 'privateexample-org',
            'nickname'      => 'private@example.org',
            'user_email'    => 'private@example.org',
            'display_name'  => 'Marco Del Pin',
            'first_name'    => 'Marco',
            'last_name'     => 'Del Pin',
            'description'   => '',
            'user_url'      => 'https://pinesoft.dev/',
        ], $fields);
    }

    public function test_lists_users_with_a_handle_and_only_public_fields(): void
    {
        Functions\when('get_users')->justReturn([$this->user()]);

        $this->assertSame([[
            'databaseId'   => 38,
            'handle'       => 'marcodelpin71',
            'name'         => 'Marco Del Pin',
            'firstName'    => 'Marco',
            'lastName'     => 'Del Pin',
            'description'  => null,
            'url'          => 'https://pinesoft.dev/',
            'teamMemberId' => null,
        ]], cdcf_substack_authors());
    }

    public function test_never_lists_a_name_that_is_an_email_address(): void
    {
        Functions\when('get_users')->justReturn([
            $this->user(['display_name' => 'private@example.org']),
        ]);

        $this->assertSame([], cdcf_substack_authors());
    }

    public function test_never_lists_a_name_that_is_the_login(): void
    {
        Functions\when('get_users')->justReturn([
            $this->user(['user_login' => 'mdelpin', 'display_name' => 'MDelPin']),
        ]);

        $this->assertSame([], cdcf_substack_authors());
    }

    public function test_never_lists_a_user_whose_handle_is_empty(): void
    {
        Functions\when('get_users')->justReturn([$this->user()]);
        Functions\when('get_user_meta')->justReturn('');

        $this->assertSame([], cdcf_substack_authors());
    }

    /** WordPress ignores an empty top-level `meta_value`: it must be nested. */
    public function test_asks_only_for_users_with_a_handle(): void
    {
        $query = null;
        Functions\when('get_users')->alias(static function (array $args) use (&$query): array {
            $query = $args;
            return [];
        });
        cdcf_substack_authors();

        $this->assertSame(
            [['key' => 'substack_handle', 'value' => '', 'compare' => '!=']],
            $query['meta_query'] ?? null
        );
    }

    public function test_links_the_bio(): void
    {
        Functions\when('get_users')->justReturn([$this->user()]);
        Functions\when('get_field')->justReturn(['702']);

        $this->assertSame(702, cdcf_substack_authors()[0]['teamMemberId']);
    }
}
