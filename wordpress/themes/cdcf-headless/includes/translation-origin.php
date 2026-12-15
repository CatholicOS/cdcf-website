<?php
/**
 * Which language an AI-translated article was translated from.
 *
 * Stored in the `translated_from` field of the translated post (Post
 * Settings, "Automatically translated from"). While it is set, readers see a
 * note on the article with a link to the original. An editor clears it once a
 * person has reviewed or rewritten the translation.
 */

defined('ABSPATH') || exit;

/**
 * The field's key. Writes use it rather than the name, so that ACF also
 * links a post that has never had a value to the field.
 */
const CDCF_TRANSLATED_FROM_FIELD_KEY = 'field_translated_from';

/**
 * Record on $post_id the language of the original it was translated from.
 *
 * A source that is itself a translation passes on its own original. Unless
 * that original is the very post just overwritten: the source is then the
 * only original left, so it loses its mark.
 */
function cdcf_record_translation_origin(int $post_id, int $source_id, string $source_lang, string $target_lang): void {
    $origin = (string) get_field('translated_from', $source_id);

    if ($origin === $target_lang) {
        update_field(CDCF_TRANSLATED_FROM_FIELD_KEY, $source_lang, $post_id);
        update_field(CDCF_TRANSLATED_FROM_FIELD_KEY, '', $source_id);
        return;
    }

    update_field(CDCF_TRANSLATED_FROM_FIELD_KEY, $origin !== '' ? $origin : $source_lang, $post_id);
}
