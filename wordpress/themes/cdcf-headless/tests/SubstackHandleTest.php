<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for the administrator-only Substack handle on user profiles
 * (includes/admin/substack-handle.php).
 */
final class SubstackHandleTest extends TestCase
{
    private const FIELD = [
        'key'  => 'field_substack_handle',
        'name' => 'substack_handle',
        'type' => 'text',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('absint')->alias(static fn($v): int => abs((int) $v));
        Functions\when('wp_unslash')->returnArg();
    }

    protected function tearDown(): void
    {
        unset($_POST['user_id']);
        Monkey\tearDown();
        Mockery::close();
        parent::tearDown();
    }

    private function grantCaps(array $caps): void
    {
        Functions\when('current_user_can')->alias(
            static fn(string $cap): bool => in_array($cap, $caps, true)
        );
    }

    public static function handles(): array
    {
        return [
            'plain'            => ['johnrdorazio', 'johnrdorazio'],
            'with @ and caps'  => ['@JohnRDorazio', 'johnrdorazio'],
            'profile URL'      => [' https://substack.com/@johnrdorazio/ ', 'johnrdorazio'],
            'URL with a query' => ['https://substack.com/@john-r_1?utm_source=x', 'john-r_1'],
            'a name'           => ["John D'Orazio", ''],
            'another site'     => ['https://example.org/@john', ''],
            'empty'            => ['', ''],
        ];
    }

    /** @dataProvider handles */
    #[\PHPUnit\Framework\Attributes\DataProvider('handles')]
    public function test_normalizes_a_handle(string $value, string $expected): void
    {
        $this->assertSame($expected, cdcf_normalize_substack_handle($value));
    }

    public function test_only_administrators_see_the_field(): void
    {
        $this->grantCaps(['manage_options']);
        $this->assertSame(self::FIELD, cdcf_guard_substack_handle_field(self::FIELD));

        $this->grantCaps(['edit_others_posts']);
        $this->assertFalse(cdcf_guard_substack_handle_field(self::FIELD));
    }

    public function test_refuses_a_write_by_anyone_else(): void
    {
        $this->grantCaps(['edit_others_posts']);
        $this->assertFalse(cdcf_guard_substack_handle_update(null, 'x', 'user_9', self::FIELD));
        $this->assertTrue(cdcf_guard_substack_handle_update(true, 'x', 'user_9', self::FIELD));
        $this->assertNull(cdcf_guard_substack_handle_update(null, 'x', 'user_9', ['key' => 'field_other']));

        $this->grantCaps(['manage_options']);
        $this->assertNull(cdcf_guard_substack_handle_update(null, 'x', 'user_9', self::FIELD));
    }

    public function test_rejects_a_value_that_is_not_a_handle(): void
    {
        $this->assertIsString(cdcf_validate_substack_handle(true, "John D'Orazio", self::FIELD, ''));
        $this->assertTrue(cdcf_validate_substack_handle(true, '', self::FIELD, ''));
    }

    public function test_rejects_a_handle_another_user_has(): void
    {
        $_POST['user_id'] = '9';
        Functions\when('get_users')->justReturn([5]);
        $this->assertIsString(cdcf_validate_substack_handle(true, '@Taken', self::FIELD, ''));

        Functions\when('get_users')->justReturn([9]);
        $this->assertTrue(cdcf_validate_substack_handle(true, '@Mine', self::FIELD, ''));
    }

    public function test_keeps_an_earlier_validation_error(): void
    {
        $this->assertSame('No.', cdcf_validate_substack_handle('No.', 'x', self::FIELD, ''));
    }
}
