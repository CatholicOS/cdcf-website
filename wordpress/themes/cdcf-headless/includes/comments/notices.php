<?php
/**
 * Who is told about comments on articles, in the bell and, by their settings,
 * on their phone or by email.
 *
 *   comment_waiting   the article's author, and editors and administrators
 *   comment_posted    the article's author
 *   comment_reply     the person answered
 *   comment_approved  the writer of a comment that waited
 *
 * Nobody is told about their own action, nor twice about one comment. A notice
 * holds the comment's number, never its text or a name: the list adds the
 * writer's present name when it is read.
 */

defined('ABSPATH') || exit;

const CDCF_COMMENT_NOTICES = ['comment_waiting', 'comment_posted', 'comment_reply', 'comment_approved'];

/** After a comment was written: WordPress reports no change of status then. */
function cdcf_comment_added(WP_Comment $comment): void {
    cdcf_comment_tell(static function () use ($comment): void {
        if ((string) $comment->comment_approved === '1') {
            cdcf_comment_announce($comment, false);
            return;
        }
        cdcf_comment_notify($comment, 'comment_waiting', cdcf_comment_moderators((int) $comment->comment_post_ID));
        // Somebody may have decided meanwhile, before there was a notice to mark read.
        $now = cdcf_fresh_comment((int) $comment->comment_ID);
        if (!$now || (string) $now->comment_approved !== '0') {
            cdcf_comment_notices_read($comment, 'comment_waiting');
        }
    });
}

/** `transition_comment_status`: a decision, on the website or in wp-admin, or a deletion. */
function cdcf_comment_on_transition(string $new, string $old, WP_Comment $comment): void {
    if ($new === $old || $comment->comment_type !== 'comment'
        || (get_post((int) $comment->comment_post_ID)->post_type ?? '') !== 'post') {
        return;
    }
    cdcf_comment_tell(static function () use ($new, $old, $comment): void {
        if ($new === 'approved') {
            cdcf_comment_notices_read($comment, 'comment_waiting');
            $now = cdcf_fresh_comment((int) $comment->comment_ID);
            if ($now && (string) $now->comment_approved === '1') {
                // Only one that waited, or was put aside, is approved later.
                cdcf_comment_announce($now, true);
            }
        } elseif ($new !== 'unapproved') {
            cdcf_comment_notices_read($comment);
        }
    });
}

/** Notices never stop a comment or a decision. */
function cdcf_comment_tell(callable $work): void {
    try {
        $work();
    } catch (\Throwable $e) {
        // A fixed message: exception text could carry details.
        error_log('[cdcf-comments] a notice raised an error');
    }
}

/** @return list<int> */
function cdcf_comment_moderators(int $original_id): array {
    $staff = get_users(['capability' => 'edit_others_posts', 'fields' => 'ID']);
    return array_values(array_unique([(int) (get_post($original_id)->post_author ?? 0), ...array_map('intval', $staff)]));
}

/** A comment's notices, by the start of their data: see cdcf_comment_notify(). */
function cdcf_comment_notices_where(WP_Comment $comment): string {
    global $wpdb;
    return $wpdb->prepare(
        'post_id = %d AND data LIKE %s',
        (int) $comment->comment_post_ID,
        $wpdb->esc_like('{"comment":' . (int) $comment->comment_ID . ',') . '%'
    );
}

/** @return list<int> Who was told that a comment waits, moderators now or not. */
function cdcf_comment_told_it_waits(WP_Comment $comment): array {
    global $wpdb;
    $table = cdcf_notifications_table();
    return array_map('intval', $wpdb->get_col(
        "SELECT DISTINCT user_id FROM {$table} WHERE kind = 'comment_waiting' AND " . cdcf_comment_notices_where($comment)
    ));
}

/**
 * Tell people about a comment that has become public, once in its life.
 *
 * @param bool $waited Its moderators, the article's author among them, were
 *                     told when it was written.
 */
function cdcf_comment_announce(WP_Comment $comment, bool $waited): void {
    if (!add_comment_meta((int) $comment->comment_ID, '_cdcf_comment_announced', '1', true)) {
        return;
    }
    $original_id = (int) $comment->comment_post_ID;
    $writer      = (int) $comment->user_id;
    $answered    = get_comment((int) get_comment_meta((int) $comment->comment_ID, '_cdcf_answers', true));
    $answered    = $answered ? (int) $answered->user_id : 0;
    if ($waited) {
        $told = cdcf_comment_told_it_waits($comment);
        cdcf_comment_notify($comment, 'comment_approved', [$writer], true);
    } else {
        $author = (int) (get_post($original_id)->post_author ?? 0);
        cdcf_comment_notify($comment, 'comment_posted', array_diff([$author], [$answered]));
        $told = [];
    }
    cdcf_comment_notify($comment, 'comment_reply', array_diff([$answered], $told));
    // Somebody may have put it aside meanwhile, before there were notices to mark read.
    $now = cdcf_fresh_comment((int) $comment->comment_ID);
    if (!$now || !in_array((string) $now->comment_approved, ['0', '1'], true)) {
        cdcf_comment_notices_read($comment);
    }
}

