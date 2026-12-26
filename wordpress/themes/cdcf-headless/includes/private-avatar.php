<?php

/**
 * Keeps the avatar of a website sign-in account from the public.
 *
 * A Gravatar address is a hash of the email address, against which a guess can
 * be checked. Once someone has a published article, REST and GraphQL show
 * their avatar to everyone. People with a website sign-in account never chose
 * a public WordPress profile, and their picture comes from their bio instead.
 */

defined('ABSPATH') || exit;

/**
 * An empty address means no avatar: GraphQL answers null, REST empty strings.
 *
 * @param array<string,mixed> $args
 * @param mixed               $who A user, user id, email address or comment.
 * @return array<string,mixed>
 */
function cdcf_withhold_avatar(array $args, $who): array {
    if (current_user_can('list_users')) {
        return $args;
    }
    if (is_numeric($who)) {
        $who = get_userdata((int) $who);
    } elseif (is_string($who)) {
        $who = get_user_by('email', $who);
    }
    // Website sign-in makes the login from the email address. Writing a comment
    // makes nobody's picture public.
    if (is_object($who) && (isset($who->comment_ID) || str_contains((string) ($who->user_login ?? ''), '@'))) {
        $args['url'] = '';
    }
    return $args;
}
