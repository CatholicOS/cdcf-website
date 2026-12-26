<?php
/**
 * Comments on articles: who may write, what waits for approval, and what each
 * person sees.
 *
 * They are WordPress's own comments, attached to the original of an article, so
 * that all its versions share one conversation. Neither a name nor an email or
 * network address is stored with them: names are read from the account. An
 * answer keeps the number of its thread itself, because WordPress moves answers
 * up when the comment above them is erased.
 * Design: docs/superpowers/specs/2026-12-26-article-comments-design.md.
 */

defined('ABSPATH') || exit;

const CDCF_COMMENT_MAX           = 5000;
const CDCF_COMMENT_WAITING_MAX   = 3;
const CDCF_COMMENT_BURST         = 5;
const CDCF_COMMENT_BURST_SECONDS = 600;

/**
 * The original that a public article's comments belong to; 0 for anything else,
 * and for one that it, or its original, keeps behind a password.
 */
function cdcf_commented_article(int $post_id): int {
    $post = get_post($post_id);
    if (!$post || $post->post_type !== 'post' || $post->post_status !== 'publish' || $post->post_password !== '') {
        return 0;
    }
    $original_id = cdcf_new_article_original_id($post_id);
    return (get_post($original_id)->post_password ?? '') === '' ? $original_id : 0;
}

/** Whether a conversation is public by any version of its article, or this person moderates it. */
function cdcf_may_read_conversation(int $user_id, int $original_id): bool {
    if (cdcf_can_moderate_comments($user_id, $original_id)) {
        return true;
    }
    $versions = function_exists('pll_get_post_translations') ? (array) pll_get_post_translations($original_id) : [];
    foreach ([$original_id, ...array_values($versions)] as $post_id) {
        if (cdcf_commented_article((int) $post_id) === $original_id) {
            return true;
        }
    }
    return false;
}

/** WordPress's "Allow comments" box on the original. */
function cdcf_comments_open(int $original_id): bool {
    return (get_post($original_id)->comment_status ?? '') === 'open';
}

/** Editors and administrators, and the author on their own article. */
function cdcf_can_moderate_comments(int $user_id, int $original_id): bool {
    return $user_id > 0
        && (user_can($user_id, 'edit_others_posts') || (int) (get_post($original_id)->post_author ?? 0) === $user_id);
}

/** The name shown with a comment: empty for a deleted account, or one still named by its email address. */
function cdcf_public_name(int $user_id): string {
    $user = $user_id > 0 ? get_userdata($user_id) : false;
    // WordPress stores it escaped.
    $name = $user ? trim(html_entity_decode((string) $user->display_name, ENT_QUOTES | ENT_HTML5, 'UTF-8')) : '';
    return str_contains($name, '@') ? '' : $name;
}

/** `sanitize_callback`: plain text, in which `<` is an ordinary character. */
function cdcf_sanitize_comment_text($text): string {
    if (!is_string($text)) {
        return '';
    }
    $text = str_replace(["\r\n", "\r"], "\n", wp_check_invalid_utf8($text));
    $text = (string) preg_replace('/[^\P{Cc}\n\t]/u', '', $text);
    return trim((string) preg_replace('/\n{3,}/', "\n\n", $text));
}

/**
 * The text as it was typed. It is stored escaped, because wp-admin prints it as
 * HTML; tags can only come from an edit made there.
 */
