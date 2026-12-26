<?php
/**
 * Events written on the website (/my-events). They are saved, scheduled and
 * deleted by the same code as articles (my-articles.php), with their details
 * (includes/event-details.php) added. An author sees their own events, and an
 * editor everyone's.
 *
 *   GET    /cdcf/v1/my-events               originals, newest change first { scope }
 *   POST   /cdcf/v1/my-events               a new draft { lang }
 *   GET    /cdcf/v1/my-events/options       what can be chosen in the form { lang }
 *   GET    /cdcf/v1/my-events/{id}          one event, to edit
 *   PATCH  /cdcf/v1/my-events/{id}          as for articles, with `details`
 *   DELETE /cdcf/v1/my-events/{id}          move a draft that was never public to the trash
 *   POST   /cdcf/v1/my-events/{id}/images   multipart `file`, `alt`
 */

defined('ABSPATH') || exit;

/** What the caller may do with events. */
function cdcf_my_events_can(): array {
    return cdcf_my_articles_can() + ['all' => current_user_can('edit_others_posts')];
}

/**
 * Whether the caller may not change every version. A save writes to all of
 * them, so one that belongs to somebody else leaves the event read-only.
 */
function cdcf_event_is_locked(int $original_id): bool {
    foreach (cdcf_event_versions($original_id, true) as $id) {
        if (!current_user_can('edit_post', $id)) {
            return true;
        }
    }
    return false;
}

/** Hash of the write-up as the website's editor last saved it. */
const CDCF_WEB_WRITEUP_META = '_cdcf_web_writeup';

/** Whether the write-up is empty, or as the website's editor saved it. */
function cdcf_event_writeup_is_web_edited(int $id): bool {
    $writeup = (string) cdcf_read_event_detail('writeup', 'event_writeup', $id);
    return $writeup === ''
        || hash_equals(cdcf_article_hash($writeup), (string) get_post_meta($id, CDCF_WEB_WRITEUP_META, true));
}

/**
 * Whether visitors see it in any language: the other versions stay public when
 * the original is a draft again.
 */
function cdcf_event_is_public(int $original_id): bool {
    return in_array('publish', array_map('get_post_status', cdcf_event_versions($original_id)), true);
}

function cdcf_present_my_event(WP_Post $post): array {
    $source = cdcf_event_details_source($post->ID);
    return cdcf_present_my_article($post) + [
        'author_name' => (string) get_the_author_meta('display_name', (int) $post->post_author),
        'start'       => cdcf_read_event_detail('start', 'event_start', $source),
        'timezone'    => cdcf_read_event_detail('timezone', 'event_timezone', $source),
    ];
}

/** @return list<array{id: int, title: string}> */
function cdcf_event_links(array $ids): array {
    return array_values(array_map(
        static fn (int $id): array => ['id' => $id, 'title' => cdcf_article_plain((string) get_the_title($id))],
        $ids
    ));
}

function cdcf_present_my_event_full(WP_Post $post): array {
    $details     = cdcf_event_details($post->ID);
    $ours        = cdcf_event_writeup_is_web_edited($post->ID);
    // wp-admin stores it without its paragraphs, which the page adds.
    $details['writeup'] = $ours ? $details['writeup'] : wpautop($details['writeup']);
    return [
        // Whoever is writing: the browser keeps unsaved changes under this.
        'author'             => get_current_user_id(),
        'details'            => $details,
        // The form's choices leave out what is no longer published.
        'linked'             => cdcf_event_links(array_filter([$details['series'], ...$details['organizers'], ...$details['press']])),
        'writeup_web_edited' => $ours,
        'locked'             => cdcf_event_is_locked($post->ID),
        'public'             => cdcf_event_is_public($post->ID),
        // Whether it was ever saved: a save writes every detail.
        'begun'              => metadata_exists('post', $post->ID, 'event_start') || metadata_exists('post', $post->ID, 'event_timezone'),
        'can'                => cdcf_my_events_can(),
    ] + cdcf_present_my_event($post) + cdcf_present_my_article_full($post);
}

