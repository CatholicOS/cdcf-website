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
    return [
        'AD' => 'Andorra',
        'AE' => 'United Arab Emirates',
        'AF' => 'Afghanistan',
        'AG' => 'Antigua & Barbuda',
        'AI' => 'Anguilla',
        'AL' => 'Albania',
        'AM' => 'Armenia',
        'AO' => 'Angola',
        'AQ' => 'Antarctica',
        'AR' => 'Argentina',
        'AS' => 'American Samoa',
        'AT' => 'Austria',
        'AU' => 'Australia',
        'AW' => 'Aruba',
        'AX' => 'Åland Islands',
        'AZ' => 'Azerbaijan',
        'BA' => 'Bosnia & Herzegovina',
        'BB' => 'Barbados',
        'BD' => 'Bangladesh',
        'BE' => 'Belgium',
        'BF' => 'Burkina Faso',
        'BG' => 'Bulgaria',
        'BH' => 'Bahrain',
        'BI' => 'Burundi',
        'BJ' => 'Benin',
        'BL' => 'St. Barthélemy',
        'BM' => 'Bermuda',
        'BN' => 'Brunei',
        'BO' => 'Bolivia',
        'BQ' => 'Caribbean Netherlands',
        'BR' => 'Brazil',
        'BS' => 'Bahamas',
        'BT' => 'Bhutan',
        'BV' => 'Bouvet Island',
        'BW' => 'Botswana',
        'BY' => 'Belarus',
        'BZ' => 'Belize',
        'CA' => 'Canada',
        'CC' => 'Cocos (Keeling) Islands',
        'CD' => 'Congo - Kinshasa',
        'CF' => 'Central African Republic',
        'CG' => 'Congo - Brazzaville',
        'CH' => 'Switzerland',
        'CI' => 'Côte d’Ivoire',
        'CK' => 'Cook Islands',
        'CL' => 'Chile',
        'CM' => 'Cameroon',
        'CN' => 'China',
        'CO' => 'Colombia',
        'CR' => 'Costa Rica',
        'CU' => 'Cuba',
        'CV' => 'Cape Verde',
        'CW' => 'Curaçao',
        'CX' => 'Christmas Island',
        'CY' => 'Cyprus',
        'CZ' => 'Czechia',
        'DE' => 'Germany',
        'DJ' => 'Djibouti',
        'DK' => 'Denmark',
        'DM' => 'Dominica',
        'DO' => 'Dominican Republic',
        'DZ' => 'Algeria',
        'EC' => 'Ecuador',
        'EE' => 'Estonia',
        'EG' => 'Egypt',
        'EH' => 'Western Sahara',
        'ER' => 'Eritrea',
        'ES' => 'Spain',
        'ET' => 'Ethiopia',
        'FI' => 'Finland',
        'FJ' => 'Fiji',
        'FK' => 'Falkland Islands',
        'FM' => 'Micronesia',
        'FO' => 'Faroe Islands',
        'FR' => 'France',
        'GA' => 'Gabon',
        'GB' => 'United Kingdom',
        'GD' => 'Grenada',
        'GE' => 'Georgia',
        'GF' => 'French Guiana',
        'GG' => 'Guernsey',
        'GH' => 'Ghana',
        'GI' => 'Gibraltar',
        'GL' => 'Greenland',
        'GM' => 'Gambia',
        'GN' => 'Guinea',
        'GP' => 'Guadeloupe',
        'GQ' => 'Equatorial Guinea',
        'GR' => 'Greece',
        'GS' => 'South Georgia & South Sandwich Islands',
        'GT' => 'Guatemala',
        'GU' => 'Guam',
        'GW' => 'Guinea-Bissau',
        'GY' => 'Guyana',
        'HK' => 'Hong Kong SAR China',
        'HM' => 'Heard & McDonald Islands',
        'HN' => 'Honduras',
        'HR' => 'Croatia',
        'HT' => 'Haiti',
        'HU' => 'Hungary',
        'ID' => 'Indonesia',
        'IE' => 'Ireland',
        'IL' => 'Israel',
        'IM' => 'Isle of Man',
        'IN' => 'India',
        'IO' => 'British Indian Ocean Territory',
        'IQ' => 'Iraq',
        'IR' => 'Iran',
        'IS' => 'Iceland',
        'IT' => 'Italy',
        'JE' => 'Jersey',
        'JM' => 'Jamaica',
        'JO' => 'Jordan',
        'JP' => 'Japan',
        'KE' => 'Kenya',
        'KG' => 'Kyrgyzstan',
        'KH' => 'Cambodia',
        'KI' => 'Kiribati',
        'KM' => 'Comoros',
        'KN' => 'St. Kitts & Nevis',
        'KP' => 'North Korea',
        'KR' => 'South Korea',
        'KW' => 'Kuwait',
        'KY' => 'Cayman Islands',
        'KZ' => 'Kazakhstan',
        'LA' => 'Laos',
        'LB' => 'Lebanon',
        'LC' => 'St. Lucia',
        'LI' => 'Liechtenstein',
        'LK' => 'Sri Lanka',
        'LR' => 'Liberia',
        'LS' => 'Lesotho',
        'LT' => 'Lithuania',
        'LU' => 'Luxembourg',
        'LV' => 'Latvia',
        'LY' => 'Libya',
        'MA' => 'Morocco',
        'MC' => 'Monaco',
        'MD' => 'Moldova',
        'ME' => 'Montenegro',
        'MF' => 'St. Martin',
        'MG' => 'Madagascar',
        'MH' => 'Marshall Islands',
        'MK' => 'North Macedonia',
        'ML' => 'Mali',
        'MM' => 'Myanmar (Burma)',
        'MN' => 'Mongolia',
        'MO' => 'Macao SAR China',
        'MP' => 'Northern Mariana Islands',
        'MQ' => 'Martinique',
        'MR' => 'Mauritania',
        'MS' => 'Montserrat',
        'MT' => 'Malta',
        'MU' => 'Mauritius',
        'MV' => 'Maldives',
        'MW' => 'Malawi',
        'MX' => 'Mexico',
        'MY' => 'Malaysia',
        'MZ' => 'Mozambique',
        'NA' => 'Namibia',
        'NC' => 'New Caledonia',
        'NE' => 'Niger',
        'NF' => 'Norfolk Island',
        'NG' => 'Nigeria',
        'NI' => 'Nicaragua',
        'NL' => 'Netherlands',
        'NO' => 'Norway',
        'NP' => 'Nepal',
        'NR' => 'Nauru',
        'NU' => 'Niue',
        'NZ' => 'New Zealand',
        'OM' => 'Oman',
        'PA' => 'Panama',
        'PE' => 'Peru',
        'PF' => 'French Polynesia',
        'PG' => 'Papua New Guinea',
        'PH' => 'Philippines',
        'PK' => 'Pakistan',
        'PL' => 'Poland',
        'PM' => 'St. Pierre & Miquelon',
        'PN' => 'Pitcairn Islands',
        'PR' => 'Puerto Rico',
        'PS' => 'Palestinian Territories',
        'PT' => 'Portugal',
        'PW' => 'Palau',
        'PY' => 'Paraguay',
        'QA' => 'Qatar',
        'RE' => 'Réunion',
        'RO' => 'Romania',
        'RS' => 'Serbia',
        'RU' => 'Russia',
        'RW' => 'Rwanda',
        'SA' => 'Saudi Arabia',
        'SB' => 'Solomon Islands',
        'SC' => 'Seychelles',
        'SD' => 'Sudan',
        'SE' => 'Sweden',
        'SG' => 'Singapore',
        'SH' => 'St. Helena',
        'SI' => 'Slovenia',
        'SJ' => 'Svalbard & Jan Mayen',
        'SK' => 'Slovakia',
        'SL' => 'Sierra Leone',
        'SM' => 'San Marino',
        'SN' => 'Senegal',
        'SO' => 'Somalia',
        'SR' => 'Suriname',
        'SS' => 'South Sudan',
        'ST' => 'São Tomé & Príncipe',
        'SV' => 'El Salvador',
        'SX' => 'Sint Maarten',
        'SY' => 'Syria',
        'SZ' => 'Eswatini',
        'TC' => 'Turks & Caicos Islands',
        'TD' => 'Chad',
        'TF' => 'French Southern Territories',
        'TG' => 'Togo',
        'TH' => 'Thailand',
        'TJ' => 'Tajikistan',
        'TK' => 'Tokelau',
        'TL' => 'Timor-Leste',
        'TM' => 'Turkmenistan',
        'TN' => 'Tunisia',
        'TO' => 'Tonga',
        'TR' => 'Türkiye',
        'TT' => 'Trinidad & Tobago',
        'TV' => 'Tuvalu',
        'TW' => 'Taiwan',
        'TZ' => 'Tanzania',
        'UA' => 'Ukraine',
        'UG' => 'Uganda',
        'UM' => 'U.S. Outlying Islands',
        'US' => 'United States',
        'UY' => 'Uruguay',
        'UZ' => 'Uzbekistan',
        'VA' => 'Vatican City',
        'VC' => 'St. Vincent & Grenadines',
        'VE' => 'Venezuela',
        'VG' => 'British Virgin Islands',
        'VI' => 'U.S. Virgin Islands',
        'VN' => 'Vietnam',
        'VU' => 'Vanuatu',
        'WF' => 'Wallis & Futuna',
        'WS' => 'Samoa',
        'YE' => 'Yemen',
        'YT' => 'Mayotte',
        'ZA' => 'South Africa',
        'ZM' => 'Zambia',
        'ZW' => 'Zimbabwe',
    ];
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