function cdcf_comment_plain(WP_Comment $comment): string {
    return html_entity_decode(strip_tags($comment->comment_content), ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

/** The first comment of a comment's thread. */
function cdcf_comment_thread(WP_Comment $comment): int {
    return (int) get_comment_meta((int) $comment->comment_ID, '_cdcf_thread', true) ?: (int) $comment->comment_ID;
}

/**
 * `transition_comment_status`, wherever the decision was made: after spam a
 * person's comments wait again, until one is approved. An approval counts only
 * while it stands: somebody may have marked the same comment as spam since.
 */
function cdcf_comment_trust_on_transition(string $new, string $old, WP_Comment $comment): void {
    unset($old);
    $user_id = (int) $comment->user_id;
    if ($user_id > 0 && $new === 'spam') {
        update_user_meta($user_id, '_cdcf_comments_distrusted', '1');
    } elseif ($user_id > 0 && $new === 'approved') {
        global $wpdb;
        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$wpdb->usermeta} WHERE user_id = %d AND meta_key = %s AND EXISTS (SELECT 1 FROM {$wpdb->comments} WHERE comment_ID = %d AND comment_approved = '1')",
            $user_id,
            '_cdcf_comments_distrusted',
            (int) $comment->comment_ID
        ));
        wp_cache_delete($user_id, 'user_meta');
    }
}

/**
 * `transition_comment_status`: note when a comment was put aside, for
 * cdcf_erase_old_comments(). WordPress does not for a choice made in wp-admin's
 * edit form, which would also leave the time of an earlier decision.
 */
function cdcf_comment_note_decision(string $new, string $old, WP_Comment $comment): void {
    unset($old);
    if (in_array($new, ['spam', 'trash'], true)) {
        update_comment_meta((int) $comment->comment_ID, '_wp_trash_meta_time', (string) time());
    }
}

/** Whether a comment waits until a person has approved it. */
function cdcf_comment_must_wait(int $user_id, int $original_id, string $text): bool {
    if (cdcf_can_moderate_comments($user_id, $original_id)) {
        return false;
    }
    return (string) get_user_meta($user_id, '_cdcf_comments_distrusted', true) !== ''
        || preg_match_all('~https?://~i', $text) > (int) get_option('comment_max_links', 2)
        || !get_comments(['user_id' => $user_id, 'status' => 'approve', 'lang' => '', 'count' => true]);
}

/** @return mixed What $work returns, or null when the lock was not free. */
function cdcf_with_comment_lock(string $name, callable $work): mixed {
    global $wpdb;
    if ((string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $name, 5)) !== '1') {
        return null;
    }
    try {
        return $work();
    } finally {
        $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $name));
    }
}

function cdcf_comment_not_saved(int $status): WP_Error {
    return new WP_Error('comment_not_saved', 'The comment could not be saved. Please try again.', ['status' => $status]);
}

/**
 * Write a comment. The same text sent again to the same place within ten
 * minutes, as after an answer that got lost, gives the first one back.
 *
 * @param string $text     From cdcf_sanitize_comment_text().
 * @param int    $reply_to The comment answered, or 0.
 */
function cdcf_add_comment(int $user_id, int $original_id, string $text, int $reply_to, string $lang): WP_Comment|WP_Error {
    if ($text === '') {
        return new WP_Error('empty_comment', 'Write something first.', ['status' => 400]);
    }
    if (mb_strlen($text) > CDCF_COMMENT_MAX) {
        return new WP_Error('comment_too_long', 'The comment is too long.', ['status' => 400]);
    }
    if (!cdcf_comments_open($original_id)) {
        return new WP_Error('comments_closed', 'Comments on this article are closed.', ['status' => 403]);
    }
    if (cdcf_public_name($user_id) === '') {
        return new WP_Error('name_needed', 'Choose a public name first.', ['status' => 409]);
    }
    $answered = $reply_to > 0 ? get_comment($reply_to) : null;
    if ($reply_to > 0
        && (!$answered || (int) $answered->comment_post_ID !== $original_id || (string) $answered->comment_approved !== '1')) {
        return new WP_Error('comment_not_found', 'The comment you answer is no longer there.', ['status' => 404]);
    }
    $repeated = false;
    $comment  = cdcf_with_comment_lock(
        "cdcf_comment_{$user_id}",
        static function () use ($user_id, $original_id, $text, $answered, $lang, &$repeated) {
            return cdcf_store_comment($user_id, $original_id, $text, $answered, $lang, $repeated);
        }
    ) ?? cdcf_comment_not_saved(503);
    if ($comment instanceof WP_Comment && !$repeated) {
        cdcf_comment_added($comment);
    }
    return $comment;
}

