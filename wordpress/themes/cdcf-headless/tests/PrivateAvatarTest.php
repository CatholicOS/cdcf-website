<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/** Tests for includes/private-avatar.php. */
final class PrivateAvatarTest extends TestCase
{
    private bool $staff = false;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $users = [
            7 => (object) ['ID' => 7, 'user_login' => 'ann@example.org'],
            8 => (object) ['ID' => 8, 'user_login' => 'bob'],
        ];
        Functions\when('current_user_can')->alias(fn(string $cap): bool => $cap === 'list_users' && $this->staff);
        Functions\when('get_userdata')->alias(static fn(int $id) => $users[$id] ?? false);
        Functions\when('get_user_by')->alias(
            static fn(string $by, string $email) => $email === 'ann@example.org' ? $users[7] : false
        );
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    public function test_the_avatar_of_a_sign_in_account_is_withheld_from_the_public(): void
    {
        foreach ([7, '7', 'ann@example.org', (object) ['ID' => 7, 'user_login' => 'ann@example.org']] as $who) {
            $this->assertSame(['size' => 96, 'url' => ''], cdcf_withhold_avatar(['size' => 96], $who));
        }
    }

    /** WordPress asks with the comment itself when it lists comments. */
    public function test_the_avatar_with_a_comment_is_withheld_whoever_wrote_it(): void
    {
        $this->assertSame(['url' => ''], cdcf_withhold_avatar([], (object) ['comment_ID' => '5', 'user_id' => '8']));
        $this->staff = true;
        $this->assertSame([], cdcf_withhold_avatar([], (object) ['comment_ID' => '5', 'user_id' => '8']));
    }

    public function test_other_avatars_stay(): void
    {
        foreach ([8, 99, 'someone@example.org', null] as $who) {
            $this->assertSame(['size' => 96], cdcf_withhold_avatar(['size' => 96], $who));
        }
    }

    public function test_administrators_see_every_avatar(): void
    {
        $this->staff = true;

        $this->assertSame([], cdcf_withhold_avatar([], 7));
    }
}
