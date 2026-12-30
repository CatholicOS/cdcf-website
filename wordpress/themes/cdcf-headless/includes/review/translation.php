<?php
/**
 * Council review — automatic translation of a submission under review.
 *
 * Queued when a project is submitted or referred, so that every council
 * member can read it in their own language. Only the title and description
 * go to the AI, with email addresses, phone numbers and the submitter's name
 * replaced by placeholders that are filled in again afterwards. Names of
 * other people cannot be detected; the forms ask to leave them out.
 *
 * The translations stay in private post meta, one row per language (jobs for
 * two languages must not overwrite each other), and are served only to
 * members. An accepted project is translated for the website as any other.
 */

defined('ABSPATH') || exit;

const CDCF_REVIEW_TRANSLATION_JOB  = 'cdcf_review_translation';
/** Followed by the language: `{source, title, content}`. */
const CDCF_REVIEW_TRANSLATION_META = '_cdcf_review_translation_';

/** A longer description is left in its own language, so that one submission cannot keep the queue busy. */
const CDCF_REVIEW_TRANSLATION_MAX  = 20000;

/** Identifies the text a translation was made from. */
function cdcf_review_translation_source(object $post): string {
    return hash('sha256', $post->post_title . "\0" . $post->post_content);
}

/**
 * Queue a translation into each other language. Best effort: without the
 * queue the members read the original, and the submission is never held up.
 */
function cdcf_review_queue_translations(int $project_id): void {
    if (!function_exists('redis_queue') || !class_exists('CDCF_Review_Translation_Job')) {
        return;
    }
    try {
        $post = get_post($project_id);
        if (!$post || mb_strlen($post->post_content) > CDCF_REVIEW_TRANSLATION_MAX) {
            return;
        }
        $source      = cdcf_review_translation_source($post);
        $source_lang = cdcf_review_post_language($project_id);
        foreach (array_keys(CDCF_LOCALE_NAMES) as $lang) {
            // The stored job holds no text, only what identifies it.
            if ($lang !== $source_lang && redis_queue()->queue_manager->enqueue(
                new CDCF_Review_Translation_Job(['project_id' => $project_id, 'lang' => $lang, 'source' => $source])
            ) === false) {
                throw new \RuntimeException('refused');
            }
        }
    } catch (\Throwable $e) {
        // A fixed message: exception text could carry connection details.
        error_log('[cdcf-review] submission translations could not be queued');
    }
}

/**
 * The submission as it is now, or null once it may no longer be translated:
 * withdrawn, decided, or edited since it was sent in.
 */
function cdcf_review_translatable(int $project_id, string $source): ?object {
    clean_post_cache($project_id); // The worker may hold an older copy.
    $post  = get_post($project_id);
    $stage = (string) get_post_meta($project_id, CDCF_REVIEW_STAGE_META, true);
    return $post && $post->post_status === 'pending'
        && in_array($stage, ['in_review', 'awaiting_submitter'], true)
        && cdcf_review_translation_source($post) === $source ? $post : null;
}

/**
 * Translate a submission still under review and store the result.
 *
 * @param string $source Identifies the text as it was sent in.
 * @return bool False when it should be tried again.
 */
function cdcf_review_translate_submission(int $project_id, string $lang, string $source): bool {
    $post = cdcf_review_translatable($project_id, $source);
    if (!$post) {
        return true;
    }
    $source_lang = cdcf_review_post_language($project_id);
    $api_key     = (string) get_option('cdcf_openai_api_key');
    if ($lang === $source_lang || !isset(CDCF_LOCALE_NAMES[$lang]) || $api_key === '') {
        return true;
    }

    $held = [];
    $name = cdcf_review_submitter_name($project_id);
    $out  = [];
    // Before the text is cut into parts, which could cut a number in two.
    $title   = cdcf_review_hold_personal($post->post_title, $name, $held);
    $content = cdcf_review_hold_personal($post->post_content, $name, $held);
    if ($title === null || $content === null) {
        error_log("[cdcf-review] submission {$project_id} not translated: its text could not be checked");
        return true;
    }
    foreach (cdcf_review_translation_batches($title, $content) as $strings) {
        $answer = cdcf_openai_translate(
            $strings,
            CDCF_LOCALE_NAMES[$source_lang] ?? $source_lang,
            CDCF_LOCALE_NAMES[$lang],
            $api_key,
            '',
            static fn(): bool => cdcf_review_translatable($project_id, $source) !== null
        );
        if (is_wp_error($answer) && $answer->get_error_code() === 'not_sent') {
            return true; // Decided, withdrawn or edited meanwhile.
        }
        if (is_wp_error($answer) || cdcf_untranslated_key($strings, $answer) !== null) {
            error_log("[cdcf-review] submission {$project_id} could not be translated ({$lang})");
            return false;
        }
        foreach ($strings as $key => $sent) {
            $text = cdcf_review_restore_personal($sent, (string) ($answer[$key] ?? ''), $held);
            if ($text === null) {
                error_log("[cdcf-review] translation of submission {$project_id} lost a placeholder ({$lang})");
                return false;
            }
            $out[$key] = $text;
        }
    }

    $title = $out['title'] ?? '';
    unset($out['title']);
    $value = [
        'source'  => $source,
        'title'   => sanitize_text_field($title),
        'content' => sanitize_textarea_field(implode("\n", $out)),
    ];
    if (!cdcf_review_translatable($project_id, $source)) {
        return true;
    }
    // False also when the same value is already there.
    return update_post_meta($project_id, CDCF_REVIEW_TRANSLATION_META . $lang, wp_slash($value)) !== false
        || get_post_meta($project_id, CDCF_REVIEW_TRANSLATION_META . $lang, true) === $value;
}

