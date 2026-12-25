<?php
/**
 * Translation enqueue: shared core + REST route handler for /cdcf/v1/translate.
 *
 * Neither this endpoint nor the admin-ajax meta-box handler
 * (cdcf_ajax_ai_translate) translates inline — both resolve/create the
 * target-language post, link it into the Polylang group, and ENQUEUE the
 * work. The actual OpenAI call happens in cdcf_process_translation()
 * (includes/translation.php), invoked by the Redis-queue worker (or the
 * WP-Cron fallback). Keeping the create+link+enqueue logic here in one
 * function lets both entry points behave identically.
 *
 * Extracted from functions.php so the bodies can be unit-tested with
 * Brain Monkey + Mockery.
 */

defined('ABSPATH') || exit;

/**
 * Link a translation into its source's Polylang group, serialized by a MySQL
 * advisory lock keyed on the source group.
 *
 * Polylang stores a translation group as ONE shared `post_translations` term
 * (a serialized {lang: post_id} map). Linking is a read-modify-write of that
 * term. "Translate All" fans out one concurrent request per language, and
 * PHP-FPM serves them in parallel — without serialization they lost-update
 * each other's term, orphaning a language. GET_LOCK keyed on the source id
 * makes the siblings queue only across this ~millisecond critical section. If
 * the lock can't be acquired ($wpdb missing, or timeout) we proceed
 * best-effort — the linking is the only at-risk part.
 *
 * @return bool True if the group was saved; false if pll_save_post_translations
 *              reported a persistence failure.
 */
function cdcf_translate_link_under_lock(int $source_id, string $target_lang, int $post_id): bool {
    global $wpdb;

    $lock_name = 'cdcf_pll_link_' . $source_id;
    $has_db    = isset($wpdb) && is_object($wpdb) && method_exists($wpdb, 'get_var');
    $locked    = $has_db
        && (int) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $lock_name, 10)) === 1;

    try {
        pll_set_post_language($post_id, $target_lang);
        $source_lang  = pll_get_post_language($source_id);
        $translations = pll_get_post_translations($source_id);
        $translations[$source_lang] = $source_id;
        $translations[$target_lang] = $post_id;
        return pll_save_post_translations($translations) !== false;
    } finally {
        if ($locked) {
            $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock_name));
        }
    }
}

/**
 * Backfill post_parent on the source's child translations that were created
 * before this parent translation existed.
 *
 * The draft-creation paths copy post_parent onto a new translation only when
 * the parent's translation ALREADY exists (`pll_get_post` at creation time) —
 * so a child translated before its parent comes out parentless and was never
 * healed afterwards (the /governance/research papers shipped root-level in 5
 * languages this way). Called right after a translation post is created:
 * every existing $target_lang translation of the source's children that is
 * still orphaned (post_parent = 0) is re-parented under the new post.
 * Children whose translation already has a parent are left untouched.
 *
 * Only hierarchical post types are swept — non-hierarchical types have no
 * child pages, and their `post_parent` children are attachments, which must
 * not be re-parented.
 *
 * @param object $source      The already-loaded source post (WP_Post-shaped).
 * @param int    $new_post_id The just-created translation of $source.
 * @param string $target_lang Polylang language slug of the new translation.
 * @param bool   $check_rights Leave alone, with an error, a child translation
 *                            the current user may not edit. Off for callers
 *                            that may run without a user.
 * @return array{reparented:array<int,int>,errors:array<int,string>} IDs of the
 *         child translations that were re-parented, plus a message per child
 *         whose re-parenting failed (surfaced by callers alongside the other
 *         best-effort errors, same as the attachment-plumbing failures).
 */
function cdcf_reparent_orphaned_child_translations($source, int $new_post_id, string $target_lang, bool $check_rights = false): array {
    if (!function_exists('pll_get_post') || !is_post_type_hierarchical($source->post_type)) {
        return ['reparented' => [], 'errors' => []];
    }

    $child_ids = get_posts([
        'post_parent' => (int) $source->ID,
        'post_type'   => $source->post_type,
        'post_status' => 'any',
        'numberposts' => -1,
        'fields'      => 'ids',
    ]);

    $reparented = [];
    $errors     = [];
    foreach ($child_ids as $child_id) {
        $child_translation = (int) pll_get_post((int) $child_id, $target_lang);
        if (!$child_translation || $child_translation === $new_post_id) {
            continue;
        }
        if ((int) get_post_field('post_parent', $child_translation) !== 0) {
            continue; // already parented — possibly deliberately; leave it alone
        }
        if ($check_rights && !current_user_can('edit_post', $child_translation)) {
            $errors[] = "No permission to re-parent orphaned child translation {$child_translation} under {$new_post_id}.";
            continue;
        }
        $updated = wp_update_post(['ID' => $child_translation, 'post_parent' => $new_post_id]);
        if (!is_wp_error($updated) && $updated) {
            $reparented[] = $child_translation;
        } else {
            $errors[] = "Failed to re-parent orphaned child translation {$child_translation} under {$new_post_id}.";
        }
    }
    return ['reparented' => $reparented, 'errors' => $errors];
}

