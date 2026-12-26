<?php
/**
 * An event's details, for the website's editor (/my-events).
 *
 * The website shows the shared details (time, place, price, links) of the
 * published English version, and without one, each version's own
 * (lib/events/model.ts). So they are written to every version, and are right
 * in all languages whether or not English is published. Which copy counts when
 * they differ: English when it is published, otherwise the original.
 *
 * The venue and the city are text that each language translates. When they
 * change, every version gets the new wording as written, until translated. The
 * highlights and the write-up are only shown in another language once
 * translated.
 */

defined('ABSPATH') || exit;

/** Shared details: the name in requests => the ACF field. */
const CDCF_EVENT_SHARED = [
    'start'            => 'event_start',
    'end'              => 'event_end',
    'timezone'         => 'event_timezone',
    'attendance'       => 'event_attendance',
    'street_address'   => 'event_street_address',
    'postal_code'      => 'event_postal_code',
    'region'           => 'event_region',
    'country'          => 'event_country',
    'registration_url' => 'event_registration_url',
    'price'            => 'event_price',
    'currency'         => 'event_price_currency',
    'series'           => 'event_series',
    'organizers'       => 'event_organizers',
    'status'           => 'event_status',
    'previous_start'   => 'event_previous_start',
    'press'            => 'event_press',
];

/** Details that are text, translated in each language. */
const CDCF_EVENT_TEXTS = ['venue_name' => 'event_venue_name', 'city' => 'event_city'];

/** Texts about what happened. The other versions keep theirs until translated. */
const CDCF_EVENT_FOLLOW_UP = ['highlights' => 'event_highlights', 'writeup' => 'event_writeup'];

/** What an event without a value has, as in WordPress's own form. */
const CDCF_EVENT_DEFAULTS = ['timezone' => 'Europe/Rome', 'attendance' => 'in_person', 'currency' => 'USD', 'status' => 'scheduled'];

/** What an online event does not have. */
const CDCF_EVENT_PLACE = ['venue_name', 'street_address', 'postal_code', 'city', 'region', 'country'];

/**
 * Every version of an event, itself included. Those in the trash are only of
 * interest to what writes details: they may be taken out again.
 *
 * @return array<string, int> Language => post id.
 */
function cdcf_event_versions(int $id, bool $with_trash = false): array {
    $gone = $with_trash ? [false] : [false, 'trash'];
    $group = function_exists('pll_get_post_translations') ? (array) pll_get_post_translations($id) : [];
    $group = array_map('intval', $group);
    if (!in_array($id, $group, true)) {
        $group[(string) pll_get_post_language($id)] = $id;
    }
    return array_filter($group, static fn (int $version): bool => !in_array(get_post_status($version), $gone, true));
}

/**
 * The version a post is chosen and linked by, whichever is given: the English
 * one if it is published, else another that is. The page finds its own from it.
 */
function cdcf_event_link_id(int $id): int {
    $group     = array_map('intval', (array) pll_get_post_translations($id));
    $published = array_filter($group, static fn (int $version): bool => get_post_status($version) === 'publish');
    return $published['en'] ?? (reset($published) ?: $id);
}

/**
 * The posts an event is linked to, each once: any version leads to all.
 *
 * @return list<int>
 */
function cdcf_event_link_ids(mixed $value): array {
    $ids = array_filter(array_map('absint', (array) $value));
    return array_values(array_unique(array_map('cdcf_event_link_id', $ids)));
}

/** A detail as requests have it: text, a price, an id or a list of ids. */
function cdcf_event_detail_value(string $name, mixed $value): string|float|int|array {
    return match ($name) {
        'price'               => (float) $value,
        'organizers', 'press' => cdcf_event_link_ids($value),
        'series'              => cdcf_event_link_ids($value)[0] ?? 0,
        default               => is_scalar($value) && (string) $value !== '' ? (string) $value : (CDCF_EVENT_DEFAULTS[$name] ?? ''),
    };
}

/** A detail as ACF stores it. */
function cdcf_event_detail_stored(string $name, mixed $value): mixed {
    return match ($name) {
        'price'  => (string) $value,
        'series' => $value > 0 ? [$value] : [],
        default  => $value,
    };
}

