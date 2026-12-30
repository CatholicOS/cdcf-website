<?php

/**
 * Translation pipeline (background WP-Cron processor + OpenAI client).
 *
 * Three layers:
 *   - cdcf_chunk_html_content() — splits oversized HTML at block-element
 *     boundaries so each chunk fits under CDCF_TRANSLATION_CHUNK_CHARS.
 *   - cdcf_openai_translate() — bounded-retry wrapper around the actual
 *     HTTP call (_cdcf_openai_translate_attempt).
 *   - cdcf_process_translation() — orchestrator: pulls translatable
 *     strings from a source post, chunks oversized fields, calls the
 *     OpenAI client, writes back translated title/content/excerpt/ACF
 *     fields, copies non-translatable ACF fields + featured image, and
 *     auto-publishes if the source is published. Registered against the
 *     cdcf_async_translate WP-Cron action below.
 *
 * Depends on two constants defined in functions.php and required to be
 * loaded before this file:
 *   - CDCF_TRANSLATABLE_ACF_TYPES — ACF field types eligible for AI translation
 *   - CDCF_NON_TRANSLATABLE_ACF_FIELDS — field names of those types that are
 *     shared across languages, so copied rather than translated
 *   - CDCF_LOCALE_NAMES — locale slug → human-readable language name
 */

defined('ABSPATH') || exit;

/**
 * Whether an ACF field is sent to the AI: a text type, unless its name marks
 * it as shared across languages (copied from the source instead).
 */
function cdcf_is_translatable_acf_field(array $field): bool
{
    return in_array($field['type'] ?? '', CDCF_TRANSLATABLE_ACF_TYPES, true)
        && !in_array($field['name'] ?? '', CDCF_NON_TRANSLATABLE_ACF_FIELDS, true);
}

/**
 * Soft cap on characters per OpenAI request. A single ~30K-char post_content
 * routinely takes >120s on gpt-4o-mini, hitting the nginx/PHP-FPM upstream
 * timeout. Chunking at ~5K chars per request keeps each call well under that
 * window.
 */
const CDCF_TRANSLATION_CHUNK_CHARS = 5000;

/**
 * Split a chunk of HTML at top-level block-element boundaries so each piece
 * fits under $max_chars. Boundaries are placed AFTER closing tags of common
 * block elements (p, h1–h6, ul, ol, table, blockquote, pre, div, section,
 * article, figure, details, dl) — never mid-element. Returns [$html] when no
 * boundary is found or content is already under the cap.
 */
function cdcf_chunk_html_content(string $html, int $max_chars = CDCF_TRANSLATION_CHUNK_CHARS): array {
    $html = trim($html);
    if ($html === '' || mb_strlen($html) <= $max_chars) {
        return [$html];
    }

    $delimiter = "\x00CDCF_CHUNK_BOUNDARY\x00";
    $boundary  = '#(</(?:p|h[1-6]|ul|ol|table|blockquote|pre|div|section|article|figure|details|dl)>\s*)#i';
    $marked    = preg_replace($boundary, '$1' . $delimiter, $html);
    $parts     = array_values(array_filter(
        explode($delimiter, (string) $marked),
        static fn($p) => trim($p) !== ''
    ));

    if (count($parts) <= 1) {
        // No splittable boundaries (e.g. one huge <table> or plain text).
        return [$html];
    }

    $chunks  = [];
    $current = '';
    foreach ($parts as $part) {
        if ($current !== '' && mb_strlen($current) + mb_strlen($part) > $max_chars) {
            $chunks[] = $current;
            $current  = $part;
        } else {
            $current .= $part;
        }
    }
    if ($current !== '') {
        $chunks[] = $current;
    }
    return $chunks;
}

/**
 * Set the code blocks of an article aside, so that the AI can neither change
 * nor shorten them. Each `<pre>` with a `<code>` is replaced by one that holds
 * its number. One without is text that keeps its line breaks, such as a poem,
 * and is translated.
 *
 * The blocks are found by searching for their tags rather than with a regular
 * expression, which gives up on a long block and would let the code through.
 *
 * @return array{0: string, 1: list<string>}|null The remaining HTML and the
 *         blocks, or null when a `<pre>` holding code is never closed.
 */
