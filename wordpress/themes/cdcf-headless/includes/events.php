<?php
defined('ABSPATH') || exit;

/**
 * Events: the `event`, `event_series` and `press_article` content types, their
 * ACF field groups and a few admin helpers.
 *
 * Function bodies live here so they can be unit-tested; the hooks that call
 * them are registered in functions.php. Design:
 * docs/superpowers/specs/2026-12-02-events-design.md
 */

/**
 * Arguments for register_post_type('event').
 */
function cdcf_event_post_type_args(): array
{
    return [
        'labels' => [
            'name'          => __('Events', 'cdcf-headless'),
            'singular_name' => __('Event', 'cdcf-headless'),
        ],
        'public'              => true,
        'show_in_rest'        => true,
        'show_in_graphql'     => true,
        'graphql_single_name' => 'event',
        'graphql_plural_name' => 'events',
        'supports'            => ['title', 'editor', 'excerpt', 'thumbnail', 'custom-fields'],
        'menu_icon'           => 'dashicons-calendar-alt',
        'has_archive'         => false,
        // Matches the Next.js route /events/<slug>.
        'rewrite'             => ['slug' => 'events'],
    ];
}

/**
 * Arguments for register_post_type('event_series').
 */
function cdcf_event_series_post_type_args(): array
{
    return [
        'labels' => [
            'name'          => __('Event Series', 'cdcf-headless'),
            'singular_name' => __('Event Series', 'cdcf-headless'),
        ],
        'public'              => true,
        'show_in_rest'        => true,
        'show_in_graphql'     => true,
        'graphql_single_name' => 'eventSeries',
        'graphql_plural_name' => 'eventSeriesItems',
        'supports'            => ['title', 'editor', 'excerpt', 'thumbnail', 'custom-fields'],
        'show_in_menu'        => 'edit.php?post_type=event',
        'has_archive'         => false,
        // Matches the Next.js route /events/series/<slug>.
        'rewrite'             => ['slug' => 'events/series'],
    ];
}

/**
 * Arguments for register_post_type('press_article'). Not public and not
 * registered with Polylang: one language-neutral post per article.
 */
function cdcf_press_article_post_type_args(): array
{
    return [
        'labels' => [
            'name'          => __('Press Articles', 'cdcf-headless'),
            'singular_name' => __('Press Article', 'cdcf-headless'),
        ],
        'public'              => false,
        'show_ui'             => true,
        // WPGraphQL treats a published post as public only when its type is
        // `public` or `publicly_queryable`; without this the unauthenticated
        // frontend would get no press articles. No rewrite or query var, so
        // the type still has no URL of its own.
        'publicly_queryable'  => true,
        'rewrite'             => false,
        'query_var'           => false,
        'show_in_rest'        => true,
        'show_in_graphql'     => true,
        'graphql_single_name' => 'pressArticle',
        'graphql_plural_name' => 'pressArticles',
        // custom-fields: the ACF REST bridge registers its meta only for
        // types that support it, so scripted writes need it.
        'supports'            => ['title', 'custom-fields'],
        'menu_icon'           => 'dashicons-media-document',
        'show_in_menu'        => 'edit.php?post_type=event',
        'has_archive'         => false,
    ];
}

/**
 * Register the three post types (hooked on init).
 */
function cdcf_register_event_post_types(): void
{
    register_post_type('event', cdcf_event_post_type_args());
    register_post_type('event_series', cdcf_event_series_post_type_args());
    register_post_type('press_article', cdcf_press_article_post_type_args());
}

/**
 * IANA time zones offered for an event (IANA name => label).
 */
