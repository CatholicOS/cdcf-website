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
        // No title box: the title is always set from donor, date and amount
        // (false, not [], which would mean the default title and editor).
        'supports'            => false,
        'map_meta_cap'        => false,
        'capabilities'        => $caps,
    ];
}

/** Registers the offline_gift post type (init). */
function cdcf_register_offline_gifts(): void
{
    register_post_type('offline_gift', cdcf_offline_gift_post_type_args());
}

/** How a gift was paid, as [value => English label] (receipts localize their own). */
function cdcf_offline_gift_method_labels(): array
{
    return [
        'wire'  => 'Wire transfer',
        'check' => 'Check',
        'cash'  => 'Cash',
        'other' => 'Other',
    ];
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
                'choices'       => cdcf_offline_gift_method_labels(),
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

/**
 * The receipt data for a saved gift, in the shape cdcf_donation_receipt_body()
 * takes. The designation is named in the receipt's language when Polylang has
 * that translation, else by its English title.
 */
function cdcf_offline_gift_from_post(int $post_id): array
{
    $locale      = (string) (get_field('gift_locale', $post_id) ?: 'en');
    $designation = (int) get_field('gift_designation', $post_id);
    $project     = '';
    if ($designation > 0) {
        $translated = function_exists('pll_get_post') ? (int) pll_get_post($designation, $locale) : 0;
        // A translation still being drafted has no settled title yet.
        if ($translated && get_post_status($translated) !== 'publish') {
            $translated = 0;
        }
        $project    = (string) get_the_title($translated ?: $designation);
    }

    return [
        'locale'        => $locale,
        'amount_cents'  => (int) round(((float) get_field('gift_amount', $post_id)) * 100),
        'date'          => (string) get_field('gift_date', $post_id),
        'frequency'     => 'once',
        'project_title' => $project,
        'portal_url'    => '',
        'donor_name'    => (string) get_field('gift_donor_name', $post_id),
        'donor_address' => (string) get_field('gift_donor_address', $post_id),
        'method'        => (string) get_field('gift_method', $post_id),
        'reference'     => (string) get_field('gift_reference', $post_id),
    ];
}

/**
 * Queues an admin notice for the current user's next screen (the editor
 * redirects after saving, so the notice must outlive this request).
 *
 * @param string $type success, warning or error.
 */
function cdcf_offline_gift_notice(string $type, string $message): void
{
    set_transient('cdcf_offline_gift_notice_' . get_current_user_id(), [$type, $message], 60);
}

/** admin_notices: prints and forgets the queued offline-gift notice. */
function cdcf_offline_gift_render_notice(): void
{
    $key    = 'cdcf_offline_gift_notice_' . get_current_user_id();
    $notice = get_transient($key);
    if (!is_array($notice) || count($notice) !== 2) {
        return;
    }
    delete_transient($key);
    printf(
        '<div class="notice notice-%s is-dismissible"><p>%s</p></div>',
        esc_attr($notice[0]),
        esc_html($notice[1])
    );
}

/**
 * acf/save_post (priority 20, after ACF has stored the fields): titles the
 * gift, then sends its receipt when "Send receipt on save" is ticked. A sent
 * receipt is logged and the box unticked, so saving again sends nothing; a
 * failed one leaves the box ticked, so saving again retries.
 *
 * @param int|string $post_id ACF passes non-post ids ('options', 'user_1').
 */
function cdcf_offline_gift_after_save($post_id): void
{
    static $saving = false;
    if ($saving || !is_numeric($post_id) || get_post_type((int) $post_id) !== 'offline_gift') {
        return;
    }
    $post_id = (int) $post_id;
    $gift    = cdcf_offline_gift_from_post($post_id);

    // wp_update_post re-enters save_post, and ACF with it.
    $saving = true;
    // wp_insert_post unslashes what it is given, so a "\" in a name needs slashing.
    wp_update_post(['ID' => $post_id, 'post_title' => wp_slash(cdcf_offline_gift_title($gift))]);
    $saving = false;

    if (!get_field('gift_send_receipt', $post_id)) {
        return;
    }
    // Private is still published: only its visibility in wp-admin differs.
    if (!in_array(get_post_status($post_id), ['publish', 'private'], true)) {
        cdcf_offline_gift_notice('warning', 'Publish the gift to send its receipt.');
        return;
    }
    $email = trim((string) get_field('gift_donor_email', $post_id));
    if (!is_email($email)) {
        cdcf_offline_gift_notice('error', 'Add a valid donor email to send the receipt.');
        return;
    }

    $sent = wp_mail(
        $email,
        cdcf_donation_email_strings($gift['locale'])['subject'],
        cdcf_donation_receipt_body($gift),
        ['Bcc: ' . cdcf_donation_notify_inbox()]
    );
    if (!$sent) {
        cdcf_offline_gift_notice(
            'error',
            'The receipt could not be sent; the box is still ticked, so saving again retries.'
        );
        return;
    }

    add_post_meta($post_id, '_cdcf_gift_receipt_log', ['sent_at' => time(), 'to' => $email]);
    update_field('gift_send_receipt', 0, $post_id);
    cdcf_offline_gift_notice('success', 'Receipt sent to ' . $email . '.');
}

/** Every receipt sent for a gift, oldest first: [['sent_at' => int, 'to' => string], …]. */
function cdcf_offline_gift_receipt_log(int $post_id): array
{
    return array_values(array_filter(
        (array) get_post_meta($post_id, '_cdcf_gift_receipt_log', false),
        static fn($entry) => is_array($entry) && isset($entry['sent_at'], $entry['to'])
    ));
}

/** acf/prepare_field/name=gift_send_receipt: says "Resend" once a receipt went out. */
function cdcf_offline_gift_receipt_label(array $field): array
{
    $post_id = (int) get_the_ID();
    if ($post_id > 0 && cdcf_offline_gift_receipt_log($post_id) !== []) {
        $field['label'] = 'Resend receipt on save';
    }
    return $field;
}

/** add_meta_boxes_offline_gift: the "Receipts sent" side box. */
function cdcf_offline_gift_add_meta_box(): void
{
    add_meta_box('cdcf-offline-gift-log', 'Receipts sent', 'cdcf_offline_gift_log_meta_box', 'offline_gift', 'side');
}

/** Lists each receipt sent for the gift, or says none has been. */
function cdcf_offline_gift_log_meta_box(WP_Post $post): void
{
    $log = cdcf_offline_gift_receipt_log((int) $post->ID);
    if ($log === []) {
        echo '<p>None yet.</p>';
        return;
    }
    echo '<ul>';
    foreach ($log as $entry) {
        printf(
            '<li>%s — %s</li>',
            esc_html(wp_date('Y-m-d H:i', (int) $entry['sent_at'])),
            esc_html((string) $entry['to'])
        );
    }
    echo '</ul>';
}

/** manage_offline_gift_posts_columns: amount, date, method and receipt after the title. */
function cdcf_offline_gift_columns(array $columns): array
{
    $out = [];
    foreach ($columns as $key => $label) {
        if ($key === 'date') {
            continue; // the post date is when it was recorded, not received
        }
        $out[$key] = $label;
        if ($key === 'title') {
            $out['amount']    = 'Amount';
            $out['gift_date'] = 'Date received';
            $out['method']    = 'Method';
            $out['receipt']   = 'Receipt sent';
        }
    }
    return $out;
}

/** manage_offline_gift_posts_custom_column: prints one of the columns above. */
function cdcf_offline_gift_column(string $column, int $post_id): void
{
    switch ($column) {
        case 'amount':
            echo esc_html('$' . number_format((float) get_field('gift_amount', $post_id), 2));
            break;
        case 'gift_date':
            echo esc_html((string) get_field('gift_date', $post_id));
            break;
        case 'method':
            $labels = cdcf_offline_gift_method_labels();
            $method = (string) get_field('gift_method', $post_id);
            echo esc_html($labels[$method] ?? $method);
            break;
        case 'receipt':
            $log = cdcf_offline_gift_receipt_log($post_id);
            echo esc_html($log === [] ? '—' : wp_date('Y-m-d', (int) end($log)['sent_at']));
            break;
    }
}

/**
 * post_row_actions: no Quick Edit for gifts. It can publish a gift without an
 * ACF save, so its receipt would silently not go out.
 */
function cdcf_offline_gift_row_actions(array $actions, WP_Post $post): array
{
    if ($post->post_type === 'offline_gift') {
        unset($actions['inline hide-if-no-js']);
    }
    return $actions;
}

/** bulk_actions-edit-offline_gift: no Bulk Edit, for the same reason. */
function cdcf_offline_gift_bulk_actions(array $actions): array
{
    unset($actions['edit']);
    return $actions;
}