function cdcf_hold_code_blocks(string $html): ?array {
    $blocks = [];
    $held   = '';
    $from   = 0;
    while (($open = cdcf_find_pre_tag($html, $from)) !== null) {
        $close = stripos($html, '</pre>', $open);
        if ($close === false) {
            // Never closed: the rest is text, unless it holds code.
            return stripos($html, '<code', $open) === false
                ? [$held . substr($html, $from), $blocks]
                : null;
        }
        $end   = $close + strlen('</pre>');
        $block = substr($html, $open, $end - $open);
        $held .= substr($html, $from, $open - $from);
        if (stripos($block, '<code') === false) {
            $held .= $block;
        } else {
            $held    .= '<pre>CDCF_CODE_' . count($blocks) . '</pre>';
            $blocks[] = $block;
        }
        $from = $end;
    }
    return [$held . substr($html, $from), $blocks];
}

/** Where the next `<pre>` tag starts (not `<preface>`), or null. */
function cdcf_find_pre_tag(string $html, int $from): ?int {
    while (($at = stripos($html, '<pre', $from)) !== false) {
        $next = $html[$at + 4] ?? '';
        if ($next === '>' || $next === '/' || ctype_space($next)) {
            return $at;
        }
        $from = $at + 4;
    }
    return null;
}

/**
 * Put the code blocks back. Null when one has lost its place, or has more
 * than one.
 *
 * @param list<string> $blocks
 */
function cdcf_restore_code_blocks(string $html, array $blocks): ?string {
    foreach ($blocks as $i => $block) {
        $place = "<pre>CDCF_CODE_{$i}</pre>";
        if (substr_count($html, $place) !== 1) {
            return null;
        }
        $html = str_replace($place, $block, $html);
    }
    return $html;
}

/**
 * The first text that the AI was given and did not return, or null. Saving
 * the rest would publish an article with a part missing.
 *
 * @param array<string,mixed> $asked
 * @param array<string,mixed> $answer
 */
function cdcf_untranslated_key(array $asked, array $answer): ?string {
    foreach ($asked as $key => $text) {
        $given = $answer[$key] ?? '';
        if (trim((string) $text) !== '' && (!is_string($given) || trim($given) === '')) {
            return (string) $key;
        }
    }
    return null;
}

/** Note that a translation came back incomplete; nothing of it is saved. */
function cdcf_incomplete_translation(int $post_id, string $target_lang, string $key): WP_Error {
    $message = "The translation came back without {$key}.";
    error_log("cdcf_process_translation: {$message} Post {$post_id} ({$target_lang}).");
    if (function_exists('cdcf_translation_status_set_failed')) {
        cdcf_translation_status_set_failed($post_id, $message);
    }
    return new WP_Error('incomplete_translation', $message);
}

/** Note that WordPress could not save or publish a translation. */
function cdcf_unsaved_translation(int $post_id, string $target_lang, WP_Error $error): WP_Error {
    error_log("cdcf_process_translation: Post {$post_id} ({$target_lang}) not saved: {$error->get_error_message()}");
    if (function_exists('cdcf_translation_status_set_failed')) {
        cdcf_translation_status_set_failed($post_id, $error->get_error_message());
    }
    return $error;
}

/**
 * The dates for a new translation of a published article: its original's, so
 * that it takes the same place in the blog. A draft has no date to pass on.
 *
 * @param WP_Post $source
 * @return array<string,string>
 */
function cdcf_translation_dates($source): array {
    if ($source->post_type !== 'post' || $source->post_status !== 'publish' || empty($source->post_date_gmt)) {
        return [];
    }
    return ['post_date' => $source->post_date, 'post_date_gmt' => $source->post_date_gmt];
}

/**
 * @return true|WP_Error  true on success (or no-op), WP_Error on failure so
 *                        callers (Redis Queue job, REST handler) can retry.
 */