function cdcf_event_timezone_choices(): array
{
    return [
        'UTC'                  => 'UTC',
        'Europe/Rome'          => 'Europe/Rome (Italy)',
        'Europe/London'        => 'Europe/London',
        'Europe/Dublin'        => 'Europe/Dublin',
        'Europe/Lisbon'        => 'Europe/Lisbon',
        'Europe/Madrid'        => 'Europe/Madrid',
        'Europe/Paris'         => 'Europe/Paris',
        'Europe/Berlin'        => 'Europe/Berlin',
        'Europe/Brussels'      => 'Europe/Brussels',
        'Europe/Amsterdam'     => 'Europe/Amsterdam',
        'Europe/Vienna'        => 'Europe/Vienna',
        'Europe/Zurich'        => 'Europe/Zurich',
        'Europe/Warsaw'        => 'Europe/Warsaw',
        'Europe/Athens'        => 'Europe/Athens',
        'Europe/Kyiv'          => 'Europe/Kyiv',
        'Europe/Moscow'        => 'Europe/Moscow',
        'Africa/Cairo'         => 'Africa/Cairo',
        'Africa/Lagos'         => 'Africa/Lagos',
        'Africa/Nairobi'       => 'Africa/Nairobi',
        'Africa/Johannesburg'  => 'Africa/Johannesburg',
        'America/New_York'     => 'America/New_York (US Eastern)',
        'America/Chicago'      => 'America/Chicago (US Central)',
        'America/Denver'       => 'America/Denver (US Mountain)',
        'America/Phoenix'      => 'America/Phoenix (US Arizona)',
        'America/Los_Angeles'  => 'America/Los_Angeles (US Pacific)',
        'America/Anchorage'    => 'America/Anchorage',
        'Pacific/Honolulu'     => 'Pacific/Honolulu',
        'America/Toronto'      => 'America/Toronto',
        'America/Mexico_City'  => 'America/Mexico_City',
        'America/Bogota'       => 'America/Bogota',
        'America/Lima'         => 'America/Lima',
        'America/Santiago'     => 'America/Santiago',
        'America/Argentina/Buenos_Aires' => 'America/Argentina/Buenos_Aires',
        'America/Sao_Paulo'    => 'America/Sao_Paulo',
        'Asia/Jerusalem'       => 'Asia/Jerusalem',
        'Asia/Dubai'           => 'Asia/Dubai',
        'Asia/Kolkata'         => 'Asia/Kolkata',
        'Asia/Manila'          => 'Asia/Manila',
        'Asia/Singapore'       => 'Asia/Singapore',
        'Asia/Hong_Kong'       => 'Asia/Hong_Kong',
        'Asia/Seoul'           => 'Asia/Seoul',
        'Asia/Tokyo'           => 'Asia/Tokyo',
        'Australia/Sydney'     => 'Australia/Sydney',
        'Pacific/Auckland'     => 'Pacific/Auckland',
    ];
}

/**
 * ISO 3166-1 alpha-2 country codes => English names.
 */
function cdcf_event_country_choices(): array
{
    return require __DIR__ . '/data/event-countries.php';
}

/**
 * ISO 4217 currencies offered for the event price.
 */
function cdcf_event_currency_choices(): array
{
    return [
        'USD' => 'USD',
        'EUR' => 'EUR',
        'GBP' => 'GBP',
        'CAD' => 'CAD',
        'AUD' => 'AUD',
        'CHF' => 'CHF',
        'BRL' => 'BRL',
        'PLN' => 'PLN',
    ];
}

/**
 * Build one ACF field definition, with GraphQL and REST exposure on.
 */
function cdcf_event_field(string $group, string $name, string $label, string $type, array $extra = []): array
{
    return array_merge([
        'key'             => 'field_' . $group . '_' . $name,
        'label'           => $label,
        'name'            => $name,
        'type'            => $type,
        'show_in_graphql' => true,
        'show_in_rest'    => true,
    ], $extra);
}

// Post types an event or series organizer can be.
const CDCF_EVENT_ORGANIZER_TYPES = ['partner', 'acad_collab'];

/**
 * Event fields, part one: when and where (in editor order).
 */
function cdcf_event_when_where_fields(): array
{
    return [
        cdcf_event_field('event', 'event_start', 'Start (venue wall-clock time)', 'date_time_picker', [
            'required'       => 1,
            'display_format' => 'Y-m-d H:i',
            'return_format'  => 'Y-m-d H:i:s',
            'first_day'      => 1,
        ]),
        cdcf_event_field('event', 'event_end', 'End (venue wall-clock time)', 'date_time_picker', [
            'instructions'   => 'Optional; not before the start.',
            'display_format' => 'Y-m-d H:i',
            'return_format'  => 'Y-m-d H:i:s',
            'first_day'      => 1,
        ]),
        cdcf_event_field('event', 'event_timezone', 'Time zone', 'select', [
            'required'      => 1,
            'choices'       => cdcf_event_timezone_choices(),
            'default_value' => 'Europe/Rome',
            'allow_null'    => 0,
            'return_format' => 'value',
        ]),
        cdcf_event_field('event', 'event_attendance', 'Attendance', 'select', [
            'choices'       => ['in_person' => 'In person', 'online' => 'Online', 'hybrid' => 'Hybrid'],
            'default_value' => 'in_person',
            'allow_null'    => 0,
            'return_format' => 'value',
        ]),
        cdcf_event_field('event', 'event_venue_name', 'Venue name', 'text'),
        cdcf_event_field('event', 'event_street_address', 'Street address', 'text'),
        cdcf_event_field('event', 'event_postal_code', 'Postal code', 'text'),
        cdcf_event_field('event', 'event_city', 'City', 'text'),
        cdcf_event_field('event', 'event_region', 'Region / state', 'text'),
        cdcf_event_field('event', 'event_country', 'Country', 'select', [
            'instructions'  => 'Required unless the event is online.',
            'choices'       => cdcf_event_country_choices(),
            'allow_null'    => 1,
            'ui'            => 1,
            'return_format' => 'value',
        ]),
    ];
}

