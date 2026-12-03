<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for sending an offline gift's receipt when it is saved.
 */
final class OfflineGiftReceiptTest extends TestCase
{
    /** @var array<string, mixed> The gift's ACF values, by field name. */
    private array $fields = [];

    /** @var string The gift's post status. */
    private string $status = 'publish';

    /** @var list<array{0: string, 1: string}> Notices stored, as [type, message]. */
    private array $notices = [];

    /** Stub the WordPress and ACF reads every test needs. */
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->fields = [
            'gift_donor_name'    => 'Jordan B Colletta',
            'gift_donor_email'   => 'donor@example.org',
            'gift_donor_address' => "405 Sweet Apple Ln\nBuford, Georgia 30518",
            'gift_amount'        => '2500',
            'gift_date'          => '2026-12-03',
            'gift_method'        => 'wire',
            'gift_reference'     => '20261203MMQFMPGH000206',
            'gift_designation'   => null,
            'gift_locale'        => 'en',
            'gift_send_receipt'  => true,
        ];
        Functions\when('get_field')->alias(fn(string $name) => $this->fields[$name] ?? null);
        Functions\when('get_post_type')->justReturn('offline_gift');
        Functions\when('get_post_status')->alias(fn() => $this->status);
        Functions\when('wp_update_post')->justReturn(42);
        Functions\when('wp_slash')->alias('addslashes');
        Functions\when('is_email')->alias(fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL) !== false);
        Functions\when('get_current_user_id')->justReturn(1);
        Functions\when('cdcf_donation_notify_inbox')->justReturn('info@example.org');
        Functions\when('set_transient')->alias(function ($key, $value) {
            $this->notices[] = $value;
            return true;
        });
    }

    /** Tear Brain Monkey and Mockery down. */
    protected function tearDown(): void
    {
        Monkey\tearDown();
        Mockery::close();
        parent::tearDown();
    }

    /** A published gift with the box ticked is mailed, logged and unticked. */
    public function test_sends_receipt_with_bcc_logs_and_unticks(): void
    {
        Functions\expect('wp_mail')->once()->andReturnUsing(
            function ($to, $subject, $body, $headers) {
                $this->assertSame('donor@example.org', $to);
                $this->assertSame('Thank you for your gift to the Catholic Digital Commons Foundation', $subject);
                $this->assertStringContainsString('Payment method: Wire transfer', $body);
                $this->assertStringContainsString('Amount: $2,500.00', $body);
                $this->assertContains('Bcc: info@example.org', $headers);
                return true;
            }
        );
        Functions\expect('add_post_meta')->once()
            ->with(42, '_cdcf_gift_receipt_log', Mockery::on(
                fn($e) => is_int($e['sent_at']) && $e['sent_at'] > 0 && $e['to'] === 'donor@example.org'
            ));
        Functions\expect('update_field')->once()->with('gift_send_receipt', 0, 42);

        cdcf_offline_gift_after_save(42);

        $this->assertSame([['success', 'Receipt sent to donor@example.org.']], $this->notices);
    }

    /** Saving again with the box unticked sends nothing. */
    public function test_unticked_box_sends_nothing(): void
    {
        $this->fields['gift_send_receipt'] = false;
        Functions\expect('wp_mail')->never();
        Functions\expect('update_field')->never();

        cdcf_offline_gift_after_save(42);

        $this->assertSame([], $this->notices);
    }

    /** A failed send logs nothing and leaves the box ticked for a retry. */
    public function test_failed_mail_keeps_box_and_logs_nothing(): void
    {
        Functions\expect('wp_mail')->once()->andReturn(false);
        Functions\expect('add_post_meta')->never();
        Functions\expect('update_field')->never();

        cdcf_offline_gift_after_save(42);

        $this->assertSame('error', $this->notices[0][0]);
        $this->assertStringContainsString('could not be sent', $this->notices[0][1]);
    }

    /** No valid email: nothing is sent and the editor is told why. */
    public function test_missing_email_sends_nothing(): void
    {
        $this->fields['gift_donor_email'] = 'not-an-email';
        Functions\expect('wp_mail')->never();
        Functions\expect('update_field')->never();

        cdcf_offline_gift_after_save(42);

        $this->assertSame([['error', 'Add a valid donor email to send the receipt.']], $this->notices);
    }

    /** A draft is never receipted. */
    public function test_draft_sends_nothing(): void
    {
        $this->status = 'draft';
        Functions\expect('wp_mail')->never();
        Functions\expect('update_field')->never();

        cdcf_offline_gift_after_save(42);

        $this->assertSame([['warning', 'Publish the gift to send its receipt.']], $this->notices);
    }

    /** A gift published with Private visibility is receipted like a public one. */
    public function test_private_gift_sends(): void
    {
        $this->status = 'private';
        Functions\expect('wp_mail')->once()->andReturn(true);
        Functions\expect('add_post_meta')->once();
        Functions\expect('update_field')->once()->with('gift_send_receipt', 0, 42);

        cdcf_offline_gift_after_save(42);

        $this->assertSame([['success', 'Receipt sent to donor@example.org.']], $this->notices);
    }

    /** Other post types, and ACF's non-post ids, are left alone. */
    public function test_other_post_types_are_ignored(): void
    {
        Functions\when('get_post_type')->justReturn('project');
        Functions\expect('wp_mail')->never();
        $updated = false;
        Functions\when('wp_update_post')->alias(function () use (&$updated) {
            $updated = true;
            return 0;
        });

        cdcf_offline_gift_after_save(42);
        cdcf_offline_gift_after_save('options');

        $this->assertFalse($updated);
        $this->assertSame([], $this->notices);
    }

    /** The title is set from donor, date and amount on every save. */
    public function test_title_is_set_on_save(): void
    {
        $this->fields['gift_send_receipt'] = false;
        // A when() in setUp would win over expect(), so capture instead.
        $calls = [];
        Functions\when('wp_update_post')->alias(function ($post) use (&$calls) {
            $calls[] = $post;
            return 42;
        });

        cdcf_offline_gift_after_save(42);

        $this->assertSame([[
            'ID'         => 42,
            'post_title' => 'Jordan B Colletta — 2026-12-03 — $2,500.00',
        ]], $calls);
    }

    /** A backslash in the donor's name survives wp_update_post's unslashing. */
    public function test_title_is_slashed(): void
    {
        $this->fields['gift_send_receipt'] = false;
        $this->fields['gift_donor_name']   = 'A\\B';
        $calls = [];
        Functions\when('wp_update_post')->alias(function ($post) use (&$calls) {
            $calls[] = $post;
            return 42;
        });

        cdcf_offline_gift_after_save(42);

        $this->assertSame('A\\\\B — 2026-12-03 — $2,500.00', $calls[0]['post_title']);
    }

    /** The nested save that wp_update_post triggers does nothing. */
    public function test_nested_save_is_ignored(): void
    {
        $this->fields['gift_send_receipt'] = false;
        $count = 0;
        Functions\when('wp_update_post')->alias(function () use (&$count) {
            $count++;
            cdcf_offline_gift_after_save(42);
            return 42;
        });

        cdcf_offline_gift_after_save(42);

        $this->assertSame(1, $count);
    }

    /** A designation whose translation is still a draft is named in English. */
    public function test_draft_translation_falls_back_to_english(): void
    {
        $this->fields['gift_designation'] = 10;
        $this->fields['gift_locale']      = 'it';
        Functions\when('pll_get_post')->justReturn(11);
        Functions\when('get_post_status')->alias(fn($id) => $id === 11 ? 'draft' : 'publish');
        Functions\when('get_the_title')->alias(fn($id) => $id === 11 ? 'BibleGet IT' : 'BibleGet');

        $this->assertSame('BibleGet', cdcf_offline_gift_from_post(42)['project_title']);
    }

    /** The designation is named in the receipt's language. */
    public function test_designation_uses_the_receipt_language_title(): void
    {
        $this->fields['gift_designation'] = 10;
        $this->fields['gift_locale']      = 'it';
        Functions\when('pll_get_post')->alias(fn($id, $lang) => $id === 10 && $lang === 'it' ? 11 : 0);
        Functions\when('get_the_title')->alias(fn($id) => $id === 11 ? 'BibleGet IT' : 'BibleGet');

        $gift = cdcf_offline_gift_from_post(42);
        // ($this->status is 'publish': the translation is published.)

        $this->assertSame('BibleGet IT', $gift['project_title']);
        $this->assertStringContainsString('Destinato a: BibleGet IT', cdcf_donation_receipt_body($gift));
    }

    /** Once a receipt has gone out, the box offers to resend it. */
    public function test_label_says_resend_after_a_send(): void
    {
        Functions\when('get_the_ID')->justReturn(42);
        Functions\when('get_post_meta')->justReturn([['sent_at' => 1796256000, 'to' => 'donor@example.org']]);

        $field = cdcf_offline_gift_receipt_label(['label' => 'Send receipt on save']);

        $this->assertSame('Resend receipt on save', $field['label']);
    }

    /** Before any send, the label is unchanged. */
    public function test_label_unchanged_before_a_send(): void
    {
        Functions\when('get_the_ID')->justReturn(42);
        Functions\when('get_post_meta')->justReturn([]);

        $field = cdcf_offline_gift_receipt_label(['label' => 'Send receipt on save']);

        $this->assertSame('Send receipt on save', $field['label']);
    }

    /** The list's receipt column shows the last send, or a dash. */
    public function test_receipt_column(): void
    {
        Functions\when('get_post_meta')->justReturn([
            ['sent_at' => 1796256000, 'to' => 'a@example.org'],
            ['sent_at' => 1796342400, 'to' => 'b@example.org'],
        ]);
        Functions\when('wp_date')->alias(fn($fmt, $ts) => gmdate($fmt, $ts));
        Functions\when('esc_html')->returnArg(1);

        ob_start();
        cdcf_offline_gift_column('receipt', 42);
        $this->assertSame('2026-12-04', ob_get_clean());
    }
}
