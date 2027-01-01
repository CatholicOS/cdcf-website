<?php
/**
 * REST handlers for comments on articles.
 *
 *   GET    /cdcf/v1/article-comments/{post}     the conversation; public
 *   POST   /cdcf/v1/article-comments/{post}     write a comment, or an answer
 *   POST   /cdcf/v1/comments/{id}/moderation    approve, reject or spam
 *   DELETE /cdcf/v1/comments/{id}               one's own, or as a moderator
 *   PUT    /cdcf/v1/me/public-name              for an account named by its email address
 *
 * {post} is any version of an article: they share one conversation. Each change
 * answers with the whole of it. The rules are in includes/comments/comments.php,
 * and request fields are sanitized by the args blocks in functions.php.
 */

defined('ABSPATH') || exit;

/** The conversation as the caller sees it, with what they may do. */
function cdcf_comments_answer(int $original_id, int $status = 200, array $more = []): WP_REST_Response {
    $user_id  = get_current_user_id();
    $open     = cdcf_comments_open($original_id);
    $response = new WP_REST_Response([
        // After a deletion the article itself may no longer be public.
        'comments'    => cdcf_may_read_conversation($user_id, $original_id) ? cdcf_conversation($original_id, $user_id) : [],
        'open'        => $open,
        'can'         => ['write' => $open && $user_id > 0, 'moderate' => cdcf_can_moderate_comments($user_id, $original_id)],
        'name_needed' => $user_id > 0 && cdcf_public_name($user_id) === '',
        'waiting_max' => CDCF_COMMENT_WAITING_MAX,
    ] + $more, $status);
    // It differs by person.
    $response->header('Cache-Control', 'private, no-store');
    return $response;
}

function cdcf_comments_no_article(): WP_Error {
    return new WP_Error('article_not_found', 'There is no such article.', ['status' => 404]);
}

function cdcf_rest_comments_get(WP_REST_Request $request) {
    $original_id = cdcf_commented_article((int) $request['post']);
    return $original_id > 0 ? cdcf_comments_answer($original_id) : cdcf_comments_no_article();
}

function cdcf_rest_comments_add(WP_REST_Request $request) {
    $post_id     = (int) $request['post'];
    $original_id = cdcf_commented_article($post_id);
    if ($original_id <= 0) {
        return cdcf_comments_no_article();
    }
    $added = cdcf_add_comment(
        get_current_user_id(),
        $original_id,
        (string) $request['text'],
        (int) $request['reply_to'],
        (string) pll_get_post_language($post_id)
    );
    return $added instanceof WP_Error
        ? $added
        : cdcf_comments_answer($original_id, 201, ['added' => (int) $added->comment_ID]);
}

/** Do something with a comment, then answer with its conversation. */
function cdcf_comments_change(int $comment_id, callable $change) {
    // Read first: afterwards the comment may be gone.
    $original_id = (int) (get_comment($comment_id)->comment_post_ID ?? 0);
    $done        = $change(get_current_user_id(), $comment_id);
    return $done instanceof WP_Error ? $done : cdcf_comments_answer($original_id);
}

function cdcf_rest_comments_moderate(WP_REST_Request $request) {
    $action = (string) $request['action'];
    return cdcf_comments_change(
        (int) $request['id'],
        static fn(int $user_id, int $id) => cdcf_moderate_comment($user_id, $id, $action)
    );
}

function cdcf_rest_comments_delete(WP_REST_Request $request) {
    return cdcf_comments_change((int) $request['id'], 'cdcf_remove_comment');
}

function cdcf_rest_public_name(WP_REST_Request $request) {
    $name = cdcf_set_public_name(get_current_user_id(), (string) $request['name']);
    return $name instanceof WP_Error ? $name : new WP_REST_Response(['name' => $name]);
}