/**
 * Event fields, part two: status, registration, price and links (in editor
 * order, after the place).
 */
function cdcf_event_status_link_fields(): array
{
    return [
        cdcf_event_field('event', 'event_status', 'Status', 'select', [
            'choices'       => [
                'scheduled'   => 'Scheduled',
                'cancelled'   => 'Cancelled',
                'postponed'   => 'Postponed',
                'rescheduled' => 'Rescheduled',
            ],
            'default_value' => 'scheduled',
            'allow_null'    => 0,
            'return_format' => 'value',
        ]),
        cdcf_event_field('event', 'event_previous_start', 'Previous start (rescheduled only)', 'date_time_picker', [
            'display_format' => 'Y-m-d H:i',
            'return_format'  => 'Y-m-d H:i:s',
            'first_day'      => 1,
        ]),
        cdcf_event_field('event', 'event_registration_url', 'Registration URL', 'url'),
        cdcf_event_field('event', 'event_price', 'Lowest price (0 = free)', 'number', [
            'default_value' => 0,
            'min'           => 0,
            'step'          => 0.01,
        ]),
        cdcf_event_field('event', 'event_price_currency', 'Price currency', 'select', [
            'choices'       => cdcf_event_currency_choices(),
            'default_value' => 'USD',
            'allow_null'    => 0,
            'return_format' => 'value',
        ]),
        cdcf_event_field('event', 'event_highlights', 'Highlights line', 'text', [
            'instructions' => 'Short line for past-event cards, e.g. "60+ participants · 15+ projects".',
        ]),
        cdcf_event_field('event', 'event_writeup', 'Write-up (optional, after the event)', 'wysiwyg', [
            'instructions' => 'A short summary of the turnout and the results, shown below the announcement '
                . 'under "What happened". Leave the description above as it was announced.',
            'media_upload' => 0,
            'tabs'         => 'all',
        ]),
        cdcf_event_field('event', 'event_series', 'Series', 'relationship', [
            'post_type'     => ['event_series'],
            'max'           => 1,
            'return_format' => 'object',
        ]),
        cdcf_event_field('event', 'event_organizers', 'Co-organizers', 'relationship', [
            'post_type'     => CDCF_EVENT_ORGANIZER_TYPES,
            'return_format' => 'object',
        ]),
        cdcf_event_field('event', 'event_press', 'Press coverage', 'relationship', [
            'post_type'     => ['press_article'],
            'return_format' => 'object',
        ]),
    ];
}

/**
 * The ACF field group for events.
 */
function cdcf_event_field_group(): array
{
    return [
        'key'                => 'group_event_fields',
        'title'              => 'Event Fields',
        'fields'             => array_merge(cdcf_event_when_where_fields(), cdcf_event_status_link_fields()),
        'location'           => [[['param' => 'post_type', 'operator' => '==', 'value' => 'event']]],
        'show_in_graphql'    => true,
        'graphql_field_name' => 'eventFields',
        'menu_order'         => 0,
    ];
}

/**
 * The ACF field group for event series.
 */
function cdcf_event_series_field_group(): array
{
    return [
        'key'                => 'group_event_series_fields',
        'title'              => 'Event Series Fields',
        'fields'             => [
            cdcf_event_field('event_series', 'series_organizers', 'Organizers', 'relationship', [
                'post_type'     => CDCF_EVENT_ORGANIZER_TYPES,
                'return_format' => 'object',
            ]),
        ],
        'location'           => [[['param' => 'post_type', 'operator' => '==', 'value' => 'event_series']]],
        'show_in_graphql'    => true,
        'graphql_field_name' => 'eventSeriesFields',
        'menu_order'         => 0,
    ];
}

/**
 * The ACF field group for press articles.
 */
