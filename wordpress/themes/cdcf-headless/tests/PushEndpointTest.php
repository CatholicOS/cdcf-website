<?php

declare(strict_types=1);

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * cdcf_push_endpoint_allowed(): only the browsers' push services, so a
 * member cannot make WordPress send requests to any other host.
 */
final class PushEndpointTest extends TestCase
{
    public static function allowed(): array
    {
        return [
            'chrome' => ['https://fcm.googleapis.com/fcm/send/abc:APA91b-x_y'],
            'firefox' => ['https://updates.push.services.mozilla.com/wpush/v2/gAAAA'],
            'safari' => ['https://web.push.apple.com/QGuQyavXutnMei'],
            'edge' => ['https://wns2-par02p.notify.windows.com/w/?token=BQYAAA'],
            'host case' => ['https://FCM.googleapis.com/fcm/send/x'],
        ];
    }

    public static function refused(): array
    {
        return [
            'metadata ip' => ['https://169.254.169.254/latest'],
            'localhost' => ['https://localhost/x'],
            'other host' => ['https://push.example/x'],
            'suffix trick' => ['https://evilfcm.googleapis.com.example/x'],
            'lookalike' => ['https://fcm.googleapis.com.evil.example/x'],
            'bare suffix' => ['https://notify.windows.com/x'],
            'http' => ['http://fcm.googleapis.com/fcm/send/x'],
            'port' => ['https://fcm.googleapis.com:8443/fcm/send/x'],
            'userinfo' => ['https://u:p@fcm.googleapis.com/fcm/send/x'],
            'trailing dot' => ['https://fcm.googleapis.com./fcm/send/x'],
            'not a url' => ['fcm.googleapis.com/x'],
            'empty' => [''],
        ];
    }

    #[DataProvider('allowed')]
    public function test_allows_push_services(string $endpoint): void
    {
        $this->assertTrue(cdcf_push_endpoint_allowed($endpoint));
    }

    #[DataProvider('refused')]
    public function test_refuses_everything_else(string $endpoint): void
    {
        $this->assertFalse(cdcf_push_endpoint_allowed($endpoint));
    }

    public function test_any_signed_in_user_may_register_a_device(): void
    {
        // The route's permission is the signed-in one, not council membership.
        $src = (string) file_get_contents(__DIR__ . '/../functions.php');
        $this->assertMatchesRegularExpression(
            "~'callback'\\s*=>\\s*'cdcf_rest_push_subscribe',\\s*'permission_callback'\\s*=>\\s*'cdcf_rest_review_permission_signed_in'~",
            $src
        );
    }
}