/**
 * The part of cdcf_add_comment() that runs under the person's lock.
 *
 * @param bool $repeated Set when the comment was already there.
 */
function cdcf_store_comment(int $user_id, int $original_id, string $text, ?WP_Comment $answered, string $lang, bool &$repeated): WP_Comment|WP_Error {
    $since    = time() - CDCF_COMMENT_BURST_SECONDS;
    $stored   = htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
    $reply_to = $answered ? (int) $answered->comment_ID : 0;
    $thread   = $answered ? cdcf_comment_thread($answered) : 0;
    $waiting  = 0;
    foreach (get_comments(['user_id' => $user_id, 'status' => ['approve', 'hold'], 'type' => 'comment', 'lang' => '']) as $own) {
        $waiting += (string) $own->comment_approved === '0' ? 1 : 0;
        if ((int) $own->comment_post_ID === $original_id
            && $own->comment_content === $stored
            && strtotime($own->comment_date_gmt . ' UTC') >= $since
            && cdcf_comment_is_in_place($own, $thread, $reply_to)) {
            $repeated = true;
            return $own;
        }
    }

    // Kept apart from the comments, or deleting one would allow another.
    wp_cache_delete($user_id, 'user_meta');
    $times = array_values(array_filter(
        (array) get_user_meta($user_id, '_cdcf_comment_times', true),
        static fn($time): bool => (int) $time > $since
    ));
    if (!cdcf_can_moderate_comments($user_id, $original_id)) {
        if ($waiting >= CDCF_COMMENT_WAITING_MAX) {
            return new WP_Error('too_many_waiting', 'Wait until your earlier comments are approved.', ['status' => 429]);
        }
        if (count($times) >= CDCF_COMMENT_BURST) {
            return new WP_Error('too_fast', 'Wait a few minutes before writing again.', ['status' => 429]);
        }
    }

    $meta    = ['_cdcf_comment_lang' => $lang] + ($thread ? ['_cdcf_thread' => $thread, '_cdcf_answers' => $reply_to] : []);
    $comment = cdcf_insert_whole_comment([
        'comment_post_ID'      => $original_id,
        'comment_content'      => wp_slash($stored),
        // Published below, so that one that fails half-way is never public.
        'comment_approved'     => 0,
        'comment_type'         => 'comment',
        // For wp-admin's screen; ours goes by the meta.
        'comment_parent'       => $thread && get_comment($thread) ? $thread : 0,
        'user_id'              => $user_id,
        'comment_author'       => '',
        'comment_author_email' => '',
        'comment_author_IP'    => '',
        'comment_author_url'   => '',
        'comment_agent'        => '',
        'comment_meta'         => $meta,
    ]);
    if (!$comment) {
        return cdcf_comment_not_saved(500);
    }
    update_user_meta($user_id, '_cdcf_comment_times', [...$times, time()]);
    if (!cdcf_comment_must_wait($user_id, $original_id, $text)) {
        // When it cannot be published, it waits for a moderator.
        cdcf_publish_comment($comment, cdcf_can_moderate_comments($user_id, $original_id) ? 0 : $user_id);
    }
    return cdcf_fresh_comment((int) $comment->comment_ID) ?? $comment;
}

/** Whether a comment was stored whole, in this thread, as an answer to this one. */
function cdcf_comment_is_in_place(WP_Comment $comment, int $thread, int $reply_to): bool {
    $id = (int) $comment->comment_ID;
    // Without a language it was stored in part and could not be taken back.
    return (string) get_comment_meta($id, '_cdcf_comment_lang', true) !== ''
        && (int) get_comment_meta($id, '_cdcf_thread', true) === $thread
        && (int) get_comment_meta($id, '_cdcf_answers', true) === $reply_to;
}

