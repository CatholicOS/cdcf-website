<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for the event validation in includes/events.php: an end before the
 * start is refused (wp-admin through ACF, REST through rest_pre_insert_event)
 * and a country is required unless the event is online.
 */
final class EventsValidationTest extends TestCase
{
    private const END_FIELD     = ['key' => 'field_event_event_end', 'name' => 'event_end', '_name' => 'event_end'];
    private const COUNTRY_FIELD = ['key' => 'field_event_event_country', 'name' => 'event_country', '_name' => 'event_country'];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('__')->returnArg(1);
        Functions\when('wp_unslash')->returnArg(1);
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('is_wp_error')->alias(fn ($v) => $v instanceof WP_Error);
        $_POST = [];
    }

    protected function tearDown(): void
    {
        $_POST = [];
        Monkey\tearDown();
        parent::tearDown();
    }

    /** @param array<string,string> $values field name => submitted value */
    private function submit(array $values): void
    {
        $acf = [];
        foreach ($values as $name => $value) {
            $acf['field_event_' . $name] = $value;
        }
        $_POST['acf'] = $acf;
    }

    public function test_end_error_only_when_end_is_before_start(): void
    {
        $this->assertNotNull(cdcf_event_end_error('2026-11-07 17:00:00', '2026-11-07 09:00:00'));
        $this->assertNull(cdcf_event_end_error('2026-11-07 09:00:00', '2026-11-07 09:00:00'));
        $this->assertNull(cdcf_event_end_error('2026-11-07 09:00:00', '2026-11-08 08:00:00'));
        $this->assertNull(cdcf_event_end_error('2026-11-07 09:00:00', ''));
        $this->assertNull(cdcf_event_end_error('', '2026-11-07 09:00:00'));
        $this->assertNull(cdcf_event_end_error('not a date', '2026-11-07 09:00:00'));
    }

    public function test_acf_rejects_an_end_before_the_submitted_start(): void
    {
        $this->submit(['event_start' => '2026-11-07 17:00:00']);
        $result = cdcf_event_validate_end(true, '2026-11-07 09:00:00', self::END_FIELD);
        $this->assertIsString($result);
    }

    public function test_acf_accepts_an_empty_or_later_end(): void
    {
        $this->submit(['event_start' => '2026-11-07 09:00:00']);
        $this->assertTrue(cdcf_event_validate_end(true, '', self::END_FIELD));
        $this->assertTrue(cdcf_event_validate_end(true, '2026-11-07 18:00:00', self::END_FIELD));
    }

    public function test_acf_end_check_keeps_an_earlier_error(): void
    {
        $this->submit(['event_start' => '2026-11-07 17:00:00']);
        $this->assertSame('earlier', cdcf_event_validate_end('earlier', '2026-11-07 09:00:00', self::END_FIELD));
    }

    public function test_country_required_unless_online(): void
    {
        $this->submit(['event_attendance' => 'in_person']);
        $this->assertIsString(cdcf_event_validate_country(true, '', self::COUNTRY_FIELD));

        $this->submit(['event_attendance' => 'hybrid']);
        $this->assertIsString(cdcf_event_validate_country(true, '', self::COUNTRY_FIELD));

        $this->submit(['event_attendance' => 'online']);
        $this->assertTrue(cdcf_event_validate_country(true, '', self::COUNTRY_FIELD));

        $this->submit(['event_attendance' => 'in_person']);
        $this->assertTrue(cdcf_event_validate_country(true, 'IT', self::COUNTRY_FIELD));
    }

    public function test_country_required_when_attendance_was_not_submitted(): void
    {
        $this->assertIsString(cdcf_event_validate_country(true, '', self::COUNTRY_FIELD));
    }

    public function test_rest_rejects_an_end_before_the_start_in_the_request(): void
    {
        $request = new WP_REST_Request();
        $request->set_param('meta', ['event_start' => '2026-11-07 17:00:00', 'event_end' => '2026-11-07 09:00:00']);
        $result = cdcf_event_rest_pre_insert((object) ['post_type' => 'event'], $request);
        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame(400, $result->get_error_data()['status']);
    }

    public function test_rest_compares_a_new_end_with_the_stored_start(): void
    {
        Functions\expect('get_post_meta')->once()->with(42, 'event_start', true)->andReturn('2026-11-07 17:00:00');
        $request = new WP_REST_Request();
        $request->set_param('id', 42);
        $request->set_param('meta', ['event_end' => '2026-11-07 09:00:00']);
        $this->assertInstanceOf(WP_Error::class, cdcf_event_rest_pre_insert((object) [], $request));
    }

    public function test_rest_passes_a_valid_or_partial_update_through(): void
    {
        $post = (object) ['post_type' => 'event'];

        $request = new WP_REST_Request();
        $request->set_param('meta', ['event_start' => '2026-11-07 09:00:00', 'event_end' => '2026-11-07 17:00:00']);
        $this->assertSame($post, cdcf_event_rest_pre_insert($post, $request));

        $request = new WP_REST_Request();
        $request->set_param('title', 'Only a title');
        $this->assertSame($post, cdcf_event_rest_pre_insert($post, $request));
    }

    public function test_rest_keeps_an_earlier_error(): void
    {
        $error = new WP_Error('earlier', 'Earlier');
        $this->assertSame($error, cdcf_event_rest_pre_insert($error, new WP_REST_Request()));
    }
}
