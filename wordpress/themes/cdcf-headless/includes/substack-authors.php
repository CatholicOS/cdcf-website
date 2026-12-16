<?php

/**
 * The public list of people who write on the Foundation's Substack.
 *
 * WPGraphQL hides users with no published posts, which someone who only
 * writes on Substack is. Rather than make their whole user record public,
 * this list carries the fields an author page needs. It leaves out the login,
 * nickname and nicename: for accounts created by website sign-in they are, or
 * are made from, the person's email address. The avatar is left out too: its
 * address is a hash of the email, which a guess can be checked against.
 */

defined('ABSPATH') || exit;

/**
 * Every user with a Substack handle, by user ID.
 *
 * @return list<array<string,int|string|null>>
 */
function cdcf_substack_authors(): array {
    $users = get_users([
        // Nested, because WordPress ignores an empty top-level `meta_value`,
        // and ACF stores '' when a profile is saved without a handle.
        'meta_query' => [['key' => 'substack_handle', 'value' => '', 'compare' => '!=']],
        'orderby'    => 'ID',
    ]);

    $authors = [];
    foreach ($users as $user) {
        $name   = trim((string) $user->display_name);
        $handle = (string) get_user_meta($user->ID, 'substack_handle', true);
        // An account made without a name shows its email address or login.
        $private = str_contains($name, '@') || strcasecmp($name, (string) $user->user_login) === 0;
        if ($handle === '' || $name === '' || $private) {
            continue;
        }
        $bio       = function_exists('get_field')
            ? get_field('author_team_member', "user_{$user->ID}", false)
            : [];
        $authors[] = [
            'databaseId'   => (int) $user->ID,
            'handle'       => $handle,
            'name'         => $name,
            'firstName'    => $user->first_name ?: null,
            'lastName'     => $user->last_name ?: null,
            'description'  => $user->description ?: null,
            'url'          => $user->user_url ?: null,
            'teamMemberId' => is_array($bio) ? (absint($bio[0] ?? 0) ?: null) : null,
        ];
    }
    return $authors;
}

/** Action for `graphql_register_types`. */
function cdcf_register_substack_authors(): void {
    register_graphql_object_type('SubstackAuthor', [
        'description' => 'Someone who writes on the Foundation\'s Substack: public details only',
        'fields'      => [
            'databaseId'   => ['type' => 'Int', 'description' => 'WordPress user ID'],
            'handle'       => ['type' => 'String', 'description' => 'Substack handle, without the @'],
            'name'         => ['type' => 'String', 'description' => 'Display name'],
            'firstName'    => ['type' => 'String', 'description' => 'First name'],
            'lastName'     => ['type' => 'String', 'description' => 'Last name'],
            'description'  => ['type' => 'String', 'description' => 'Biographical info'],
            'url'          => ['type' => 'String', 'description' => 'Website'],
            'teamMemberId' => ['type' => 'Int', 'description' => 'ID of the linked team member bio'],
        ],
    ]);
    register_graphql_field('RootQuery', 'substackAuthors', [
        'type'        => ['list_of' => 'SubstackAuthor'],
        'description' => 'Everyone with a Substack handle',
        'resolve'     => 'cdcf_substack_authors',
    ]);
}