function cdcf_process_translation($post_id, $source_id, $target_lang) {
    // Flip the UI badge from "Queued" to "Processing" so polling reflects
    // that the worker has actually picked up the job. Guarded so the unit
    // tests that don't load the status helper don't blow up.
    if (function_exists('cdcf_translation_status_set_processing')) {
        cdcf_translation_status_set_processing((int) $post_id);
    }

    $source = get_post($source_id);
    if (!$source) {
        error_log("cdcf_process_translation: Source post {$source_id} not found.");
        if (function_exists('cdcf_translation_status_set_failed')) {
            cdcf_translation_status_set_failed((int) $post_id, "Source post {$source_id} not found.");
        }
        return new WP_Error('source_missing', "Source post {$source_id} not found.");
    }

    // Checked here as well as when queuing: the original may have become known
    // while the job waited.
    $refusal = cdcf_refuse_unless_original((int) $source_id);
    if ($refusal) {
        error_log("cdcf_process_translation: Refused post {$source_id} as a source: " . $refusal->get_error_message());
        if (function_exists('cdcf_translation_status_set_failed')) {
            cdcf_translation_status_set_failed((int) $post_id, $refusal->get_error_message());
        }
        return $refusal;
    }

    // Collect translatable strings.
    $strings = [];
    if ($source->post_title)   $strings['post_title']   = $source->post_title;
    $code_blocks = [];
    if ($source->post_content) {
        $held = cdcf_hold_code_blocks((string) $source->post_content);
        if ($held === null) {
            $message = 'A code block could not be set aside.';
            error_log("cdcf_process_translation: {$message} Post {$post_id} ({$target_lang}).");
            if (function_exists('cdcf_translation_status_set_failed')) {
                cdcf_translation_status_set_failed((int) $post_id, $message);
            }
            return new WP_Error('code_not_held', $message);
        }
        [$strings['post_content'], $code_blocks] = $held;
    }
    if ($source->post_excerpt) $strings['post_excerpt'] = $source->post_excerpt;

    if ($source->post_type === 'attachment') {
        $alt = get_post_meta($source_id, '_wp_attachment_image_alt', true);
        if ($alt) $strings['alt_text'] = $alt;
    }

    if (function_exists('get_field_objects')) {
        $field_objects = get_field_objects($source_id);
        if ($field_objects) {
            foreach ($field_objects as $field) {
                if (
                    cdcf_is_translatable_acf_field($field)
                    && !empty($field['value'])
                    && is_string($field['value'])
                ) {
                    $strings['acf_' . $field['name']] = $field['value'];
                }
            }
        }
    }

    if (empty($strings)) {
        error_log("cdcf_process_translation: No translatable content for post {$source_id}.");
        if (function_exists('cdcf_translation_status_set_completed')) {
            cdcf_translation_status_set_completed((int) $post_id);
        }
        return true; // No-op success: nothing to translate, not a failure to retry.
    }

    // Call OpenAI.
    $api_key = get_option('cdcf_openai_api_key');
    if (!$api_key) {
        error_log('cdcf_process_translation: OpenAI API key not configured.');
        if (function_exists('cdcf_translation_status_set_failed')) {
            cdcf_translation_status_set_failed((int) $post_id, 'OpenAI API key not configured.');
        }
        return new WP_Error('no_api_key', 'OpenAI API key not configured.');
    }

    $target_name = CDCF_LOCALE_NAMES[$target_lang] ?? $target_lang;
    // Read the source language from the post itself so authors can draft in
    // any locale (e.g. de → en/it/es/fr/pt). Falls back to the site default
    // for posts not yet linked into a Polylang group.
    $source_lang = pll_get_post_language($source_id) ?: pll_default_language('slug');
    $source_name = CDCF_LOCALE_NAMES[$source_lang] ?? $source_lang;

    // Pull oversized fields out of the batch and chunk them. A single ~30K
    // post_content takes >120s on gpt-4o-mini and trips the nginx/PHP-FPM
    // upstream timeout. Each chunk gets its own (short) OpenAI call;
    // translated chunks are reassembled below.
    $chunked_fields = [];
    foreach ($strings as $key => $value) {
        if (mb_strlen((string) $value) <= CDCF_TRANSLATION_CHUNK_CHARS) {
            continue;
        }
        $chunks = cdcf_chunk_html_content((string) $value);
        if (count($chunks) > 1) {
            $chunked_fields[$key] = $chunks;
            unset($strings[$key]);
        }
    }

    // One step per AI call: the batch, when there is one, and each chunk.
    $has_progress = function_exists('cdcf_translation_steps_begin') && function_exists('cdcf_translation_step_done');
    if ($has_progress) {
        $steps = empty($strings) ? 0 : 1;
        foreach ($chunked_fields as $chunks) {
            $steps += count($chunks);
        }
        cdcf_translation_steps_begin((int) $post_id, $steps);
    }

    // Translate the (now smaller) batch in one call.
    $result = !empty($strings)
        ? cdcf_openai_translate($strings, $source_name, $target_name, $api_key)
        : [];
    if (is_wp_error($result)) {
        error_log('cdcf_process_translation: OpenAI error – ' . $result->get_error_message());
        if (function_exists('cdcf_translation_status_set_failed')) {
            cdcf_translation_status_set_failed((int) $post_id, 'OpenAI error – ' . $result->get_error_message());
        }
        return $result; // Surface to caller so retry logic engages.
    }

    $missing = cdcf_untranslated_key($strings, $result);
    if ($missing !== null) {
        return cdcf_incomplete_translation((int) $post_id, $target_lang, $missing);
    }
    if ($has_progress && !empty($strings)) {
        cdcf_translation_step_done((int) $post_id);
    }

    // Translate each oversized field's chunks individually and reassemble.
    // Pass the tail of the previous translated chunk as context so the model
    // keeps terminology, register, and style consistent across chunk
    // boundaries (cdcf_openai_translate handles the trim and the prompt).
    foreach ($chunked_fields as $key => $chunks) {
        $translated_parts = [];
        $total = count($chunks);
        foreach ($chunks as $i => $chunk) {
            $context = $i > 0 && !empty($translated_parts) ? end($translated_parts) : '';
            $chunk_result = cdcf_openai_translate([$key => $chunk], $source_name, $target_name, $api_key, $context);
            if (is_wp_error($chunk_result)) {
                error_log(sprintf(
                    'cdcf_process_translation: chunk %d/%d failed for post %d %s (%s) – %s',
                    $i + 1,
                    $total,
                    $post_id,
                    $key,
                    $target_lang,
                    $chunk_result->get_error_message()
                ));
                if (function_exists('cdcf_translation_status_set_failed')) {
                    cdcf_translation_status_set_failed(
                        (int) $post_id,
                        sprintf('Chunk %d/%d (%s): %s', $i + 1, $total, $key, $chunk_result->get_error_message())
                    );
                }
                return $chunk_result;
            }
            if (cdcf_untranslated_key([$key => $chunk], $chunk_result) !== null) {
                $part = sprintf('part %d of %d of %s', $i + 1, $total, $key);
                return cdcf_incomplete_translation((int) $post_id, $target_lang, $part);
            }
            $translated_parts[] = $chunk_result[$key];
            if ($has_progress) {
                cdcf_translation_step_done((int) $post_id);
            }
        }
        $result[$key] = implode('', $translated_parts);
    }

    if ($code_blocks) {
        $content = cdcf_restore_code_blocks((string) ($result['post_content'] ?? ''), $code_blocks);
        if ($content === null) {
            $message = 'The translation lost a code block.';
            error_log("cdcf_process_translation: {$message} Post {$post_id} ({$target_lang}).");
            if (function_exists('cdcf_translation_status_set_failed')) {
                cdcf_translation_status_set_failed((int) $post_id, $message);
            }
            return new WP_Error('code_block_lost', $message);
        }
        $result['post_content'] = $content;
    }

    // Write translations.
    $update = [];
    if (isset($result['post_title']))   $update['post_title']   = sanitize_text_field($result['post_title']);
    if (isset($result['post_content'])) $update['post_content'] = wp_kses_post(cdcf_protect_fragment_anchors((string) $result['post_content']));
    if (isset($result['post_excerpt'])) $update['post_excerpt'] = sanitize_textarea_field($result['post_excerpt']);

    if (!empty($update)) {
        // Marked before the text is saved, which on a published translation
        // is what readers see at once. An answer with no text in it replaces
        // nothing, so the marks stay as they are.
        $origin_before = null;
        if (cdcf_records_translation_origin($source->post_type)) {
            $origin_before = cdcf_translation_origin_state((int) $post_id);
            if (!cdcf_prepare_translation_origin((int) $post_id, $source_lang)) {
                // The job is noted as failed first: "reviewed" cannot be
                // ticked again while a translation is under way.
                $failed = cdcf_unsaved_translation((int) $post_id, $target_lang, new WP_Error(
                    'origin_failed',
                    'The translation\'s original language could not be recorded.'
                ));
                cdcf_restore_translation_origin((int) $post_id, $origin_before);
                return $failed;
            }
        }
        $update['ID'] = $post_id;
        // WordPress removes one level of slashes, which would damage code.
        $saved = wp_update_post(wp_slash($update), true);
        if (is_wp_error($saved)) {
            $failed = cdcf_unsaved_translation((int) $post_id, $target_lang, $saved);
            if ($origin_before !== null) {
                cdcf_restore_translation_origin((int) $post_id, $origin_before);
            }
            return $failed;
        }
    }

    if (isset($result['alt_text'])) {
        update_post_meta($post_id, '_wp_attachment_image_alt', sanitize_text_field($result['alt_text']));
    }

    if (function_exists('update_field')) {
        foreach ($result as $key => $value) {
            $field_name = substr($key, 4);
            if (
                strpos($key, 'acf_') === 0
                && !in_array($field_name, CDCF_NON_TRANSLATABLE_ACF_FIELDS, true)
            ) {
                update_field($field_name, wp_slash($value), $post_id);
            }
        }
    }

    // Copy non-translatable ACF fields from source.
    if (function_exists('get_field_objects') && function_exists('update_field')) {
        $field_objects = get_field_objects($source_id);
        if ($field_objects) {
            foreach ($field_objects as $field) {
                if (cdcf_is_translatable_acf_field($field)) continue;
                if (in_array($field['name'], CDCF_TRANSLATION_ORIGIN_FIELDS, true)) continue;
                // Read when the job began: copied below as they are by then.
                if ($source->post_type === 'event' && in_array($field['name'], CDCF_EVENT_SHARED, true)) continue;
                $existing = get_field($field['name'], $post_id);
                if (empty($existing) && !empty($field['value'])) {
                    update_field($field['name'], $field['value'], $post_id);
                }
            }
        }
    }

    // Copy featured image, using the translated media ID for this language.
    $source_thumbnail_id = get_post_thumbnail_id($source_id);
    if ($source_thumbnail_id && !get_post_thumbnail_id($post_id)) {
        $lang_image_id = function_exists('pll_get_post') ? pll_get_post($source_thumbnail_id, $target_lang) : 0;
        set_post_thumbnail($post_id, $lang_image_id ?: $source_thumbnail_id);
    }

    // Before publishing, so that the article appears with its tags.
    if ($source->post_type === 'post') {
        cdcf_copy_tags_to_translation((int) $post_id, (int) $source_id, $source_lang, $target_lang);
    }
    if ($source->post_type === 'event' && !cdcf_finish_event_translation((int) $source_id, (int) $post_id)) {
        return cdcf_unsaved_translation((int) $post_id, $target_lang, cdcf_event_copies_error());
    }

    // Auto-publish if source is published.
    if ($source->post_type !== 'attachment' && $source->post_status === 'publish' && get_post_status($post_id) !== 'publish') {
        $published = wp_update_post(['ID' => $post_id, 'post_status' => 'publish'], true);
        if (is_wp_error($published)) {
            return cdcf_unsaved_translation((int) $post_id, $target_lang, $published);
        }
    }

    error_log("cdcf_process_translation: Translation complete for post {$post_id} ({$target_lang}).");
    if (function_exists('cdcf_translation_status_set_completed')) {
        cdcf_translation_status_set_completed((int) $post_id);
    }
    return true;
}