function cdcf_read_event_detail(string $name, string $field, int $id): string|float|int|array {
    return cdcf_event_detail_value($name, get_field($field, $id, false));
}

/** The version whose shared details count: English when public, else the original. */
function cdcf_event_details_source(int $original_id): int {
    $english = cdcf_event_versions($original_id)['en'] ?? 0;
    return $english > 0 && get_post_status($english) === 'publish' ? $english : $original_id;
}

/** @return array<string, string|float|int|list<int>> An event's details, as requests have them. */
function cdcf_event_details(int $original_id): array {
    $source  = cdcf_event_details_source($original_id);
    $details = [];
    foreach (CDCF_EVENT_SHARED as $name => $field) {
        $details[$name] = cdcf_read_event_detail($name, $field, $source);
    }
    foreach (CDCF_EVENT_TEXTS + CDCF_EVENT_FOLLOW_UP as $name => $field) {
        $details[$name] = cdcf_read_event_detail($name, $field, $original_id);
    }
    return $details;
}

/**
 * `sanitize_callback` of a request's `details`: the known ones, cleaned. What
 * cannot be read is left for cdcf_event_details_error() to refuse. The start
 * shown before is not a request's to say (cdcf_event_changes()).
 */
function cdcf_sanitize_event_details(mixed $sent): array {
    $sent  = is_array($sent) || is_object($sent) ? (array) $sent : [];
    $clean = [];
    foreach (array_keys(CDCF_EVENT_SHARED + CDCF_EVENT_TEXTS + CDCF_EVENT_FOLLOW_UP) as $name) {
        if ($name === 'previous_start' || !array_key_exists($name, $sent)) {
            continue;
        }
        $value = $sent[$name];
        $clean[$name] = match ($name) {
            'price'                         => is_numeric($value) ? (float) $value : -1.0,
            'series', 'organizers', 'press' => cdcf_event_detail_value($name, $value),
            // sanitize_text_field() would drop the escapes of a link.
            'registration_url'              => cdcf_clean_event_link(is_scalar($value) ? trim((string) $value) : ''),
            'writeup'                       => wp_kses_post(is_scalar($value) ? (string) $value : ''),
            default                         => sanitize_text_field(is_scalar($value) ? (string) $value : ''),
        };
    }
    return $clean;
}

/** An http(s) link, cleaned; any other as it is, to be refused. */
function cdcf_clean_event_link(string $url): string {
    return esc_url_raw($url, ['http', 'https']) ?: $url;
}

function cdcf_event_field_error(string $code, string $field, string $message): WP_Error {
    return new WP_Error($code, $message, ['status' => 400, 'field' => $field]);
}

/** Whether these posts may be chosen: published, and of these types. */
function cdcf_event_may_link(array $ids, array $types, array $stored): bool {
    foreach (array_diff($ids, $stored) as $id) {
        if (!in_array(get_post_type($id), $types, true) || get_post_status($id) !== 'publish') {
            return false;
        }
    }
    return true;
}

/** The first detail with a value that is never allowed, or null. */
function cdcf_event_invalid_field(array $details, array $stored): ?string {
    $checks = [
        'start'            => $details['start'] === '' || cdcf_event_is_wall_time($details['start']),
        'end'              => ($details['end'] === '' || cdcf_event_is_wall_time($details['end']))
            && cdcf_event_end_error($details['start'], $details['end']) === null,
        'timezone'         => isset(cdcf_event_timezone_choices()[$details['timezone']]),
        'attendance'       => in_array($details['attendance'], ['in_person', 'online', 'hybrid'], true),
        'country'          => $details['country'] === '' || isset(cdcf_event_country_choices()[$details['country']]),
        'registration_url' => $details['registration_url'] === ''
            || preg_match('#^https?://[^\s/]#i', $details['registration_url']) === 1,
        'price'            => $details['price'] >= 0,
        'currency'         => isset(cdcf_event_currency_choices()[$details['currency']]),
        'series'           => cdcf_event_may_link(array_filter([$details['series']]), ['event_series'], [$stored['series']]),
        'organizers'       => cdcf_event_may_link($details['organizers'], CDCF_EVENT_ORGANIZER_TYPES, $stored['organizers']),
        'press'            => cdcf_event_may_link($details['press'], ['press_article'], $stored['press']),
        // Rescheduled needs the date it was moved from.
        'status'           => in_array($details['status'], ['scheduled', 'cancelled', 'postponed'], true)
            || ($details['status'] === 'rescheduled' && $details['previous_start'] !== ''),
    ];
    foreach ($checks as $name => $valid) {
        // A choice made before stays, though it is no longer offered.
        $kept = in_array($name, ['timezone', 'country', 'currency', 'status'], true) && $details[$name] === $stored[$name];
        if (!$valid && !$kept) {
            return $name;
        }
    }
    return null;
}