/**
 * What a save changes: the details as they are, and as they will be. Those the
 * request leaves out stay.
 *
 * A public event whose start changes was either corrected or moved, which only
 * its author knows (`$change`). One that was moved shows the start it had until
 * now, unless it is cancelled or postponed at the same time.
 *
 * @param string $change '', 'correction' or 'rescheduled'.
 * @return array{old: array<string, mixed>, new: array<string, mixed>, unexplained: bool}
 */
function cdcf_event_changes(WP_Post $post, array $sent, string $change): array {
    $old   = cdcf_event_details($post->ID);
    $new   = array_replace($old, $sent);
    $moved = cdcf_event_is_public($post->ID) && $old['start'] !== '' && $new['start'] !== $old['start'];
    if ($moved && $change === 'rescheduled') {
        $new['previous_start'] = $old['start'];
        $called_off = $new['status'] !== $old['status'] && in_array($new['status'], ['cancelled', 'postponed'], true);
        $new['status'] = $called_off ? $new['status'] : 'rescheduled';
    } elseif ($new['status'] === 'scheduled') {
        $new['previous_start'] = '';
    }
    return ['old' => $old, 'new' => $new, 'unexplained' => $moved && $change === ''];
}

/** Why these details cannot be saved with this status, or null. */
function cdcf_event_refusal(int $original_id, array $changes, string $status): ?WP_Error {
    if (cdcf_event_is_locked($original_id)) {
        return new WP_Error('event_locked', 'A language version of this event belongs to someone else.', ['status' => 403]);
    }
    $error = cdcf_event_details_error($changes['new'], $changes['old'], $status !== 'draft');
    if ($error === null && $changes['unexplained']) {
        return cdcf_event_field_error('event_change_needed', 'start', 'Say whether the date was corrected or the event was moved.');
    }
    return $error;
}

/**
 * After the original is saved: a write-up that was sent is one of this editor,
 * and what the other versions share with it reaches them: a new cover, by its
 * version for their language, and a summary that was removed, which the
 * translation job would leave as it was.
 */
function cdcf_event_follow_save(WP_Post $saved, bool $new_cover, bool $sent_writeup): void {
    if ($sent_writeup) {
        $writeup = (string) cdcf_read_event_detail('writeup', 'event_writeup', $saved->ID);
        update_post_meta($saved->ID, CDCF_WEB_WRITEUP_META, cdcf_article_hash($writeup));
    }
    $cover = (int) get_post_thumbnail_id($saved->ID);
    foreach (cdcf_event_versions($saved->ID) as $lang => $id) {
        if ($id === $saved->ID) {
            continue;
        }
        if ($new_cover && $cover > 0) {
            set_post_thumbnail($id, (int) pll_get_post($cover, (string) $lang) ?: $cover);
        } elseif ($new_cover) {
            delete_post_thumbnail($id);
        }
        if ($saved->post_excerpt === '' && (string) get_post($id)?->post_excerpt !== '') {
            wp_update_post(['ID' => $id, 'post_excerpt' => '']);
        }
    }
}

/** What the translation job reads of an event. */
function cdcf_event_texts(int $id): array {
    $post = get_post($id);
    return [
        (string) $post?->post_title,
        (string) $post?->post_content,
        (string) $post?->post_excerpt,
        array_intersect_key(cdcf_event_details($id), CDCF_EVENT_TEXTS + CDCF_EVENT_FOLLOW_UP),
    ];
}

/** Whether a version is being translated, or waits for it. */
function cdcf_event_is_being_translated(int $original_id): bool {
    foreach (cdcf_event_versions($original_id) as $id) {
        if ($id !== $original_id && cdcf_translation_in_progress($id)) {
            return true;
        }
    }
    return false;
}

/** The caller's own events, or everyone's. */
function cdcf_rest_my_events_list(WP_REST_Request $request) {
    $can = cdcf_my_events_can();
    $all = $request['scope'] === 'all';
    if ($all && !$can['all']) {
        return new WP_Error('event_forbidden', "You may not see everyone's events.", ['status' => 403]);
    }
    $page  = max(1, (int) $request['page']);
    $query = new WP_Query(cdcf_my_articles_query('event', $page) + ($all ? [] : ['author' => get_current_user_id()]));
    // Versions made before translations were marked.
    $originals = array_filter($query->posts, static fn (WP_Post $post): bool => cdcf_refuse_unless_original($post->ID) === null);
    return rest_ensure_response([
        'events'   => array_map('cdcf_present_my_event', array_values($originals)),
        'has_more' => $page < (int) $query->max_num_pages,
        'can'      => $can,
    ]);
}

