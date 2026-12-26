<?php
/**
 * Which language an article or page was written in, and what that permits.
 *
 * An AI translation keeps its original's language in `translated_from`
 * ("Automatically translated from"). Readers see a note linking to
 * the original until an editor ticks `translation_reviewed`.
 *
 * Only the original may be translated: never a translation, not even a
 * reviewed one, and so never back over the author's own text. This holds for
 * articles and events. Pages keep the mark for the note alone, which the website shows
 * on text pages. Other content, such as bios, has no recorded original.
 */

defined('ABSPATH') || exit;

/**
 * The fields' keys. Writes use them rather than the names, so that ACF also
 * links a post that has never had a value to the field.
 */
const CDCF_TRANSLATED_FROM_FIELD_KEY      = 'field_translated_from';
const CDCF_TRANSLATION_REVIEWED_FIELD_KEY = 'field_translation_reviewed';
/** The same fields on pages: ACF keys belong to one group each. */
const CDCF_PAGE_TRANSLATED_FROM_FIELD_KEY      = 'field_page_translated_from';
const CDCF_PAGE_TRANSLATION_REVIEWED_FIELD_KEY = 'field_page_translation_reviewed';
/** And on events. */
const CDCF_EVENT_TRANSLATED_FROM_FIELD_KEY      = 'field_event_translated_from';
const CDCF_EVENT_TRANSLATION_REVIEWED_FIELD_KEY = 'field_event_translation_reviewed';

/** Both fields by name: they belong to one translation, never copied to another. */
const CDCF_TRANSLATION_ORIGIN_FIELDS = ['translated_from', 'translation_reviewed'];

/** Whether translations of this type of post keep their original's language. */
function cdcf_records_translation_origin(string $post_type): bool {
    return in_array($post_type, ['post', 'page', 'event'], true) && function_exists('update_field');
}

/** What users write in any language, and translate only from the original. */
const CDCF_AUTHORED_TYPES = ['post', 'event'];

/** The ACF key of `translated_from` or `translation_reviewed` on this type of post. */
function cdcf_origin_field_key(string $post_type, string $field): string {
    $prefix = in_array($post_type, ['page', 'event'], true) ? "field_{$post_type}_" : 'field_';
    return $prefix . $field;
}

/**
 * Record on a post just translated the language of its original. Any
 * earlier review was of the text now replaced.
 */
function cdcf_record_translation_origin(int $post_id, string $source_lang): void {
    $type = (string) get_post_type($post_id);
    update_field(cdcf_origin_field_key($type, 'translated_from'), $source_lang, $post_id);
    update_field(cdcf_origin_field_key($type, 'translation_reviewed'), 0, $post_id);
}

/**
 * What a translation's two fields hold, to put back when its text could not
 * be replaced after all.
 *
 * @return array{from: string, reviewed: bool}
 */
function cdcf_translation_origin_state(int $post_id): array {
    return [
        'from'     => (string) get_field('translated_from', $post_id),
        'reviewed' => (bool) get_field('translation_reviewed', $post_id),
    ];
}

/** Put back what cdcf_translation_origin_state() read, writing only changes. */
function cdcf_restore_translation_origin(int $post_id, array $state): void {
    if ((string) get_field('translated_from', $post_id) !== $state['from']) {
        cdcf_record_translation_origin($post_id, $state['from']);
    }
    cdcf_set_translation_review($post_id, $state['reviewed']);
}

/**
 * Mark a translation, before its text is replaced, as an automatic one that
 * nobody has reviewed. Done first so that new text is never public under an
 * old review or without its mark.
 *
 * @return bool Whether both fields are stored as they should be.
 */
function cdcf_prepare_translation_origin(int $post_id, string $source_lang): bool {
    return cdcf_ensure_translation_origin($post_id, $source_lang)
        && cdcf_set_translation_review($post_id, false);
}

/**
 * Tick or untick a translation's "reviewed" box, writing only on a change.
 *
 * @return bool Whether the stored box is now as asked.
 */
function cdcf_set_translation_review(int $post_id, bool $reviewed): bool {
    if ((bool) get_field('translation_reviewed', $post_id) !== $reviewed) {
        update_field(cdcf_origin_field_key((string) get_post_type($post_id), 'translation_reviewed'), $reviewed ? 1 : 0, $post_id);
    }
    return (bool) get_field('translation_reviewed', $post_id) === $reviewed;
}

/**
 * Make sure a translation carries its original's language, writing it (and so
 * clearing any review) only when the stored mark is missing or different.
 * Reads the mark back, since ACF's update_field() returns false both on a
 * failed write and on an unchanged value.
 *
 * @return bool Whether the stored mark is now $source_lang.
 */
function cdcf_ensure_translation_origin(int $post_id, string $source_lang): bool {
    if ((string) get_field('translated_from', $post_id) === $source_lang) {
        return true;
    }
    cdcf_record_translation_origin($post_id, $source_lang);
    return (string) get_field('translated_from', $post_id) === $source_lang;
}

/**
 * The language an article or event was written in, or '' when that is not
 * recorded. Events had no marks at first and were written in English: without
 * any, the English version is the original.
 *
 * The original carries no mark, so it is known by the marks on the others.
 * Those count only while the original exists.
 */
function cdcf_original_language(int $post_id): string {
    if (!function_exists('get_field')) {
        return '';
    }
    $own = (string) get_field('translated_from', $post_id);
    if ($own !== '') {
        return $own;
    }
    $group = function_exists('pll_get_post_translations') ? pll_get_post_translations($post_id) : [];
    foreach ($group as $sibling_id) {
        $mark = (string) get_field('translated_from', (int) $sibling_id);
        if ($mark !== '' && isset($group[$mark])) {
            return $mark;
        }
    }
    return get_post_type($post_id) === 'event' && isset($group['en']) ? 'en' : '';
}