/**
 * Why these details cannot be saved, or null.
 *
 * @param array $stored   The details as they are now.
 * @param bool  $complete Whether the event is to be public, now or later.
 */
function cdcf_event_details_error(array $details, array $stored, bool $complete): ?WP_Error {
    $invalid = cdcf_event_invalid_field($details, $stored);
    if ($invalid !== null) {
        return cdcf_event_field_error('invalid_event', $invalid, "This event has an invalid detail: {$invalid}.");
    }
    if ($complete && $details['start'] === '') {
        return cdcf_event_field_error('event_incomplete', 'start', 'A published event needs a start.');
    }
    if ($complete && $details['country'] === '' && $details['attendance'] !== 'online') {
        return cdcf_event_field_error('event_incomplete', 'country', 'Choose a country, or set the attendance to online.');
    }
    return null;
}

/**
 * Write one detail to one version, if it holds something else.
 *
 * @return bool Whether it now holds the value; update_field() answers false
 *              for a failed write and an unchanged value alike.
 */
function cdcf_write_event_detail(string $name, string $field, mixed $value, int $id): bool {
    $stored = cdcf_event_detail_stored($name, $value);
    if (get_field($field, $id, false) === $stored) {
        return true;
    }
    update_field('field_event_' . $field, wp_slash($stored), $id);
    return cdcf_read_event_detail($name, $field, $id) === cdcf_event_detail_value($name, $value);
}

/**
 * Write an event's details: the shared ones to every version, its texts to the
 * original, and to the others when they are empty. A new venue or city goes to
 * the others too.
 *
 * @param array $before The details as they were.
 * @return bool Whether every version holds them.
 */
function cdcf_write_event_details(int $original_id, array $details, array $before): bool {
    if ($details['attendance'] === 'online') {
        $details = array_replace($details, array_fill_keys(CDCF_EVENT_PLACE, ''));
    }
    $written = true;
    foreach (cdcf_event_versions($original_id, true) as $id) {
        foreach (CDCF_EVENT_SHARED as $name => $field) {
            $written = cdcf_write_event_detail($name, $field, $details[$name], $id) && $written;
        }
        foreach (CDCF_EVENT_TEXTS + CDCF_EVENT_FOLLOW_UP as $name => $field) {
            $changed = isset(CDCF_EVENT_TEXTS[$name]) && $details[$name] !== $before[$name];
            if ($id === $original_id || $details[$name] === '' || $changed) {
                $written = cdcf_write_event_detail($name, $field, $details[$name], $id) && $written;
            }
        }
    }
    return $written;
}

/**
 * What every version holds now, to be put back if a save fails: each has its
 * own wording of the texts.
 *
 * @return array<int, array<string, mixed>> Post id => detail => value.
 */
function cdcf_event_snapshot(int $original_id): array {
    $snapshot = [];
    foreach (cdcf_event_versions($original_id, true) as $id) {
        foreach (CDCF_EVENT_SHARED + CDCF_EVENT_TEXTS + CDCF_EVENT_FOLLOW_UP as $name => $field) {
            $snapshot[$id][$name] = cdcf_read_event_detail($name, $field, $id);
        }
    }
    return $snapshot;
}

function cdcf_restore_event(array $snapshot): void {
    foreach ($snapshot as $id => $details) {
        foreach (CDCF_EVENT_SHARED + CDCF_EVENT_TEXTS + CDCF_EVENT_FOLLOW_UP as $name => $field) {
            cdcf_write_event_detail($name, $field, $details[$name], $id);
        }
    }
}

/**
 * Remove from a translation the texts its original no longer has. The save did
 * so already, but a translation begun before it may have put them back, and
 * the next one says nothing about a text that is empty.
 *
 * @return bool Whether none of them is left.
 */