/**
 * Send an array of strings to OpenAI for translation, with bounded retries
 * for transient upstream failures (HTTP 5xx, malformed JSON, network blips).
 *
 * Hard failures (auth, rate limit, 4xx) short-circuit immediately.
 *
 * @param  array  $strings     ['key' => 'source text', ...]
 * @param  string $source_lang Human-readable source language name.
 * @param  string $target_lang Human-readable target language name.
 * @param  string $api_key     OpenAI API key.
 * @param  string $context     Optional preceding translated text to maintain
 *                             terminology / register consistency across chunks.
 * @param  callable|null $may_send Asked before every request, retries included;
 *                             false ends it with the error `not_sent`.
 * @return array|WP_Error      ['key' => 'translated text', ...] or WP_Error.
 */
function cdcf_openai_translate($strings, $source_lang, $target_lang, $api_key, $context = '', ?callable $may_send = null) {
    $max_attempts = 3;
    $backoff      = [2, 5]; // seconds before retry attempts 2 and 3

    $last_error = null;
    for ($attempt = 1; $attempt <= $max_attempts; $attempt++) {
        if ($may_send && !$may_send()) {
            return new WP_Error('not_sent', 'The text may no longer be sent.');
        }
        $result = _cdcf_openai_translate_attempt($strings, $source_lang, $target_lang, $api_key, $context);
        if (!is_wp_error($result)) {
            return $result;
        }

        $last_error = $result;
        $code       = $result->get_error_code();
        $msg        = $result->get_error_message();
        $data       = $result->get_error_data();
        $status     = is_array($data) && isset($data['status']) ? (int) $data['status'] : null;

        // Retry on transient upstream conditions only. Auth / 4xx is permanent.
        // Status comes from $error_data attached by _cdcf_openai_translate_attempt
        // (numeric, exact) rather than substring-matching the error message.
        $is_retryable = in_array($code, ['openai_parse', 'openai_empty'], true)
            || ($code === 'openai_error' && $status !== null && (
                $status === 408
                || $status === 429
                || ($status >= 500 && $status < 600)
            ))
            || ($code === 'http_request_failed' && stripos($msg, 'cURL error 28') !== false);

        if (!$is_retryable || $attempt === $max_attempts) {
            return $result;
        }

        $delay = $backoff[$attempt - 1] ?? 5;
        error_log(sprintf(
            'cdcf_openai_translate: attempt %d/%d failed (%s: %s); retrying in %ds',
            $attempt,
            $max_attempts,
            $code,
            // OpenAI's own message could quote the text.
            $code === 'openai_error' ? "HTTP {$status}" : $msg,
            $delay
        ));
        sleep($delay);
    }

    return $last_error;
}