/** The refusal to translate from this post, or null when it may be a source. */
function cdcf_refuse_unless_original(int $source_id): ?WP_Error {
    if (!in_array(get_post_type($source_id), CDCF_AUTHORED_TYPES, true)) {
        return null;
    }
    $original = cdcf_original_language($source_id);
    if ($original === '' || $original === pll_get_post_language($source_id)) {
        return null;
    }
    return new WP_Error(
        'not_the_original',
        sprintf(
            'Only the original can be translated, and this one was written in %s.',
            CDCF_LOCALE_NAMES[$original] ?? $original
        ),
        ['status' => 409]
    );
}

/**
 * The post that the editor's translation box translates from: the post itself
 * when it is the original, 0 when there is none to translate from.
 *
 * An article or event whose original is not recorded is taken as a translation of its
 * English version, or as the original when it has none. Other content is
 * always translated from the default language.
 *
 * @param int    $from_post On a new translation, the post it was started from.
 */
function cdcf_translation_source_id(int $post_id, string $lang, int $from_post = 0): int {
    $default  = (string) pll_default_language('slug');
    $original = $default;

    if (in_array(get_post_type($post_id), CDCF_AUTHORED_TYPES, true)) {
        $original = cdcf_original_language($post_id);
        if ($original === '' && $from_post) {
            $original = cdcf_original_language($from_post) ?: (string) pll_get_post_language($from_post);
        }
        if ($original === '') {
            $original = pll_get_post($post_id, $default) ? $default : $lang;
        }
    }

    if ($original === $lang) {
        return $post_id;
    }
    $source_id = (int) pll_get_post($post_id, $original);
    if (!$source_id && $from_post) {
        $source_id = (int) pll_get_post($from_post, $original);
    }
    return $source_id;
}

/**
 * Whether a translation of this article is queued or under way. One that no
 * worker finished in time was lost, and is not.
 */
function cdcf_translation_in_progress(int $post_id): bool {
    $status = (string) get_post_meta($post_id, CDCF_TRANSLATION_STATUS_META_KEY, true);
    return in_array($status, ['enqueued', 'processing'], true) && !cdcf_translation_is_lost($post_id);
}

/** The article whose fields are being shown or saved; 0 when none. */
function cdcf_review_field_post_id(): int {
    $id = $_POST['_acf_post_id'] ?? ($GLOBALS['post']->ID ?? 0); // phpcs:ignore WordPress.Security.NonceVerification
    return is_numeric($id) ? (int) $id : 0;
}

/** Whether ticking "reviewed" now would be ticking a text about to be replaced. */
function cdcf_review_would_be_overwritten(int $post_id, mixed $value): bool {
    return $post_id > 0
        && (bool) $value
        && !(bool) get_post_meta($post_id, 'translation_reviewed', true)
        && cdcf_translation_in_progress($post_id);
}

/**
 * Filter for `acf/prepare_field` on both "reviewed" fields: the box
 * cannot be ticked while a translation is in progress, which would replace
 * the text reviewed. ACF ignores `disabled` on a true/false field, so the box
 * is shown as a message instead, which submits nothing. A box already ticked
 * stays as it is, so that saving the page does not untick it.
 *
 * @param array<string,mixed> $field
 * @return array<string,mixed>
 */
function cdcf_lock_review_while_translating(array $field): array {
    if (cdcf_review_would_be_overwritten(cdcf_review_field_post_id(), true)) {
        $field['type']    = 'message';
        $field['message'] = 'Translation in progress.';
    }
    return $field;
}

/**
 * Filter for `acf/validate_value` on both "reviewed" fields: says why a
 * tick is refused, to an editor whose page was opened before the job.
 *
 * @return bool|string
 */
function cdcf_validate_review_while_translating(bool|string $valid, mixed $value): bool|string {
    if ($valid === true && cdcf_review_would_be_overwritten(cdcf_review_field_post_id(), $value)) {
        return 'Translation in progress';
    }
    return $valid;
}

/**
 * Filter for `update_post_metadata`: a tick that arrives anyway, through ACF,
 * the REST API's meta or code, is not saved. Unticking always is. Null lets
 * the write go ahead; false refuses it.
 */
function cdcf_refuse_review_while_translating(mixed $check, mixed $post_id, mixed $meta_key, mixed $meta_value): mixed {
    if ($meta_key === 'translation_reviewed' && is_numeric($post_id) && cdcf_review_would_be_overwritten((int) $post_id, $meta_value)) {
        return false;
    }
    return $check;
}

/**
 * Filter for `rest_pre_insert_post` and `rest_pre_insert_page`: a REST write that ticks
 * `translation_reviewed` (in `meta` or `acf`) while a translation of the
 * post is in progress is refused with the reason, before anything is saved.
 * cdcf_refuse_review_while_translating() stays as the guard on storage.
 *
 * @param stdClass|WP_Error $prepared_post
 * @return stdClass|WP_Error
 */
function cdcf_rest_refuse_review_while_translating($prepared_post, WP_REST_Request $request) {
    if (is_wp_error($prepared_post)) {
        return $prepared_post;
    }
    $post_id = (int) ($request->get_param('id') ?? 0);
    foreach (['meta', 'acf'] as $param) {
        $values = $request->get_param($param);
        if (is_array($values) && array_key_exists('translation_reviewed', $values)
            && $post_id > 0 && cdcf_review_would_be_overwritten($post_id, $values['translation_reviewed'])) {
            return new WP_Error('translation_in_progress', 'Translation in progress.', ['status' => 409]);
        }
    }
    return $prepared_post;
}