function cdcf_press_article_field_group(): array
{
    return [
        'key'                => 'group_press_article_fields',
        'title'              => 'Press Article Fields',
        'fields'             => [
            cdcf_event_field('press_article', 'press_outlet', 'Outlet', 'text'),
            cdcf_event_field('press_article', 'press_url', 'URL', 'url'),
            cdcf_event_field('press_article', 'press_language', 'Language', 'select', [
                'choices'       => [
                    'en' => 'English', 'it' => 'Italian', 'es' => 'Spanish', 'fr' => 'French',
                    'pt' => 'Portuguese', 'de' => 'German', 'pl' => 'Polish', 'nl' => 'Dutch',
                    'other' => 'Other',
                ],
                'default_value' => 'en',
                'allow_null'    => 0,
                'return_format' => 'value',
            ]),
            cdcf_event_field('press_article', 'press_date', 'Date', 'date_picker', [
                'display_format' => 'Y-m-d',
                'return_format'  => 'Y-m-d',
                'first_day'      => 1,
            ]),
        ],
        'location'           => [[['param' => 'post_type', 'operator' => '==', 'value' => 'press_article']]],
        'show_in_graphql'    => true,
        'graphql_field_name' => 'pressArticleFields',
        'menu_order'         => 0,
    ];
}

/**
 * The three ACF field groups for events, series and press articles.
 */
function cdcf_event_field_groups(): array
{
    return [
        cdcf_event_field_group(),
        cdcf_event_series_field_group(),
        cdcf_press_article_field_group(),
    ];
}

/**
 * The error message when `$end` is before `$start`, else null. Both are wall
 * times in the event's own zone, so they compare directly; an empty or
 * unparseable value is left to the field's own checks.
 */
function cdcf_event_end_error(string $start, string $end): ?string
{
    if ($start === '' || $end === '') {
        return null;
    }
    $utc   = new DateTimeZone('UTC');
    $begin = date_create_immutable($start, $utc);
    $until = date_create_immutable($end, $utc);
    if ($begin === false || $until === false || $until >= $begin) {
        return null;
    }
    return __('The end cannot be before the start.', 'cdcf-headless');
}

/**
 * The value an event field was given in the ACF form being validated, or ''.
 * ACF checks its own nonce before it runs value validation.
 */
function cdcf_event_submitted_value(string $name): string
{
    // phpcs:ignore WordPress.Security.NonceVerification.Missing -- ACF verified its nonce before validating.
    $acf   = isset($_POST['acf']) && is_array($_POST['acf']) ? $_POST['acf'] : [];
    $value = $acf['field_event_' . $name] ?? '';
    return is_string($value) ? sanitize_text_field(wp_unslash($value)) : '';
}

/**
 * Refuse an end before the start in wp-admin
 * (hooked on acf/validate_value/name=event_end).
 *
 * @param bool|string $valid
 * @param mixed       $value
 * @return bool|string
 */
function cdcf_event_validate_end($valid, $value, array $field)
{
    if ($valid !== true || ($field['key'] ?? '') !== 'field_event_event_end') {
        return $valid;
    }
    $error = cdcf_event_end_error(cdcf_event_submitted_value('event_start'), is_string($value) ? $value : '');
    return $error ?? $valid;
}

/**
 * Require a country unless the event is online
 * (hooked on acf/validate_value/name=event_country).
 *
 * @param bool|string $valid
 * @param mixed       $value
 * @return bool|string
 */
function cdcf_event_validate_country($valid, $value, array $field)
{
    if ($valid !== true || ($field['key'] ?? '') !== 'field_event_event_country') {
        return $valid;
    }
    if (!empty($value) || cdcf_event_submitted_value('event_attendance') === 'online') {
        return $valid;
    }
    return __('Choose a country, or set the attendance to Online.', 'cdcf-headless');
}

/**
 * An event field's value after a REST write: the request's `meta` or `acf`
 * value when it sets one, else the stored value.
 */
function cdcf_event_rest_value(WP_REST_Request $request, int $post_id, string $name): string
{
    foreach (['meta', 'acf'] as $param) {
        $values = $request->get_param($param);
        if (is_array($values) && array_key_exists($name, $values)) {
            return is_string($values[$name]) ? $values[$name] : '';
        }
    }
    return $post_id > 0 ? (string) get_post_meta($post_id, $name, true) : '';
}

/**
 * Whether a REST write sets event field `$name` in its `meta` or `acf`.
 */
function cdcf_event_rest_sets(WP_REST_Request $request, string $name): bool
{
    foreach (['meta', 'acf'] as $param) {
        $values = $request->get_param($param);
        if (is_array($values) && array_key_exists($name, $values)) {
            return true;
        }
    }
    return false;
}