/** wp_insert_comment(), which does not say when it could not store the meta. */
function cdcf_insert_whole_comment(array $data): ?WP_Comment {
    $id = (int) wp_insert_comment($data);
    foreach ($id ? $data['comment_meta'] : [] as $key => $value) {
        if ((string) get_comment_meta($id, $key, true) !== (string) $value) {
            wp_delete_comment($id, true);
            return null;
        }
    }
    return $id ? get_comment($id) : null;
}

/**
 * Make a waiting comment public, in one statement, because wp-admin's Comments
 * screen does not take turns with the website: a decision made there stands.
 *
 * @param int $trusted When given, only if none of this person's comments has
 *                     become spam since the last approval.
 * @return ?bool Null when it no longer waits, or may not be published; false on an error.
 */
function cdcf_publish_comment(WP_Comment $comment, int $trusted = 0): ?bool {
    global $wpdb;
    $id  = (int) $comment->comment_ID;
    $sql = $wpdb->prepare("UPDATE {$wpdb->comments} SET comment_approved = '1' WHERE comment_ID = %d AND comment_approved = '0'", $id);
    if ($trusted > 0) {
        $sql .= $wpdb->prepare(
            " AND NOT EXISTS (SELECT 1 FROM {$wpdb->usermeta} WHERE user_id = %d AND meta_key = %s)",
            $trusted,
            '_cdcf_comments_distrusted'
        );
    }
    $done = $wpdb->query($sql);
    clean_comment_cache($id);
    if (!$done) {
        return $done === false ? false : null;
    }
    wp_update_comment_count((int) $comment->comment_post_ID);
    return true;
}

/** A comment as it is now, if it is on an article: others are WordPress's own business. */
function cdcf_fresh_article_comment(int $comment_id): ?WP_Comment {
    $comment = cdcf_fresh_comment($comment_id);
    return $comment && (get_post((int) $comment->comment_post_ID)->post_type ?? '') === 'post' ? $comment : null;
}

/**
 * The conversation as one person sees it: threads oldest first, each followed
 * by its answers. A thread whose first comment is gone, or not public, keeps its
 * place while it has answers.
 *
 * @return list<array{id: int, thread: int, name: string, is_author: bool, mine: bool, waiting: bool, deleted: bool, lang: string, date: string, text: string, answers: string}>
 */
function cdcf_conversation(int $original_id, int $viewer): array {
    $moderator = cdcf_can_moderate_comments($viewer, $original_id);
    $author    = (int) (get_post($original_id)->post_author ?? 0);
    $found     = get_comments([
        'post_id' => $original_id,
        'status'  => ['approve', 'hold'],
        'type'    => 'comment',
        'orderby' => 'comment_ID',
        'order'   => 'ASC',
        // Or Polylang shows only comments on posts in one language.
        'lang'    => '',
    ]);
    cache_users(array_values(array_unique(array_filter(array_map(static fn($c): int => (int) $c->user_id, $found)))));

    $threads = [];
    $names   = [];
    foreach ($found as $comment) {
        $id      = (int) $comment->comment_ID;
        $user_id = (int) $comment->user_id;
        $mine    = $viewer > 0 && $user_id === $viewer;
        $waiting = (string) $comment->comment_approved === '0';
        if ($waiting && !$mine && !$moderator) {
            continue;
        }
        $thread   = cdcf_comment_thread($comment);
        $answered = (int) get_comment_meta($id, '_cdcf_answers', true);
        $names[$id] = cdcf_public_name($user_id);
        $threads[$thread][$id] = [
            'id'        => $id,
            'thread'    => $thread,
            'name'      => $names[$id],
            'is_author' => $user_id > 0 && $user_id === $author,
            'mine'      => $mine,
            'waiting'   => $waiting,
            'deleted'   => false,
            'lang'      => (string) get_comment_meta($id, '_cdcf_comment_lang', true),
            'date'      => str_replace(' ', 'T', $comment->comment_date_gmt) . 'Z',
            'text'      => cdcf_comment_plain($comment),
            'answers'   => $answered === $thread ? '' : ($names[$answered] ?? ''),
        ];
    }
    ksort($threads);
    $list = [];
    foreach ($threads as $thread => $entries) {
        if (!isset($entries[$thread])) {
            $list[] = [
                'id' => $thread, 'thread' => $thread, 'name' => '', 'is_author' => false, 'mine' => false, 'waiting' => false,
                'deleted' => true, 'lang' => '', 'date' => '', 'text' => '', 'answers' => '',
            ];
        }
        array_push($list, ...array_values($entries));
    }
    return $list;
}