/**
 * Resolve-or-create the $target_lang translation of $source_id, link it into
 * the Polylang group (under the lock), and enqueue the translation for the
 * background worker. Shared by the REST endpoint and the admin-ajax meta-box
 * handler so both enqueue identically rather than translating inline.
 *
 * If $post_id is given, it's used as-is (re-translate an existing post). When
 * it's 0 and a translation already exists for the language, that post is
 * reused (no duplicate); otherwise a new draft is created, attachment plumbing
 * copied, and the post linked. A failed link deletes the just-created orphan.
 *
 * @return array{post_id:int,queue:string,errors:array<int,string>}|WP_Error
 */
function cdcf_enqueue_post_translation(int $source_id, string $target_lang, int $post_id = 0) {
    if (!$source_id || $target_lang === '') {
        return new WP_Error('missing_params', 'Missing source_id or target_lang.', ['status' => 400]);
    }
    if (!function_exists('pll_set_post_language')) {
        return new WP_Error('polylang_missing', 'Polylang is not active.', ['status' => 500]);
    }

    $refusal = cdcf_refuse_unless_original($source_id);
    if ($refusal) {
        return $refusal;
    }

    // Best-effort side-effect failures (attachment plumbing) after the post
    // exists; the primary success signal (post_id + queue) is unchanged (#109).
    $errors = [];

    if (!$post_id) {
        $source = get_post($source_id);
        if (!$source) {
            return new WP_Error('not_found', 'Source post not found.', ['status' => 404]);
        }

        // Reuse an existing translation for this language rather than duplicate.
        $existing_id = function_exists('pll_get_post') ? pll_get_post($source_id, $target_lang) : 0;
        if ($existing_id) {
            $post_id = (int) $existing_id;
        } else {
            $insert_args = [
                'post_type'   => $source->post_type,
                'post_status' => 'draft',
                'post_title'  => $source->post_title,
                // Inherit the source author; otherwise wp_insert_post defaults
                // to the user who triggered the translation.
                'post_author' => $source->post_author,
            ] + cdcf_translation_dates($source);

            // Propagate parent: use the parent's translation in the target language.
            if ($source->post_parent) {
                $parent_translation = pll_get_post($source->post_parent, $target_lang);
                if ($parent_translation) {
                    $insert_args['post_parent'] = $parent_translation;
                }
            }

            if ($source->post_type === 'attachment') {
                $insert_args['post_status']    = 'inherit';
                $insert_args['post_mime_type'] = $source->post_mime_type;
            }

            $post_id = wp_insert_post($insert_args);
            if (is_wp_error($post_id) || !$post_id) {
                return new WP_Error('insert_failed', 'Failed to create translation post.', ['status' => 500]);
            }

            if ($source->post_type === 'attachment') {
                $attached_file = get_post_meta($source_id, '_wp_attached_file', true);
                if ($attached_file && !update_post_meta($post_id, '_wp_attached_file', $attached_file)) {
                    $errors[] = 'Failed to copy _wp_attached_file to translation post.';
                }
                $attachment_meta = get_post_meta($source_id, '_wp_attachment_metadata', true);
                if ($attachment_meta && !update_post_meta($post_id, '_wp_attachment_metadata', $attachment_meta)) {
                    $errors[] = 'Failed to copy _wp_attachment_metadata to translation post.';
                }
            }

            // Link under the lock; on failure delete the just-created orphan so
            // a failed attempt leaves nothing behind.
            if (!cdcf_translate_link_under_lock($source_id, $target_lang, (int) $post_id)) {
                wp_delete_post((int) $post_id, true);
                return new WP_Error('link_failed', 'Failed to link translation group.', ['status' => 500]);
            }

            // An empty draft must not pass for the original while the job waits,
            // or if it fails.
            if (cdcf_records_translation_origin($source->post_type)) {
                cdcf_record_translation_origin((int) $post_id, (string) pll_get_post_language($source_id));
            }

            // Children translated before this parent existed were created
            // parentless — adopt them now that the parent translation exists.
            // Failures are best-effort errors, same as attachment plumbing.
            $reparent = cdcf_reparent_orphaned_child_translations($source, (int) $post_id, $target_lang);
            $errors   = array_merge($errors, $reparent['errors']);
        }
    } else {
        // Explicit target post supplied: validate it exists and is genuinely
        // the source's translation in this language, so the worker never
        // writes a translation into a stale or arbitrary post.
        if (!get_post($post_id)) {
            return new WP_Error('invalid_post', "Translation post {$post_id} not found.", ['status' => 404]);
        }
        $canonical = function_exists('pll_get_post') ? (int) pll_get_post($source_id, $target_lang) : 0;
        if ($canonical !== $post_id) {
            return new WP_Error('invalid_post', "post_id is not the source's translation for this language.", ['status' => 400]);
        }
    }

    // Enqueue: Redis Queue if available, WP-Cron fallback. The queue plugin
    // fires cdcf_translation_enqueuing before either of its queues, and that
    // listener records the status the meta-box UI polls; writing it again
    // here could wipe the progress of a worker that has already started.
    // Without the plugin nothing announces the job, so the WP-Cron helper
    // records what the plugin's listener would (source, status, round).
    if (function_exists('cdcf_enqueue_translation')) {
        $queue = cdcf_enqueue_translation($post_id, $source_id, $target_lang);
    } else {
        $queue = cdcf_translation_queue_on_cron((int) $post_id, (int) $source_id, (string) $target_lang) ? 'wp-cron' : '';
    }
    if ($queue === '') {
        return new WP_Error('not_queued', 'The translation could not be queued.', ['status' => 503]);
    }

    return ['post_id' => (int) $post_id, 'queue' => $queue, 'errors' => $errors];
}