/**
 * Whether `$value` is a wall time as ACF stores it (`Y-m-d H:i:s`).
 */
function cdcf_event_is_wall_time(string $value): bool
{
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $value, new DateTimeZone('UTC'));
    return $parsed !== false && $parsed->format('Y-m-d H:i:s') === $value;
}

/**
 * The error message when a REST write sets a start or end that is not a wall
 * time, else null. An empty end is allowed (the event has no set end).
 */
function cdcf_event_rest_time_error(WP_REST_Request $request): ?string
{
    foreach (['event_start', 'event_end'] as $name) {
        if (!cdcf_event_rest_sets($request, $name)) {
            continue;
        }
        $value = cdcf_event_rest_value($request, 0, $name);
        if (($value !== '' || $name === 'event_start') && !cdcf_event_is_wall_time($value)) {
            return __('Dates must be given as YYYY-MM-DD HH:MM:SS.', 'cdcf-headless');
        }
    }
    return null;
}

/**
 * The error message when a REST write that sets the attendance or country
 * leaves an event that is not online without a country, else null. Writes
 * that set neither are not checked, so unrelated updates still go through.
 */
function cdcf_event_rest_country_error(WP_REST_Request $request, int $post_id): ?string
{
    if (!cdcf_event_rest_sets($request, 'event_attendance') && !cdcf_event_rest_sets($request, 'event_country')) {
        return null;
    }
    if (cdcf_event_rest_value($request, $post_id, 'event_attendance') === 'online'
        || cdcf_event_rest_value($request, $post_id, 'event_country') !== '') {
        return null;
    }
    return __('Choose a country, or set the attendance to Online.', 'cdcf-headless');
}

/**
 * Refuse a REST write that leaves an event with a malformed date, ending
 * before it starts, or away from home without a country
 * (hooked on rest_pre_insert_event). REST writes go through the meta bridge,
 * not ACF's form validation, so the ACF checks above do not see them.
 *
 * @param stdClass|WP_Error $prepared_post
 * @return stdClass|WP_Error
 */
function cdcf_event_rest_pre_insert($prepared_post, WP_REST_Request $request)
{
    if (is_wp_error($prepared_post)) {
        return $prepared_post;
    }
    $post_id = (int) ($request->get_param('id') ?? 0);
    $checks  = [
        'cdcf_event_bad_date'         => fn () => cdcf_event_rest_time_error($request),
        'cdcf_event_end_before_start' => fn () => cdcf_event_end_error(
            cdcf_event_rest_value($request, $post_id, 'event_start'),
            cdcf_event_rest_value($request, $post_id, 'event_end')
        ),
        'cdcf_event_country_required' => fn () => cdcf_event_rest_country_error($request, $post_id),
    ];
    foreach ($checks as $code => $check) {
        $error = $check();
        if ($error !== null) {
            return new WP_Error($code, $error, ['status' => 400]);
        }
    }
    return $prepared_post;
}

/**
 * Register the ACF field groups (hooked on acf/init).
 */
function cdcf_register_event_field_groups(): void
{
    if (!function_exists('acf_add_local_field_group')) {
        return;
    }
    foreach (cdcf_event_field_groups() as $group) {
        acf_add_local_field_group($group);
    }
}

/**
 * On a non-English event, remind editors that the shared fields live on the
 * English event (hooked on admin_notices).
 */
function cdcf_event_shared_fields_notice(): void
{
    $screen = function_exists('get_current_screen') ? get_current_screen() : null;
    if (!is_object($screen) || ($screen->post_type ?? '') !== 'event') {
        return;
    }
    if (!function_exists('pll_get_post_language')) {
        return;
    }
    $lang = pll_get_post_language((int) get_the_ID(), 'slug');
    if (!$lang || $lang === 'en') {
        return;
    }
    echo '<div class="notice notice-info"><p>'
        . esc_html__('Dates, links, organizers and press are edited on the English event.', 'cdcf-headless')
        . '</p></div>';
}

/**
 * Append image-size help under the featured-image box of an event
 * (hooked on admin_post_thumbnail_html).
 */
function cdcf_event_thumbnail_help(string $content, $post_id = 0): string
{
    if (get_post_type((int) $post_id) !== 'event') {
        return $content;
    }
    return $content . '<p class="description">'
        . esc_html__('Use an image at least 1920 px wide.', 'cdcf-headless') . '</p>';
}