/** A comment as the database has it now, not as this request read it before a lock. */
function cdcf_fresh_comment(int $comment_id): ?WP_Comment {
    clean_comment_cache($comment_id);
    $comment = get_comment($comment_id);
    return $comment instanceof WP_Comment && $comment->comment_type === 'comment' ? $comment : null;
}

function cdcf_comment_gone(): WP_Error {
    return new WP_Error('comment_not_found', 'This comment is no longer there.', ['status' => 404]);
}

function cdcf_comment_forbidden(): WP_Error {
    return new WP_Error('comment_forbidden', 'You may not do that with this comment.', ['status' => 403]);
}

function cdcf_comment_already_decided(): WP_Error {
    return new WP_Error('already_decided', 'Somebody else has already decided about this comment.', ['status' => 409]);
}

/**
 * Decide about a comment. Two moderators deciding at once take turns, and the
 * second is told that it was already decided.
 *
 * @param string $action `approve`, `reject` (WordPress's trash) or `spam`; an
 *                       approved comment can still be marked as spam.
 */
function cdcf_moderate_comment(int $user_id, int $comment_id, string $action): true|WP_Error {
    return cdcf_with_comment_lock("cdcf_comment_decision_{$comment_id}", static function () use ($user_id, $comment_id, $action) {
        $comment = cdcf_fresh_article_comment($comment_id);
        if (!$comment) {
            return cdcf_comment_gone();
        }
        if (!cdcf_can_moderate_comments($user_id, (int) $comment->comment_post_ID)) {
            return cdcf_comment_forbidden();
        }
        $status = (string) $comment->comment_approved;
        if ($status !== '0' && !($status === '1' && $action === 'spam')) {
            return cdcf_comment_already_decided();
        }
        $done = match ($action) {
            'approve' => cdcf_approve_comment($comment),
            'reject'  => wp_trash_comment($comment_id),
            'spam'    => wp_spam_comment($comment_id),
            default   => false,
        };
        return $done === false ? cdcf_comment_not_saved(500) : $done;
    }) ?? cdcf_comment_not_saved(503);
}

/** wp_set_comment_status() for an approval, but only of a comment that still waits. */
function cdcf_approve_comment(WP_Comment $comment): bool|WP_Error {
    $done = cdcf_publish_comment($comment);
    if ($done === null) {
        return cdcf_comment_already_decided();
    }
    if ($done) {
        $approved = get_comment((int) $comment->comment_ID) ?? $comment;
        do_action('wp_set_comment_status', $approved->comment_ID, 'approve');
        wp_transition_comment_status('approved', 'unapproved', $approved);
    }
    return $done;
}

/** One's own comment is erased; a moderator puts another's in the trash. */
function cdcf_remove_comment(int $user_id, int $comment_id): true|WP_Error {
    return cdcf_with_comment_lock("cdcf_comment_decision_{$comment_id}", static function () use ($user_id, $comment_id) {
        $comment = cdcf_fresh_article_comment($comment_id);
        if (!$comment || !in_array((string) $comment->comment_approved, ['0', '1'], true)) {
            return cdcf_comment_gone();
        }
        $mine = $user_id > 0 && (int) $comment->user_id === $user_id;
        if (!$mine && !cdcf_can_moderate_comments($user_id, (int) $comment->comment_post_ID)) {
            return cdcf_comment_forbidden();
        }
        return ($mine ? wp_delete_comment($comment_id, true) : wp_trash_comment($comment_id)) ? true : cdcf_comment_not_saved(500);
    }) ?? cdcf_comment_not_saved(503);
}