/**
 * The refusal for a caller who may not give `$source`'s translations its
 * status, or null. A translation takes its source's status, and publishing
 * an article announces it to its readers, so the caller needs the right to
 * edit the source and each existing target and, for a published or
 * scheduled source, to publish posts of its type. Checked before anything
 * is created or queued.
 *
 * @param list<int> $target_ids
 */
function cdcf_translation_rights_denied(object $source, array $target_ids): ?WP_Error {
    $allowed = current_user_can('edit_post', (int) $source->ID);
    foreach ($target_ids as $target_id) {
        $allowed = $allowed && ((int) $target_id <= 0 || current_user_can('edit_post', (int) $target_id));
    }
    if ($allowed && in_array((string) ($source->post_status ?? ''), ['publish', 'future'], true)) {
        $type    = get_post_type_object((string) ($source->post_type ?? ''));
        $allowed = current_user_can((string) ($type->cap->publish_posts ?? 'publish_posts'));
    }
    if ($allowed) {
        return null;
    }
    return new WP_Error(
        'rest_forbidden',
        'You are not allowed to edit these posts or to give the translation the source\'s status.',
        ['status' => 403]
    );
}

/**
 * The caller-rights refusal for queuing `$target_lang` of `$source_id`
 * (the given `$post_id`, or the language's existing translation), or null.
 * Incomplete requests and a missing source are left to
 * cdcf_enqueue_post_translation(), which answers them.
 */
function cdcf_translate_caller_denied(int $source_id, string $target_lang, int $post_id = 0): ?WP_Error {
    $source = $source_id > 0 && $target_lang !== '' && function_exists('pll_set_post_language')
        ? get_post($source_id)
        : null;
    if (!$source) {
        return null;
    }
    $target_id = $post_id > 0
        ? $post_id
        : (function_exists('pll_get_post') ? (int) pll_get_post($source_id, $target_lang) : 0);
    return cdcf_translation_rights_denied($source, [$target_id]);
}

/**
 * POST /cdcf/v1/translate — enqueue a translation (Application Password auth).
 * Thin wrapper over cdcf_enqueue_post_translation().
 */
function cdcf_rest_translate(WP_REST_Request $request) {
    // Values are already sanitized by the route's args-block sanitize_callbacks
    // (absint / sanitize_text_field); per the cdcf/v1 contract (#111) the
    // handler trusts them rather than re-sanitizing. The admin-ajax caller,
    // which reads raw $_POST, sanitizes on its own side before delegating.
    $denied = cdcf_translate_caller_denied((int) $request['source_id'], (string) $request['target_lang'], (int) $request['post_id']);
    if ($denied !== null) {
        return $denied;
    }
    $result = cdcf_enqueue_post_translation(
        $request['source_id'],
        $request['target_lang'],
        $request['post_id']
    );
    if (is_wp_error($result)) {
        return $result;
    }

    return new WP_REST_Response([
        'post_id' => $result['post_id'],
        'queue'   => $result['queue'],
        'message' => 'Translation queued.',
        'errors'  => $result['errors'],
    ], 202);
}
