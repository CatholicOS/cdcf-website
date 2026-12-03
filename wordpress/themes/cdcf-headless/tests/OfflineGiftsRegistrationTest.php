<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for the offline_gift post type and its field group.
 */
final class OfflineGiftsRegistrationTest extends TestCase
{
    /** Reset Brain Monkey; __() returns its text. */
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('__')->returnArg(1);
    }

    /** Tear Brain Monkey down. */
    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    /** Gifts hold donor details: no public URL, REST, GraphQL or meta. */
    public function test_type_is_private_and_off_every_api(): void
    {
        $args = cdcf_offline_gift_post_type_args();

        $this->assertFalse($args['public']);
        $this->assertTrue($args['show_ui']);
        $this->assertFalse($args['show_in_rest']);
        $this->assertFalse($args['show_in_graphql']);
        // No title box either: the title is always set from donor, date and amount.
        $this->assertFalse($args['supports']);
    }

    /** Only administrators see, add or edit a gift. */
    public function test_every_capability_is_manage_options(): void
    {
        $args = cdcf_offline_gift_post_type_args();

        $this->assertFalse($args['map_meta_cap']);
        foreach (['edit_post', 'read_post', 'delete_post', 'edit_posts', 'edit_others_posts',
            'publish_posts', 'read_private_posts', 'create_posts'] as $cap) {
            $this->assertArrayHasKey($cap, $args['capabilities']);
        }
        foreach ($args['capabilities'] as $cap => $needed) {
            $this->assertSame('manage_options', $needed, $cap);
        }
    }

    /** The ACF REST bridge and WPGraphQL must not expose any gift field. */
    public function test_fields_are_hidden_from_rest_and_graphql(): void
    {
        $group = cdcf_offline_gift_field_group();

        $this->assertFalse($group['show_in_rest']);
        $this->assertFalse($group['show_in_graphql']);
        $this->assertSame(
            [[['param' => 'post_type', 'operator' => '==', 'value' => 'offline_gift']]],
            $group['location']
        );
        foreach ($group['fields'] as $field) {
            $this->assertFalse($field['show_in_rest'], $field['name']);
            $this->assertFalse($field['show_in_graphql'], $field['name']);
        }
    }

    /** The fields appear in the order of the design. */
    public function test_field_order(): void
    {
        $names = array_column(cdcf_offline_gift_field_group()['fields'], 'name');

        $this->assertSame([
            'gift_donor_name', 'gift_donor_email', 'gift_donor_address', 'gift_amount',
            'gift_date', 'gift_method', 'gift_reference', 'gift_designation',
            'gift_locale', 'gift_notes', 'gift_send_receipt',
        ], $names);
    }

    /** Dates are stored and returned as ISO days. */
    public function test_date_is_iso(): void
    {
        $fields = array_column(cdcf_offline_gift_field_group()['fields'], null, 'name');

        $this->assertSame('Y-m-d', $fields['gift_date']['return_format']);
        $this->assertSame(['wire', 'check', 'cash', 'other'], array_keys($fields['gift_method']['choices']));
        $this->assertSame(['en', 'it', 'es', 'fr', 'pt', 'de'], array_keys($fields['gift_locale']['choices']));
    }

    /** One list of method labels serves the field and the list column. */
    public function test_method_labels_are_shared(): void
    {
        $fields = array_column(cdcf_offline_gift_field_group()['fields'], null, 'name');

        $this->assertSame(cdcf_offline_gift_method_labels(), $fields['gift_method']['choices']);
    }

    /** Quick Edit publishes without an ACF save, so it is not offered. */
    public function test_no_quick_edit(): void
    {
        $post            = new WP_Post();
        $post->post_type = 'offline_gift';
        $other           = new WP_Post();
        $actions = ['edit' => 'e', 'inline hide-if-no-js' => 'q', 'trash' => 't'];

        $this->assertSame(['edit' => 'e', 'trash' => 't'], cdcf_offline_gift_row_actions($actions, $post));
        $this->assertSame($actions, cdcf_offline_gift_row_actions($actions, $other));
    }

    /** Bulk Edit can publish too, so only bulk trash is offered. */
    public function test_no_bulk_edit(): void
    {
        $this->assertSame(
            ['trash' => 'Move to Trash'],
            cdcf_offline_gift_bulk_actions(['edit' => 'Edit', 'trash' => 'Move to Trash'])
        );
    }

    /** Polylang never makes a gift translatable. */
    public function test_polylang_never_translates_gifts(): void
    {
        $this->assertSame(
            ['post' => 'post'],
            cdcf_offline_gift_exclude_from_polylang(['post' => 'post', 'offline_gift' => 'offline_gift'])
        );
    }

    /** The list shows who gave, when, and how much. */
    public function test_title_from_donor_date_amount(): void
    {
        $this->assertSame(
            'Jordan B Colletta — 2026-12-03 — $2,500.00',
            cdcf_offline_gift_title([
                'donor_name'   => 'Jordan B Colletta',
                'date'         => '2026-12-03',
                'amount_cents' => 250000,
            ])
        );
    }
}