function cdcf_remove_emptied_event_texts(int $original_id, int $translation_id): bool {
    $removed = true;
    if ((string) get_post($original_id)->post_excerpt === '' && (string) get_post($translation_id)->post_excerpt !== '') {
        $removed = (int) wp_update_post(['ID' => $translation_id, 'post_excerpt' => '']) > 0;
    }
    foreach (CDCF_EVENT_TEXTS + CDCF_EVENT_FOLLOW_UP as $name => $field) {
        if (cdcf_read_event_detail($name, $field, $original_id) === '') {
            $removed = cdcf_write_event_detail($name, $field, '', $translation_id) && $removed;
        }
    }
    return $removed;
}

/** Give a new version the shared details that count; its texts are translated. */
function cdcf_copy_event_shared(int $from, int $to): bool {
    $details = cdcf_event_details($from);
    $copied  = true;
    foreach (CDCF_EVENT_SHARED as $name => $field) {
        $copied = cdcf_write_event_detail($name, $field, $details[$name], $to) && $copied;
    }
    return $copied;
}

/**
 * Bring a translation in line with the event as it is now, before it goes
 * public: a save may have been made while it was translated, or it lay in the
 * trash. Under the lock of the website's editor.
 *
 * @return bool Whether it now holds the event's details, and no removed text.
 */
function cdcf_finish_event_translation(int $original_id, int $translation_id): bool {
    return cdcf_with_article_lock($original_id, 30, static function () use ($original_id, $translation_id): bool {
        // The lock did so for the original alone.
        array_map('clean_post_cache', [$translation_id, ...array_values(cdcf_event_versions($original_id))]);
        $copied = cdcf_copy_event_shared($original_id, $translation_id);
        return cdcf_remove_emptied_event_texts($original_id, $translation_id) && $copied;
    }) ?? false;
}

function cdcf_event_copies_error(): WP_Error {
    return new WP_Error('event_copies_failed', 'The details of the event could not be copied.', ['status' => 500]);
}

/**
 * Link new versions of a post to its original: `$link` saves the group, then
 * each new version is marked with the language it is translated from.
 *
 * New versions of an event also take its details. All of it under the lock of
 * the website's editor, so that a save made meanwhile either finds the new
 * versions, or is what they copy. The request may hold that lock already.
 *
 * @param WP_Post   $source
 * @param list<int> $new_ids
 * @return WP_Error|null Why it failed; the caller deletes the new versions.
 */
function cdcf_link_new_versions($source, array $new_ids, string $source_lang, callable $link): ?WP_Error {
    $work = static function () use ($source, $new_ids, $source_lang, $link): ?WP_Error {
        if (!$link()) {
            return new WP_Error('link_failed', 'Failed to save translation group.', ['status' => 500]);
        }
        foreach ($new_ids as $id) {
            // An empty draft must not pass for the original while its job
            // waits, or if it fails.
            if (cdcf_records_translation_origin($source->post_type)) {
                cdcf_record_translation_origin($id, $source_lang);
            }
            if ($source->post_type === 'event' && !cdcf_copy_event_shared((int) $source->ID, $id)) {
                return cdcf_event_copies_error();
            }
        }
        return null;
    };
    if ($source->post_type !== 'event') {
        return $work();
    }
    // `false` stands for success: null is a lock that was not free.
    $failed = cdcf_with_article_lock((int) $source->ID, 10, static fn (): WP_Error|false => $work() ?? false);
    return $failed === null
        ? new WP_Error('article_busy', 'The event is being saved by another request.', ['status' => 409])
        : ($failed ?: null);
}

/**
 * Filter for `graphql_pre_resolve_field`: a version that is not public is no
 * version to those who may not read it. GraphQL would answer an error for each
 * of its details, and the website then shows neither the event nor its list.
 */
function cdcf_hide_unpublished_event_version(mixed $nil, mixed $source, mixed $args, mixed $context, mixed $info, string $type, string $field): mixed {
    if ($field !== 'translation' || !in_array($type, ['Event', 'EventSeries'], true)) {
        return $nil;
    }
    $id = (int) (pll_get_post_translations((int) $source->ID)[$args['language'] ?? ''] ?? 0);
    return $id > 0 && get_post_status($id) !== 'publish' && !current_user_can('read_post', $id) ? null : $nil;
}