/**
 * Write the notices, each with the article in its reader's language. The person
 * acting is left out, and so is the writer unless the notice is for them, and
 * whoever cannot open the article, as its title is no longer for them.
 *
 * @param array<int> $user_ids
 */
function cdcf_comment_notify(WP_Comment $comment, string $kind, array $user_ids, bool $to_writer = false): void {
    $skip   = [0, get_current_user_id(), $to_writer ? 0 : (int) $comment->user_id];
    $groups = [];
    foreach (array_diff(array_unique($user_ids), $skip) as $user_id) {
        if (!cdcf_may_read_conversation($user_id, (int) $comment->comment_post_ID)) {
            continue;
        }
        $groups[cdcf_comment_article_version((int) $comment->comment_post_ID, cdcf_reader_language($user_id))][] = $user_id;
    }
    foreach ($groups as $post_id => $readers) {
        cdcf_notify($readers, $kind, (int) $comment->comment_post_ID, [
            // First, for cdcf_comment_notices_where().
            'comment' => (int) $comment->comment_ID,
            'title'   => (string) (get_post($post_id)->post_title ?? ''),
            'link'    => get_permalink($post_id) . '#comment-' . (int) $comment->comment_ID,
        ]);
    }
}

/** The version of an article that all can read in this language, else its original, else any. */
function cdcf_comment_article_version(int $original_id, string $lang): int {
    $versions = function_exists('pll_get_post_translations') ? (array) pll_get_post_translations($original_id) : [];
    foreach ([$versions[$lang] ?? 0, $original_id, ...array_values($versions)] as $post_id) {
        if (cdcf_commented_article((int) $post_id) === $original_id) {
            return (int) $post_id;
        }
    }
    return $original_id;
}

/** Mark the notices of a comment read for everyone: one kind, or all when it is gone. */
function cdcf_comment_notices_read(WP_Comment $comment, string $kind = ''): void {
    global $wpdb;
    $table = cdcf_notifications_table();
    $sql   = $wpdb->prepare(
        "UPDATE {$table} SET read_at = %s WHERE read_at IS NULL AND ",
        (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u')
    );
    $wpdb->query($sql . cdcf_comment_notices_where($comment) . ($kind === '' ? '' : $wpdb->prepare(' AND kind = %s', $kind)));
}

/**
 * Whether a phone or email notice sent later still tells the truth, and still
 * concerns its reader; true for notices about other things.
 *
 * @param array<string, mixed> $data The notice's.
 */
function cdcf_comment_notice_still_true(string $kind, array $data, int $user_id): bool {
    if (!in_array($kind, CDCF_COMMENT_NOTICES, true)) {
        return true;
    }
    $comment = get_comment((int) ($data['comment'] ?? 0));
    if ($comment === null) {
        return false;
    }
    $original_id = (int) $comment->comment_post_ID;
    return $kind === 'comment_waiting'
        ? (string) $comment->comment_approved === '0' && cdcf_can_moderate_comments($user_id, $original_id)
        : (string) $comment->comment_approved === '1' && cdcf_may_read_conversation($user_id, $original_id);
}

/**
 * Add the writer's present name to a list of notices: of a comment that is not
 * public only for its moderators, as the reader may no longer be one.
 *
 * @param list<array<string, mixed>> $items
 * @return list<array<string, mixed>>
 */
function cdcf_comment_notice_names(array $items, int $reader): array {
    foreach ($items as &$item) {
        if (in_array($item['kind'], CDCF_COMMENT_NOTICES, true)) {
            $comment = get_comment((int) ($item['data']['comment'] ?? 0));
            $shown   = $comment && ((string) $comment->comment_approved === '1'
                ? cdcf_may_read_conversation($reader, (int) $comment->comment_post_ID)
                : cdcf_can_moderate_comments($reader, (int) $comment->comment_post_ID));
            $item['data']['name'] = $shown ? cdcf_public_name((int) $comment->user_id) : '';
        }
    }
    return $items;
}