/**
 * One attempt at the OpenAI translation call. Caller handles retry policy.
 * Internal — do not call directly; use cdcf_openai_translate().
 */
function _cdcf_openai_translate_attempt($strings, $source_lang, $target_lang, $api_key, $context = '') {
    $model = get_option('cdcf_openai_model', 'gpt-4o-mini');

    $system_prompt = <<<PROMPT
You are a professional translator for the Catholic Digital Commons Foundation website.
Translate all values from {$source_lang} to {$target_lang}.
Preserve all HTML tags, attributes, and structure exactly.
Do not translate proper nouns, brand names, URLs, or code.
Keep placeholders such as {{P1}} exactly as they are.
"Catholic Digital Commons Foundation" (CDCF) is the organization's official name and must NEVER be translated.
Use formal register appropriate for an institutional Catholic organization.
Return ONLY a valid JSON object with the same keys and translated values.
Do not wrap the response in markdown code fences.
PROMPT;

    $user_message = wp_json_encode($strings, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    // Build the message list. Keep $system_prompt static so dynamic / model-
    // sourced text never gets promoted to system-level instructions; instead
    // pass the previous translated chunk as a separate user message.
    $messages = [
        ['role' => 'system', 'content' => $system_prompt],
    ];

    if ($context !== '') {
        // Trim very long context — model only needs a paragraph or two of
        // tail to lock in terminology and tone for the next chunk.
        $context_excerpt = mb_substr($context, max(0, mb_strlen($context) - 1500));
        $messages[] = [
            'role'    => 'user',
            'content' => "The following is the END of the previous translated portion of the SAME document. Do not re-translate or include it. Use it ONLY to maintain consistent terminology, register, and style:\n---\n{$context_excerpt}\n---",
        ];
    }

    $messages[] = ['role' => 'user', 'content' => $user_message];

    $body = [
        'model'       => $model,
        'temperature' => 0.3,
        'messages'    => $messages,
    ];

    $response = wp_remote_post('https://api.openai.com/v1/chat/completions', [
        'timeout' => 120,
        'headers' => [
            'Content-Type'  => 'application/json',
            'Authorization' => 'Bearer ' . $api_key,
        ],
        'body' => wp_json_encode($body),
    ]);

    if (is_wp_error($response)) {
        return $response;
    }

    $code = wp_remote_retrieve_response_code($response);
    $raw  = wp_remote_retrieve_body($response);

    if ($code !== 200) {
        $err = json_decode($raw, true);
        $msg = $err['error']['message'] ?? "HTTP {$code}";
        // Attach the numeric HTTP status so cdcf_openai_translate's retry
        // policy can decide retryability without substring-matching the message.
        return new WP_Error('openai_error', 'OpenAI API error: ' . $msg, ['status' => (int) $code]);
    }

    $data = json_decode($raw, true);
    $content = $data['choices'][0]['message']['content'] ?? '';

    if (!$content) {
        return new WP_Error('openai_empty', 'OpenAI returned an empty response.');
    }

    // Strip markdown code fences if the model wraps the JSON anyway.
    $content = trim($content);
    $content = preg_replace('/^```(?:json)?\s*/i', '', $content);
    $content = preg_replace('/\s*```$/', '', $content);

    $translated = json_decode($content, true);

    if (!is_array($translated)) {
        return new WP_Error(
            'openai_parse',
            // Without the answer: it may hold unpublished text, and this is logged.
            'Could not parse OpenAI response as JSON (' . mb_strlen($content) . ' characters).'
        );
    }

    return $translated;
}
