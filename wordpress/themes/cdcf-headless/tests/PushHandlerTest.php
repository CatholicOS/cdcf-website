<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\RunInSeparateProcess;
use PHPUnit\Framework\Attributes\PreserveGlobalState;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/handlers/push.php.
 */
final class PushHandlerTest extends TestCase
{
    private FakeWpdb $wpdb;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->wpdb = new FakeWpdb();
        $GLOBALS['wpdb'] = $this->wpdb;
        Functions\when('get_current_user_id')->justReturn(9);
        Functions\when('rest_ensure_response')->alias(static fn($d) => $d instanceof WP_REST_Response ? $d : new WP_REST_Response($d));
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function req(array $params): WP_REST_Request
    {
        $r = new WP_REST_Request();
        foreach ($params as $k => $v) {
            $r->set_param($k, $v);
        }
        return $r;
    }

    private function body(mixed $res): mixed
    {
        return $res instanceof WP_REST_Response ? $res->get_data() : $res;
    }

    public function test_key_is_empty_when_disabled(): void
    {
        $this->assertSame(['key' => ''], $this->body(cdcf_rest_push_key($this->req([]))));
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_key_is_empty_with_only_the_public_key(): void
    {
        define('CDCF_PUSH_VAPID_PUBLIC_KEY', 'PUB');
        $this->assertSame(['key' => ''], $this->body(cdcf_rest_push_key($this->req([]))));
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_key_returns_the_constant_when_set(): void
    {
        define('CDCF_PUSH_VAPID_PUBLIC_KEY', 'PUB');
        define('CDCF_PUSH_VAPID_PRIVATE_KEY', 'PRIV');
        $this->assertSame(['key' => 'PUB'], $this->body(cdcf_rest_push_key($this->req([]))));
    }

    public function test_subscribe_is_503_when_keys_are_unset(): void
    {
        $res = cdcf_rest_push_subscribe($this->req([
            'endpoint' => 'https://x/y', 'p256dh' => 'P', 'auth' => 'A', 'lang' => 'it',
        ]));
        $this->assertInstanceOf(WP_Error::class, $res);
        $this->assertSame('push_disabled', $res->get_error_code());
        $this->assertSame(503, $res->get_error_data()['status']);
    }

    /** @return array<string, mixed> */
    private function enabledParams(array $over = []): array
    {
        return $over + ['endpoint' => 'https://fcm.googleapis.com/fcm/send/x', 'p256dh' => 'P', 'auth' => 'A', 'lang' => 'it'];
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_subscribe_rejects_non_https_endpoint(): void
    {
        define('CDCF_PUSH_VAPID_PUBLIC_KEY', 'PUB');
        define('CDCF_PUSH_VAPID_PRIVATE_KEY', 'PRIV');
        $res = cdcf_rest_push_subscribe($this->req($this->enabledParams(['endpoint' => 'http://push.example/x'])));
        $this->assertSame('invalid_endpoint', $res->get_error_code());
        $this->assertSame(400, $res->get_error_data()['status']);
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_subscribe_rejects_an_endpoint_outside_the_push_services(): void
    {
        define('CDCF_PUSH_VAPID_PUBLIC_KEY', 'PUB');
        define('CDCF_PUSH_VAPID_PRIVATE_KEY', 'PRIV');
        $res = cdcf_rest_push_subscribe($this->req($this->enabledParams(['endpoint' => 'https://169.254.169.254/latest'])));
        $this->assertSame('invalid_endpoint', $res->get_error_code());
        $this->assertSame([], $this->wpdb->queries);
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_subscribe_rejects_empty_keys(): void
    {
        define('CDCF_PUSH_VAPID_PUBLIC_KEY', 'PUB');
        define('CDCF_PUSH_VAPID_PRIVATE_KEY', 'PRIV');
        foreach (['p256dh', 'auth'] as $field) {
            $res = cdcf_rest_push_subscribe($this->req($this->enabledParams([$field => ''])));
            $this->assertInstanceOf(WP_Error::class, $res);
            $this->assertSame(400, $res->get_error_data()['status']);
        }
        $this->assertSame([], $this->wpdb->queries);
    }

    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function test_subscribe_saves_and_falls_back_to_en_for_unknown_lang(): void
    {
        define('CDCF_PUSH_VAPID_PUBLIC_KEY', 'PUB');
        define('CDCF_PUSH_VAPID_PRIVATE_KEY', 'PRIV');
        // Upsert, then the row's owner read back (the caller, 9).
        $this->wpdb->results = [1, '9', 1, 1, '9'];
        $res = cdcf_rest_push_subscribe($this->req($this->enabledParams(['lang' => 'xx'])));
        $this->assertSame(201, $res->get_status());
        $this->assertSame(['saved' => true], $res->get_data());
        $this->assertStringContainsString("'en'", $this->wpdb->queries[0]);

        $this->wpdb->queries = [];
        cdcf_rest_push_subscribe($this->req($this->enabledParams(['lang' => 'de'])));
        $this->assertStringContainsString("'de'", $this->wpdb->queries[0]);
    }

    public function test_unsubscribe_reports_false_for_another_users_endpoint(): void
    {
        $this->wpdb->results[] = 0;
        $res = cdcf_rest_push_unsubscribe($this->req(['endpoint' => 'https://x/y']));
        $this->assertSame(['deleted' => false], $this->body($res));
        $this->assertStringContainsString('user_id = 9', $this->wpdb->queries[0]);
    }

    public function test_unsubscribe_reports_true_for_own_endpoint(): void
    {
        $res = cdcf_rest_push_unsubscribe($this->req(['endpoint' => 'https://x/y']));
        $this->assertSame(['deleted' => true], $this->body($res));
    }
}