/**
 * The three ACF field groups for events, series and press articles.
 */
function cdcf_event_field_groups(): array
{
    $organizer_types = ['partner', 'acad_collab'];

    $event_fields = [
        cdcf_event_field('event', 'event_start', 'Start (venue wall-clock time)', 'date_time_picker', [
            'required'       => 1,
            'display_format' => 'Y-m-d H:i',
            'return_format'  => 'Y-m-d H:i:s',
            'first_day'      => 1,
        ]),
        cdcf_event_field('event', 'event_end', 'End (venue wall-clock time)', 'date_time_picker', [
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
        cdcf_event_field('event', 'event_has_writeup', 'Write-up has replaced the description', 'true_false', [
            'ui'            => 1,
            'default_value' => 0,
        ]),
        cdcf_event_field('event', 'event_venue_name', 'Venue name', 'text'),
        cdcf_event_field('event', 'event_street_address', 'Street address', 'text'),
        cdcf_event_field('event', 'event_postal_code', 'Postal code', 'text'),
        cdcf_event_field('event', 'event_city', 'City', 'text'),
        cdcf_event_field('event', 'event_region', 'Region / state', 'text'),
        cdcf_event_field('event', 'event_country', 'Country', 'select', [
            'choices'       => cdcf_event_country_choices(),
            'allow_null'    => 1,
            'ui'            => 1,
            'return_format' => 'value',
        ]),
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
        cdcf_event_field('event', 'event_series', 'Series', 'relationship', [
            'post_type'     => ['event_series'],
            'max'           => 1,
            'return_format' => 'object',
        ]),
        cdcf_event_field('event', 'event_organizers', 'Co-organizers', 'relationship', [
            'post_type'     => $organizer_types,
            'return_format' => 'object',
        ]),
        cdcf_event_field('event', 'event_press', 'Press coverage', 'relationship', [
            'post_type'     => ['press_article'],
            'return_format' => 'object',
        ]),
    ];

    $series_fields = [
        cdcf_event_field('event_series', 'series_organizers', 'Organizers', 'relationship', [
            'post_type'     => $organizer_types,
            'return_format' => 'object',
        ]),
    ];

    $press_fields = [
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
    ];

    return [
        [
            'key'                => 'group_event_fields',
            'title'              => 'Event Fields',
            'fields'             => $event_fields,
            'location'           => [[['param' => 'post_type', 'operator' => '==', 'value' => 'event']]],
            'show_in_graphql'    => true,
            'graphql_field_name' => 'eventFields',
            'menu_order'         => 0,
        ],
        [
            'key'                => 'group_event_series_fields',
            'title'              => 'Event Series Fields',
            'fields'             => $series_fields,
            'location'           => [[['param' => 'post_type', 'operator' => '==', 'value' => 'event_series']]],
            'show_in_graphql'    => true,
            'graphql_field_name' => 'eventSeriesFields',
            'menu_order'         => 0,
        ],
        [
            'key'                => 'group_press_article_fields',
            'title'              => 'Press Article Fields',
            'fields'             => $press_fields,
            'location'           => [[['param' => 'post_type', 'operator' => '==', 'value' => 'press_article']]],
            'show_in_graphql'    => true,
            'graphql_field_name' => 'pressArticleFields',
            'menu_order'         => 0,
        ],
    ];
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
