<?php
/**
 * REST route handler for /cdcf/v1/deploy-translation.
 *
 * Sibling of /cdcf/v1/translate: where /translate enqueues background
 * work, /deploy-translation accepts an already-translated title/content
 * and writes it directly to the target-language post (creating the post
 * if it doesn't exist yet, with parent propagation + Polylang linking).
 * The text counts as an automatic translation nobody has reviewed, unless
 * the caller passes `reviewed`: written or checked by a person.
 *
 * Extracted from functions.php so the body can be unit-tested with
 * Brain Monkey + Mockery.
 */

if (defined('ABSPATH') === false) {
    return;
}

function cdcf_rest_deploy_translation(WP_REST_Request $request) {
    // Best-effort side-effect failures after the post exists (orphaned-child
    // re-parenting); the primary success signal (post_id) is unchanged.
    $errors = [];

    $source_id   = intval($request['source_id'] ?? 0);
    $target_lang = sanitize_text_field($request['target_lang'] ?? '');
    $title       = sanitize_text_field($request['title'] ?? '');
    $content     = wp_kses_post(cdcf_protect_fragment_anchors((string) ($request['content'] ?? '')));

    if (!$source_id || !$target_lang || !$content) {
        return new WP_Error('missing_params', 'Missing source_id, target_lang, or content.', ['status' => 400]);
    }

    if (!function_exists('pll_set_post_language')) {
        return new WP_Error('polylang_missing', 'Polylang is not active.', ['status' => 500]);
    }

    $source = get_post($source_id);
    if (!$source) {
        return new WP_Error('not_found', 'Source post not found.', ['status' => 404]);
    }

    // Check if a translation already exists for this language.
    $translations = pll_get_post_translations($source_id);
    $post_id = $translations[$target_lang] ?? 0;

    // The translation takes the source's status, so publishing it can
    // announce it to readers: the caller needs the rights to edit both
    // posts and, for a published or scheduled source, to publish.
    $denied = cdcf_deploy_translation_denied($source, (int) $post_id);
    if ($denied !== null) {
        return $denied;
    }

    // Only an original may be translated, as on every other path.
    $refusal = cdcf_refuse_unless_original($source_id);
    if ($refusal !== null) {
        return $refusal;
    }

    $records_origin = cdcf_records_translation_origin($source->post_type);
    $source_lang    = (string) pll_get_post_language($source_id);
    $reviewed       = (bool) $request['reviewed'];

    // The source's own language would resolve to the source itself, whose
    // origin would then be overwritten as if it were a translation.
    if ($target_lang === $source_lang || (int) $post_id === $source_id) {
        return new WP_Error(
            'same_language',
            'The target language is the source\'s own language.',
            ['status' => 400]
        );
    }

    if ($post_id) {
        if ($source->post_type === 'event' && !cdcf_finish_event_translation($source_id, (int) $post_id)) {
            return cdcf_event_copies_error();
        }
        // A translation deployed earlier without its mark would pass for its
        // own original once published: repaired before the update.
        $origin_before = $records_origin ? cdcf_translation_origin_state((int) $post_id) : null;
        if ($records_origin && !cdcf_ensure_translation_origin((int) $post_id, $source_lang)) {
            cdcf_restore_translation_origin((int) $post_id, $origin_before);
            return cdcf_deploy_translation_origin_error();
        }
        // An earlier review was of the text about to be replaced.
        if ($records_origin && !cdcf_set_translation_review((int) $post_id, false)) {
            cdcf_restore_translation_origin((int) $post_id, $origin_before);
            return new WP_Error('review_failed', 'The review of the earlier text could not be cleared, so nothing was changed.', ['status' => 500]);
        }
        $update_result = wp_update_post([
            'ID'           => $post_id,
            'post_title'   => $title ?: $source->post_title,
            'post_content' => $content,
            'post_status'  => $source->post_status,
        ]);
        if (is_wp_error($update_result) || !$update_result) {
            // The old text is still there, and so is what was known of it.
            if ($origin_before !== null) {
                cdcf_restore_translation_origin((int) $post_id, $origin_before);
            }
            return new WP_Error('update_failed', 'Failed to update existing translation post.', ['status' => 500]);
        }
        // Also here: an earlier deploy may have stopped before adopting them.
        $reparent = cdcf_reparent_orphaned_child_translations($source, (int) $post_id, $target_lang, true);
        $errors   = array_merge($errors, $reparent['errors']);
    } else {
        // Created as a draft and given the source's status only once its
        // language, links and origin are set: whatever listens for the
        // publication (new-article notices) then sees the finished post.
        $insert_args = [
            'post_type'    => $source->post_type,
            'post_status'  => 'draft',
            'post_title'   => $title ?: $source->post_title,
            'post_content' => $content,
            // Inherit the source author; otherwise wp_insert_post defaults to
            // the user who triggered the translation.
            'post_author'  => $source->post_author,
        ];

        // Propagate parent: use the parent's translation in the target language.
        if ($source->post_parent) {
            $parent_translation = pll_get_post($source->post_parent, $target_lang);
            if ($parent_translation) {
                $insert_args['post_parent'] = $parent_translation;
            }
        }

        $post_id = wp_insert_post($insert_args);

        if (is_wp_error($post_id) || !$post_id) {
            return new WP_Error('insert_failed', 'Failed to create translation post.', ['status' => 500]);
        }

        pll_set_post_language($post_id, $target_lang);
        $translations[$source_lang] = $source_id;
        $translations[$target_lang] = $post_id;
        pll_save_post_translations($translations);

        // Read back: a refused write, or a group another request changed
        // meanwhile, would leave a published post that belongs to no
        // original. The new draft is removed instead: no group reaches it,
        // so a later deploy could only create another one beside it.
        $linked = (array) pll_get_post_translations($source_id);
        if ((int) ($linked[$target_lang] ?? 0) !== (int) $post_id) {
            wp_delete_post((int) $post_id, true);
            return new WP_Error(
                'link_failed',
                'Failed to save translation group, so the translation was left unpublished.',
                ['status' => 500]
            );
        }

        // Without it the new article would pass for its own original, so
        // it stays a draft when the mark cannot be stored.
        if ($records_origin && !cdcf_ensure_translation_origin((int) $post_id, $source_lang)) {
            return cdcf_deploy_translation_origin_error();
        }

        // Children translated before this parent existed were created
        // parentless — adopt them now that the parent translation exists.
        // Failures are best-effort errors, surfaced in the response.
        $reparent = cdcf_reparent_orphaned_child_translations($source, (int) $post_id, $target_lang, true);
        $errors   = array_merge($errors, $reparent['errors']);

        // Published without them, the English version would take the event
        // off the website in every language.
        if ($source->post_type === 'event' && !cdcf_finish_event_translation($source_id, (int) $post_id)) {
            return cdcf_event_copies_error();
        }

        if ($source->post_status !== 'draft') {
            $status_result = wp_update_post(['ID' => $post_id, 'post_status' => $source->post_status]);
            if (is_wp_error($status_result) || !$status_result) {
                return new WP_Error('status_failed', 'The translation was created as a draft but could not be given the source\'s status.', ['status' => 500]);
            }
        }
    }

    if ($records_origin && $reviewed && !cdcf_set_translation_review((int) $post_id, true)) {
        $errors[] = 'The translation could not be marked as reviewed.';
    }

    return rest_ensure_response([
        'post_id' => $post_id,
        'message' => 'Translation deployed.',
        'errors'  => $errors,
    ]);
}

/**
 * The refusal for a caller who may not deploy this translation, or null.
 * Checked before anything is written.
 */
function cdcf_deploy_translation_denied(object $source, int $target_id): ?WP_Error {
    return cdcf_translation_rights_denied($source, [$target_id]);
}

function cdcf_deploy_translation_origin_error(): WP_Error {
    return new WP_Error(
        'origin_failed',
        'The translation\'s original language could not be recorded, so it was left unpublished.',
        ['status' => 500]
    );
}