/** Give an account that is still named by its email address the name its comments show. */
function cdcf_set_public_name(int $user_id, string $name): string|WP_Error {
    if (cdcf_public_name($user_id) !== '') {
        return new WP_Error('name_already_set', 'This account already has a public name.', ['status' => 409]);
    }
    $name = trim((string) preg_replace('/\s+/u', ' ', $name));
    if (mb_strlen($name) < 2 || mb_strlen($name) > 60 || str_contains($name, '@') || str_contains($name, '://')) {
        return new WP_Error('invalid_name', 'Choose a name of 2 to 60 characters, not an address.', ['status' => 400]);
    }
    $saved = wp_update_user(['ID' => $user_id, 'display_name' => wp_slash($name)]);
    return $saved instanceof WP_Error
        ? new WP_Error('name_not_saved', 'The name could not be saved. Please try again.', ['status' => 500])
        : $name;
}

/**
 * Erase spam and rejected comments on articles 30 days after the decision. Once a day, on
 * `cdcf_daily` and `admin_init`, because WordPress keeps spam for good and its
 * own clean-up of the trash depends on WP-Cron, which hardly runs here. One
 * whose time is not known counts from now.
 */
function cdcf_erase_old_comments(): void {
    if ((int) get_option('cdcf_old_comments_erased') > time() - DAY_IN_SECONDS) {
        return;
    }
    $done = true;
    $found = get_comments(['status' => ['spam', 'trash'], 'type' => 'comment', 'post_type' => 'post', 'lang' => '', 'fields' => 'ids']);
    foreach ($found as $id) {
        $done = cdcf_with_comment_lock("cdcf_comment_decision_{$id}", static function () use ($id): bool {
            // It may have been restored since the list was read.
            $comment = cdcf_fresh_comment((int) $id);
            if (!$comment || !in_array((string) $comment->comment_approved, ['spam', 'trash'], true)) {
                return true;
            }
            $decided = (int) get_comment_meta((int) $id, '_wp_trash_meta_time', true);
            if ($decided <= 0) {
                return (bool) update_comment_meta((int) $id, '_wp_trash_meta_time', (string) time());
            }
            if ($decided >= time() - 30 * DAY_IN_SECONDS || wp_delete_comment((int) $id, true)) {
                return true;
            }
            // WordPress erases the meta first; without its time it would stay 30 days more.
            update_comment_meta((int) $id, '_wp_trash_meta_time', (string) $decided);
            return false;
        }) && $done;
    }
    // Last, so that one that failed or was interrupted is tried again soon.
    if ($done) {
        update_option('cdcf_old_comments_erased', time());
    }
}

/** `deleted_user`: the comments stay, without the account. */
function cdcf_anonymise_comments(int $user_id): void {
    global $wpdb;
    if (!cdcf_unlink_comments($wpdb->prepare('user_id = %d', $user_id))) {
        // No name is stored with them, so none is shown either way.
        error_log('[cdcf-comments] comments of a deleted user still carry its number; tried again within a day');
    }
}

/** The same for accounts that are gone already, when that failed. Whether nothing is left to do. */
function cdcf_anonymise_orphaned_comments(): bool {
    global $wpdb;
    return cdcf_unlink_comments("user_id > 0 AND user_id NOT IN (SELECT ID FROM {$wpdb->users})");
}

/** @param string $where Prepared SQL. */
function cdcf_unlink_comments(string $where): bool {
    global $wpdb;
    $ids = $wpdb->get_col("SELECT comment_ID FROM {$wpdb->comments} WHERE {$where}");
    if ($wpdb->last_error !== '') {
        return false;
    }
    if (!$ids) {
        return true;
    }
    $done = $wpdb->query(
        "UPDATE {$wpdb->comments} SET user_id = 0, comment_author = '', comment_author_email = '', comment_author_url = '', comment_author_IP = '' WHERE {$where}"
    );
    clean_comment_cache(array_map('intval', $ids));
    return $done !== false;
}