function cdcf_rest_my_events_create(WP_REST_Request $request) {
    return cdcf_new_my_article((string) $request['lang'], 'event');
}

function cdcf_rest_my_events_get(WP_REST_Request $request) {
    $post = cdcf_get_my_article((int) $request['id'], 'event');
    return is_wp_error($post) ? $post : rest_ensure_response(cdcf_present_my_event_full($post));
}

/**
 * Save, under the lock articles are saved with. Text changed while an older
 * one is being translated is always translated again, or the old text would
 * come back.
 */
function cdcf_rest_my_events_update(WP_REST_Request $request) {
    $id = (int) $request['id'];
    return cdcf_with_article_lock($id, 2, static function () use ($request, $id) {
        $before      = cdcf_event_texts($id);
        $translating = cdcf_event_is_being_translated($id);
        $saved       = cdcf_save_my_article($request, 'event');
        if (is_wp_error($saved)) {
            return $saved;
        }
        // A draft is translated when it is published.
        $again = $translating && $saved->post_status === 'publish' && cdcf_event_texts($id) !== $before;
        return rest_ensure_response(
            cdcf_present_my_event_full($saved)
            + cdcf_translate_saved_article($saved, $again || (bool) $request['translate'])
            + ['requeued' => $again]
        );
    }) ?? new WP_Error('article_busy', 'The event is being saved by another request.', ['status' => 409]);
}

function cdcf_rest_my_events_delete(WP_REST_Request $request) {
    return cdcf_delete_my_draft($request, 'event');
}

function cdcf_rest_my_events_image(WP_REST_Request $request) {
    return cdcf_store_my_article_image($request, 'event');
}

/**
 * The published posts of these types, each once, by its English version when
 * it has one, and named in this language when it can be.
 *
 * @return list<array{id: int, title: string}>
 */
function cdcf_event_choices(array $types, string $lang): array {
    $ids = get_posts([
        'post_type'   => $types,
        'post_status' => 'publish',
        'numberposts' => -1,
        'orderby'     => 'title',
        'order'       => 'ASC',
        'fields'      => 'ids',
        'lang'        => '',
    ]);
    $choices = [];
    foreach ($ids as $id) {
        // Published versions only: they are what the query found.
        $group = array_intersect(array_map('intval', (array) pll_get_post_translations($id)), $ids);
        $named = cdcf_event_link_id($id);
        $choices[$named] = cdcf_event_links([$group[$lang] ?? $named])[0]['title'];
    }
    return array_map(
        static fn (int $id, string $title): array => ['id' => $id, 'title' => $title],
        array_keys($choices),
        array_values($choices)
    );
}

/** What can be chosen in the form. Countries are named by the browser. */
function cdcf_rest_my_events_options(WP_REST_Request $request) {
    $lang  = (string) $request['lang'];
    $zones = cdcf_event_timezone_choices();
    return rest_ensure_response([
        'series'     => cdcf_event_choices(['event_series'], $lang),
        'organizers' => cdcf_event_choices(CDCF_EVENT_ORGANIZER_TYPES, $lang),
        'press'      => cdcf_event_choices(['press_article'], $lang),
        'timezones'  => array_map(
            static fn (string $id, string $title): array => ['id' => $id, 'title' => $title],
            array_keys($zones),
            array_values($zones)
        ),
        'countries'  => array_keys(cdcf_event_country_choices()),
        'currencies' => array_keys(cdcf_event_currency_choices()),
    ]);
}

/**
 * Filter for `wp_unique_post_slug`: /events/series is the address of the
 * series pages, so no event takes it, a translated one included.
 */
function cdcf_event_slug(string $slug, int $post_id, string $status, string $type, int $parent): string {
    return $type === 'event' && $slug === 'series'
        ? wp_unique_post_slug('series-event', $post_id, $status, $type, $parent)
        : $slug;
}
