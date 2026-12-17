<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/** Tests for the /cdcf/v1/import-substack handler. */
final class ImportSubstackHandlerTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    public function test_answers_with_what_was_done(): void
    {
        $done = ['imported' => ['https://example.org/p/one'], 'errors' => []];
        Functions\when('cdcf_import_substack')->justReturn($done);

        $response = cdcf_rest_import_substack();

        $this->assertSame(200, $response->get_status());
        $this->assertSame($done, $response->get_data());
    }

    public function test_an_import_under_way_keeps_its_status(): void
    {
        $running = new WP_Error('import_running', 'Another import is under way.', ['status' => 409]);
        Functions\when('cdcf_import_substack')->justReturn($running);

        $this->assertSame($running, cdcf_rest_import_substack());
    }

    /** WordPress gives a connection error no status, and would answer 500. */
    public function test_a_connection_error_is_substacks_not_ours(): void
    {
        Functions\when('cdcf_import_substack')->justReturn(new WP_Error('http_request_failed', 'Timed out'));

        $error = cdcf_rest_import_substack();

        $this->assertSame('http_request_failed', $error->get_error_code());
        $this->assertSame('Timed out', $error->get_error_message());
        $this->assertSame(['status' => 502], $error->get_error_data());
    }

    public function test_only_administrators_may_start_it(): void
    {
        Functions\expect('current_user_can')->once()->with('manage_options')->andReturn(false);

        $this->assertFalse(cdcf_can_import_substack());
    }
}
