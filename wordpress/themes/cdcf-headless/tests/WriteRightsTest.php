<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Tests for who may write through the cdcf/v1 routes that change or
 * create content (includes/write-rights.php).
 */
final class WriteRightsTest extends TestCase
{
    /** @var list<string> What the caller may do, as "capability" or "capability:id". */
    private array $rights = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('current_user_can')->alias(
            fn(string $cap, ...$args): bool => in_array(implode(':', [$cap, ...$args]), $this->rights, true)
        );
        Functions\when('get_post')->alias(static fn(int $id) => $id < 900 ? (object) ['ID' => $id] : null);
        Functions\when('get_term')->alias(static fn(int $id) => $id < 900 ? (object) ['term_id' => $id] : null);
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('get_post_type_object')->alias(
            static fn(string $type) => (object) ['cap' => (object) ['publish_posts' => "publish_{$type}"]]
        );
        Functions\when('pll_get_post_translations')->alias(
            static fn(int $id): array => $id === 10 ? ['en' => 10, 'it' => 11] : []
        );
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    private function request(array $params): WP_REST_Request
    {
        $req = new WP_REST_Request();
        foreach ($params as $k => $v) {
            $req->set_param($k, $v);
        }
        return $req;
    }

    /** @return array<string, array{callable-string, array, list<string>}> */
    public static function writes(): array
    {
        $member = ['council' => 'team_members', 'collab_post_id' => 0];
        $page   = ['edit_others_pages', 'edit_published_pages'];
        return [
            'relationship'       => ['cdcf_may_update_relationship', ['post_id' => 10], ['edit_post:10']],
            'project status'     => ['cdcf_may_update_project_status', ['post_id' => 10], ['edit_post:10', 'edit_post:11']],
            'linked posts'       => ['cdcf_may_link_translations', ['translations' => ['en' => 10, 'it' => 12]], ['edit_post:10', 'edit_post:11', 'edit_post:12']],
            'linked terms'       => ['cdcf_may_link_term_translations', ['taxonomy' => 'post_tag', 'translations' => ['en' => 3, 'it' => 4]], ['edit_term:3', 'edit_term:4']],
            'bio alone'          => ['cdcf_may_create_team_member', ['council' => ''], ['publish_team_member']],
            'bio in a council'   => ['cdcf_may_create_team_member', $member, ['publish_team_member', ...$page]],
            'bio in a collaboration' => [
                'cdcf_may_create_team_member',
                ['council' => 'academic_council', 'collab_post_id' => 10],
                ['publish_team_member', 'edit_post:10', 'edit_post:11'],
            ],
        ];
    }

    #[DataProvider('writes')]
    public function test_the_write_needs_every_right_over_its_items(string $check, array $params, array $needed): void
    {
        $this->rights = ['edit_posts', ...$needed];
        $this->assertTrue($check($this->request($params)));

        foreach ($needed as $missing) {
            $this->rights = ['edit_posts', ...array_diff($needed, [$missing])];
            $this->assertFalse($check($this->request($params)), "allowed without {$missing}");
        }

        $this->rights = $needed;
        $this->assertFalse($check($this->request($params)), 'allowed without edit_posts');
    }

    public function test_an_item_shown_on_a_page_needs_the_right_to_edit_that_page(): void
    {
        $needed = ['edit_posts', 'publish_local_group', 'edit_others_pages', 'edit_published_pages'];
        $this->rights = $needed;
        $this->assertTrue(cdcf_may_create_on_page('local_group'));

        foreach ($needed as $missing) {
            $this->rights = array_diff($needed, [$missing]);
            $this->assertFalse(cdcf_may_create_on_page('local_group'), "allowed without {$missing}");
        }
    }

    public function test_an_item_that_does_not_exist_is_left_to_the_handler(): void
    {
        $this->rights = ['edit_posts'];
        $this->assertTrue(cdcf_may_update_relationship($this->request(['post_id' => 999])));
        $this->assertTrue(cdcf_may_update_project_status($this->request(['post_id' => 999])));
        $this->assertTrue(cdcf_may_link_translations($this->request(['translations' => 'x'])));
    }
}
