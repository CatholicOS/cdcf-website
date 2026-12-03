<?php

declare(strict_types=1);

use Brain\Monkey;
use PHPUnit\Framework\TestCase;

/**
 * Tests for cdcf_donation_receipt_body(), the receipt text shared by Stripe
 * acknowledgments and offline gifts.
 */
final class DonationReceiptBodyTest extends TestCase
{
    /** Reset Brain Monkey. */
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
    }

    /** Tear Brain Monkey down. */
    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    /** A Stripe-shaped gift, with any overrides applied. */
    private function gift(array $overrides = []): array
    {
        return array_merge([
            'locale'        => 'en',
            'amount_cents'  => 5000,
            'date'          => '2025-08-21',
            'frequency'     => 'once',
            'project_title' => 'BibleGet',
            'portal_url'    => '',
        ], $overrides);
    }

    /** Without the offline keys, the body is the Stripe acknowledgment's. */
    public function test_stripe_shape_is_unchanged(): void
    {
        $expected = implode("\n", [
            'Thank you for your generous support. The details of your gift are below.',
            '',
            'Amount: $50.00',
            'Date: 2025-08-21',
            'Frequency: One-time gift',
            'Designated toward: BibleGet',
            '',
            '—',
            'Catholic Digital Commons',
            '',
            'No goods or services were provided in exchange for this contribution.',
        ]);

        $this->assertSame($expected, cdcf_donation_receipt_body($this->gift()));
    }

    /** An offline gift adds donor, address, method and reference in order. */
    public function test_offline_lines_in_order(): void
    {
        $body = cdcf_donation_receipt_body($this->gift([
            'amount_cents'  => 250000,
            'date'          => '2026-12-03',
            'project_title' => '',
            'donor_name'    => 'Jordan B Colletta',
            'donor_address' => "405 Sweet Apple Ln\nBuford, Georgia 30518",
            'method'        => 'wire',
            'reference'     => '20261203MMQFMPGH000206',
        ]));

        $expected = [
            'Donor: Jordan B Colletta',
            'Address: 405 Sweet Apple Ln, Buford, Georgia 30518',
            'Amount: $2,500.00',
            'Date: 2026-12-03',
            'Frequency: One-time gift',
            'Payment method: Wire transfer',
            'Reference: 20261203MMQFMPGH000206',
        ];
        $offset = 0;
        foreach ($expected as $line) {
            $pos = strpos($body, $line . "\n", $offset);
            $this->assertNotFalse($pos, "missing or out of order: $line");
            $offset = $pos + strlen($line);
        }
        $this->assertStringNotContainsString('Designated toward', $body);
    }

    /** The new labels are localized; the legal sentence stays English. */
    public function test_offline_labels_are_localized(): void
    {
        $body = cdcf_donation_receipt_body($this->gift([
            'locale' => 'it',
            'method' => 'check',
        ]));

        $this->assertStringContainsString('Metodo di pagamento: Assegno', $body);
        $this->assertStringContainsString(
            'No goods or services were provided in exchange for this contribution.',
            $body
        );
    }

    /** A gift paid in another currency shows that amount after the dollars. */
    public function test_amount_paid_line_follows_amount(): void
    {
        $body = cdcf_donation_receipt_body($this->gift(['amount_cents' => 25000, 'paid_as' => '€230.00']));

        $this->assertStringContainsString("Amount: \$250.00\nAmount paid: €230.00\n", $body);
    }

    /** Every language names the amount paid. */
    public function test_every_locale_has_amount_paid(): void
    {
        foreach (['en', 'it', 'es', 'fr', 'pt', 'de'] as $locale) {
            $this->assertNotEmpty(cdcf_donation_email_strings($locale)['amount_paid'] ?? '', $locale);
        }
    }

    /** Every language carries every label an offline receipt needs. */
    public function test_every_locale_has_every_new_key(): void
    {
        $keys = ['donor', 'address', 'method', 'reference', 'method_wire', 'method_check', 'method_cash', 'method_other'];
        foreach (['en', 'it', 'es', 'fr', 'pt', 'de'] as $locale) {
            $strings = cdcf_donation_email_strings($locale);
            foreach ($keys as $key) {
                $this->assertNotEmpty($strings[$key] ?? '', "$locale.$key");
            }
        }
    }
}