/**
 * The title and the description, the description cut at line ends into parts
 * short enough for one request each.
 *
 * @return list<array<string, string>>
 */
function cdcf_review_translation_batches(string $title, string $content): array {
    $parts = [];
    $part  = null;
    foreach (explode("\n", str_replace("\r\n", "\n", $content)) as $line) {
        if ($part !== null && mb_strlen($part) + mb_strlen($line) >= CDCF_TRANSLATION_CHUNK_CHARS) {
            $parts[] = $part;
            $part    = null;
        }
        $part = $part === null ? $line : $part . "\n" . $line;
    }
    $parts[] = (string) $part;

    $batches = [['title' => $title]];
    foreach ($parts as $i => $text) {
        $batches[$i]["content_{$i}"] = $text;
    }
    return $batches;
}

/**
 * Replace email addresses, phone numbers and the submitter's name (whole, or
 * any part of it) with placeholders. A part of two letters counts only as a
 * name is written ("Li", not the "li" of another language). Anything shaped like a phone number is
 * replaced, dates included: it comes back unchanged.
 *
 * @param array<string, string> $held What each placeholder stands for; added to.
 * @return string|null Null when the text could not be searched.
 */
function cdcf_review_hold_personal(string $text, string $name, array &$held): ?string {
    $names = array_filter(
        preg_split('/[^\p{L}\p{M}\'’-]+/u', $name) ?: [],
        static fn(string $part): bool => mb_strlen($part) > 1
    );
    $names = array_filter(array_merge([trim($name)], $names), static fn(string $part): bool => $part !== '');
    $names = array_map(static function (string $part): string {
        if (mb_strlen($part) > 2) {
            return preg_quote($part, '/');
        }
        $written = [mb_convert_case($part, MB_CASE_TITLE), mb_strtoupper($part)];
        return '(?-i:' . implode('|', array_map(static fn(string $as): string => preg_quote($as, '/'), $written)) . ')';
    }, $names);

    $patterns = [
        '\{\{P\d+\}\}', // A lookalike in the text itself.
        '[\p{L}\p{N}._%+\-]+@[\p{L}\p{N}.\-]+\.\p{L}{2,}',
        '(?<![\p{L}\p{N}])\+?\(?\p{Nd}(?:[\h\v\p{Cf}\p{Pd}.()\/]{0,3}\p{Nd}){6,}(?![\p{L}\p{N}])',
    ];
    if ($names) {
        $patterns[] = '(?<![\p{L}\p{N}])(?:' . implode('|', $names) . ')(?![\p{L}\p{N}])';
    }
    return preg_replace_callback(
        '/' . implode('|', $patterns) . '/iu',
        static function (array $match) use (&$held): string {
            $placeholder        = '{{P' . (count($held) + 1) . '}}';
            $held[$placeholder] = $match[0];
            return $placeholder;
        },
        $text
    );
}

/**
 * Put back what was held. Null when a placeholder that was sent did not come
 * back exactly once, or one that was not sent did.
 *
 * @param array<string, string> $held
 */
function cdcf_review_restore_personal(string $sent, string $answer, array $held): ?string {
    preg_match_all('/\{\{P\d+\}\}/', $sent, $asked);
    preg_match_all('/\{\{P\d+\}\}/', $answer, $given);
    sort($asked[0]);
    sort($given[0]);
    return $asked[0] === $given[0] ? strtr($answer, $held) : null;
}

/**
 * The stored translations of the text as it is now, by language.
 *
 * @return array<string, array{title: string, content: string}>
 */
function cdcf_review_translations(object $post): array {
    $source = cdcf_review_translation_source($post);
    $out    = [];
    foreach (array_keys(CDCF_LOCALE_NAMES) as $lang) {
        $stored = get_post_meta($post->ID, CDCF_REVIEW_TRANSLATION_META . $lang, true);
        if (is_array($stored) && ($stored['source'] ?? '') === $source) {
            $out[$lang] = ['title' => (string) $stored['title'], 'content' => (string) $stored['content']];
        }
    }
    return $out;
}
