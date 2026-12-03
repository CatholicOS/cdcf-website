<?php
/**
 * Offline gifts: wire transfers, checks and other gifts received outside
 * Stripe, recorded by an administrator in wp-admin, who can email the donor
 * the same receipt a Stripe gift gets. Hooks are registered in functions.php.
 * Design: docs/superpowers/specs/2026-12-03-offline-gifts-design.md
 */

defined('ABSPATH') || exit;

/**
 * Arguments for register_post_type('offline_gift'). A gift carries a donor's
 * name, email and address, so the type has no URL, no REST or GraphQL route,
 * no custom-fields support (which keeps the ACF REST meta bridge away), and
 * every capability needs manage_options.
 */
function cdcf_offline_gift_post_type_args(): array
{
    $caps = [];
    foreach ([
        'edit_post', 'read_post', 'delete_post', 'edit_posts', 'edit_others_posts',
        'publish_posts', 'read_private_posts', 'read', 'delete_posts',
        'delete_private_posts', 'delete_published_posts', 'delete_others_posts',
        'edit_private_posts', 'edit_published_posts', 'create_posts',
    ] as $cap) {
        $caps[$cap] = 'manage_options';
    }

    return [
        'labels' => [
            'name'          => __('Offline gifts', 'cdcf-headless'),
            'singular_name' => __('Offline gift', 'cdcf-headless'),
            'menu_name'     => __('Offline gifts', 'cdcf-headless'),
            'add_new_item'  => __('Record an offline gift', 'cdcf-headless'),
            'edit_item'     => __('Edit offline gift', 'cdcf-headless'),
            'search_items'  => __('Search offline gifts', 'cdcf-headless'),
        ],
        'public'              => false,
        'publicly_queryable'  => false,
        'exclude_from_search' => true,
        'show_ui'             => true,
        'show_in_menu'        => true,
        'show_in_nav_menus'   => false,
        'show_in_admin_bar'   => false,
        'show_in_rest'        => false,
        'show_in_graphql'     => false,
        'rewrite'             => false,
        'query_var'           => false,
        'has_archive'         => false,
        'menu_icon'           => 'dashicons-money-alt',
        'supports'            => ['title'],
        'map_meta_cap'        => false,
        'capabilities'        => $caps,
    ];
}

/** Registers the offline_gift post type (init). */
function cdcf_register_offline_gifts(): void
{
    register_post_type('offline_gift', cdcf_offline_gift_post_type_args());
}

/**
 * One offline-gift field: hidden from REST and GraphQL, whatever $extra says
 * about anything else.
 */
function cdcf_offline_gift_field(string $name, string $label, string $type, array $extra = []): array
{
    return array_merge($extra, [
        'key'             => 'field_offline_gift_' . $name,
        'label'           => $label,
        'name'            => $name,
        'type'            => $type,
        'show_in_rest'    => false,
        'show_in_graphql' => false,
    ]);
}

/**
 * The ACF field group for offline gifts (in editor order).
 */
function cdcf_offline_gift_field_group(): array
{
    return [
        'key'             => 'group_offline_gift_fields',
        'title'           => 'Gift',
        'fields'          => [
            cdcf_offline_gift_field('gift_donor_name', 'Donor name', 'text', ['required' => 1]),
            cdcf_offline_gift_field('gift_donor_email', 'Donor email', 'email', [
                'instructions' => 'Where the receipt goes.',
            ]),
            cdcf_offline_gift_field('gift_donor_address', 'Postal address', 'textarea', [
                'rows'         => 3,
                'new_lines'    => '',
                'instructions' => 'Printed on the receipt.',
            ]),
            cdcf_offline_gift_field('gift_amount', 'Amount (USD)', 'number', [
                'required' => 1,
                'min'      => 0.01,
                'step'     => 0.01,
                'prepend'  => '$',
            ]),
            cdcf_offline_gift_field('gift_date', 'Date received', 'date_picker', [
                'required'       => 1,
                'display_format' => 'Y-m-d',
                'return_format'  => 'Y-m-d',
                'first_day'      => 1,
            ]),
            cdcf_offline_gift_field('gift_method', 'Method', 'select', [
                'choices'       => [
                    'wire'  => 'Wire transfer',
                    'check' => 'Check',
                    'cash'  => 'Cash',
                    'other' => 'Other',
                ],
                'default_value' => 'wire',
                'return_format' => 'value',
            ]),
            cdcf_offline_gift_field('gift_reference', 'Reference', 'text', [
                'instructions' => 'The bank tracking number or the check number. Printed on the receipt.',
            ]),
            cdcf_offline_gift_field('gift_designation', 'Designated toward', 'post_object', [
                'post_type'     => ['project'],
                'allow_null'    => 1,
                'multiple'      => 0,
                'return_format' => 'id',
                'instructions'  => 'Empty: the general fund. Pick the English project.',
            ]),
            cdcf_offline_gift_field('gift_locale', 'Receipt language', 'select', [
                'choices'       => [
                    'en' => 'English',
                    'it' => 'Italiano',
                    'es' => 'Español',
                    'fr' => 'Français',
                    'pt' => 'Português',
                    'de' => 'Deutsch',
                ],
                'default_value' => 'en',
                'return_format' => 'value',
            ]),
            cdcf_offline_gift_field('gift_notes', 'Notes', 'textarea', [
                'rows'         => 3,
                'new_lines'    => '',
                'instructions' => 'Internal; never emailed (e.g. the bank memo).',
            ]),
            cdcf_offline_gift_field('gift_send_receipt', 'Send receipt on save', 'true_false', [
                'ui'           => 1,
                'instructions' => 'Emails the receipt to the donor, with a copy to the Foundation, '
                    . 'when the gift is published. Unticks itself once sent.',
            ]),
        ],
        'location'        => [[['param' => 'post_type', 'operator' => '==', 'value' => 'offline_gift']]],
        'show_in_rest'    => false,
        'show_in_graphql' => false,
        'menu_order'      => 0,
    ];
}

/** Registers the offline-gift field group (acf/init). */
function cdcf_register_offline_gift_fields(): void
{
    if (function_exists('acf_add_local_field_group')) {
        acf_add_local_field_group(cdcf_offline_gift_field_group());
    }
}

/**
 * pll_get_post_types filter: a gift is language-neutral, so Polylang never
 * treats offline_gift as translatable, whatever its settings say.
 */
function cdcf_offline_gift_exclude_from_polylang(array $types): array
{
    unset($types['offline_gift']);
    return $types;
}

/**
 * A gift's list title: "Donor — Y-m-d — $amount".
 *
 * @param array $gift donor_name, date (Y-m-d) and amount_cents.
 */
function cdcf_offline_gift_title(array $gift): string
{
    return implode(' — ', [
        trim((string) ($gift['donor_name'] ?? '')),
        (string) ($gift['date'] ?? ''),
        '$' . number_format(((int) ($gift['amount_cents'] ?? 0)) / 100, 2),
    ]);
}
