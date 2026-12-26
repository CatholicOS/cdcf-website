<?php
/**
 * CDCF Headless Theme — functions.php
 *
 * Registers CPTs, ACF field groups, Polylang config,
 * CORS for GraphQL, and preview URL hooks.
 */

// ─── OPcache Invalidation Endpoint ──────────────────────────────────
//
// POST /wp-json/cdcf/v1/flush-opcache (Application Password auth)
// Invalidates OPcache for this file so new CPT registrations take effect
// after deploy without waiting for the OPcache TTL.
//
// Handler body lives in includes/handlers/flush-opcache.php so it can
// be unit-tested in isolation (Brain Monkey + Mockery). The CDCF_FUNCTIONS_FILE
// constant captures the runtime path to this file so the extracted
// handler can pass it to opcache_invalidate().

if (!defined('CDCF_FUNCTIONS_FILE')) {
    define('CDCF_FUNCTIONS_FILE', __FILE__);
}

require_once __DIR__ . '/includes/handlers/flush-opcache.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/flush-opcache', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_flush_opcache',
        'permission_callback' => function () {
            return current_user_can('manage_options');
        },
    ]);
});

// ─── SVG Upload Support ─────────────────────────────────────────────

add_filter('upload_mimes', function (array $mimes): array {
    $mimes['svg']  = 'image/svg+xml';
    $mimes['svgz'] = 'image/svg+xml';
    return $mimes;
});

add_filter('wp_check_filetype_and_ext', function ($data, $file, $filename, $mimes) {
    $ext = pathinfo($filename, PATHINFO_EXTENSION);
    if ($ext === 'svg' || $ext === 'svgz') {
        $data['type'] = 'image/svg+xml';
        $data['ext']  = $ext;
    }
    return $data;
}, 10, 4);

// ─── SMTP Mail Configuration ────────────────────────────────────────
//
// Sends all wp_mail() through an authenticated SMTP server instead of
// PHP's mail(). Define these constants in wp-config.php:
//
//   define('SMTP_HOST', 'mail.catholicdigitalcommons.org');
//   define('SMTP_PORT', 465);
//   define('SMTP_SECURE', 'ssl');          // 'ssl' for 465, 'tls' for 587
//   define('SMTP_USER', 'webmaster@catholicdigitalcommons.org');
//   define('SMTP_PASS', '...');
//   define('SMTP_FROM', 'webmaster@catholicdigitalcommons.org');
//   define('SMTP_FROM_NAME', 'Catholic Digital Commons Foundation');

add_action('phpmailer_init', function (PHPMailer\PHPMailer\PHPMailer $phpmailer) {
    if (!defined('SMTP_HOST') || !SMTP_HOST) {
        return; // No SMTP configured — fall back to PHP mail().
    }

    $phpmailer->isSMTP();
    $phpmailer->Host       = SMTP_HOST;
    $phpmailer->Port       = defined('SMTP_PORT') ? (int) SMTP_PORT : 465;
    $phpmailer->SMTPSecure = defined('SMTP_SECURE') ? SMTP_SECURE : 'ssl';
    $phpmailer->SMTPAuth   = true;
    $phpmailer->Username   = defined('SMTP_USER') ? SMTP_USER : '';
    $phpmailer->Password   = defined('SMTP_PASS') ? SMTP_PASS : '';
});

add_filter('wp_mail_from', function (string $from): string {
    if (defined('SMTP_FROM') && SMTP_FROM) {
        return SMTP_FROM;
    }
    return $from;
});

add_filter('wp_mail_from_name', function (string $name): string {
    if (defined('SMTP_FROM_NAME') && SMTP_FROM_NAME) {
        return SMTP_FROM_NAME;
    }
    return $name;
});

// ─── Custom Post Types ───────────────────────────────────────────────

add_action('init', function () {
    // Project
    register_post_type('project', [
        'labels' => [
            'name'          => __('Projects', 'cdcf-headless'),
            'singular_name' => __('Project', 'cdcf-headless'),
            'menu_name'     => __('CDCF Projects', 'cdcf-headless'),
            'all_items'     => __('CDCF Projects', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'project',
        'graphql_plural_name' => 'projects',
        'supports'     => ['title', 'editor', 'thumbnail', 'excerpt', 'custom-fields'],
        'menu_icon'    => 'dashicons-portfolio',
        'show_in_menu' => 'cdcf-projects',
        'has_archive'  => false,
        'rewrite'      => ['slug' => 'projects'],
    ]);

    // Team Member
    register_post_type('team_member', [
        'labels' => [
            'name'          => __('Team Members', 'cdcf-headless'),
            'singular_name' => __('Team Member', 'cdcf-headless'),
            'add_new'       => __('Add New Team Member', 'cdcf-headless'),
            'add_new_item'  => __('Add New Team Member', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'teamMember',
        'graphql_plural_name' => 'teamMembers',
        'supports'     => ['title', 'editor', 'thumbnail', 'custom-fields'],
        'menu_icon'    => 'dashicons-groups',
        'has_archive'  => false,
    ]);

    // Sponsor
    register_post_type('sponsor', [
        'labels' => [
            'name'          => __('Sponsors', 'cdcf-headless'),
            'singular_name' => __('Sponsor', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'sponsor',
        'graphql_plural_name' => 'sponsors',
        'supports'     => ['title', 'thumbnail', 'custom-fields', 'page-attributes'],
        'menu_icon'    => 'dashicons-star-filled',
        'has_archive'  => false,
    ]);

    // Partner: an organization that supports the mission in ways other than
    // donations (collaboration, services, outreach). Shown on the homepage
    // under the sponsors.
    register_post_type('partner', [
        'labels' => [
            'name'          => __('Partners', 'cdcf-headless'),
            'singular_name' => __('Partner', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'partner',
        'graphql_plural_name' => 'partners',
        'supports'     => ['title', 'thumbnail', 'custom-fields', 'page-attributes'],
        'menu_icon'    => 'dashicons-networking',
        'has_archive'  => false,
    ]);

    // Community Channel
    register_post_type('community_channel', [
        'labels' => [
            'name'          => __('Community Channels', 'cdcf-headless'),
            'singular_name' => __('Community Channel', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'communityChannel',
        'graphql_plural_name' => 'communityChannels',
        'supports'     => ['title', 'custom-fields'],
        'menu_icon'    => 'dashicons-networking',
        'show_in_menu' => 'cdcf-community',
        'has_archive'  => false,
    ]);

    // Local Group
    register_post_type('local_group', [
        'labels' => [
            'name'          => __('Local Groups', 'cdcf-headless'),
            'singular_name' => __('Local Group', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'localGroup',
        'graphql_plural_name' => 'localGroups',
        'supports'     => ['title', 'custom-fields'],
        'menu_icon'    => 'dashicons-location',
        'show_in_menu' => 'cdcf-community',
        'has_archive'  => false,
    ]);

    // Academic Collaboration
    register_post_type('acad_collab', [
        'labels' => [
            'name'          => __('Academic Collaborations', 'cdcf-headless'),
            'singular_name' => __('Academic Collaboration', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'academicCollaboration',
        'graphql_plural_name' => 'academicCollaborations',
        'supports'     => ['title', 'editor', 'thumbnail', 'custom-fields'],
        'menu_icon'    => 'dashicons-welcome-learn-more',
        'show_in_menu' => 'cdcf-community',
        'has_archive'  => false,
        // Align the permalink base with the Next.js route
        // (/academic-collaborations/<slug>) so the headless "View" link, built
        // from the registered rewrite slug, points at the live frontend.
        'rewrite'      => ['slug' => 'academic-collaborations'],
    ]);

    // Community Project
    register_post_type('community_project', [
        'labels' => [
            'name'          => __('Community Projects', 'cdcf-headless'),
            'singular_name' => __('Community Project', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'communityProject',
        'graphql_plural_name' => 'communityProjects',
        'supports'     => ['title', 'editor', 'thumbnail', 'excerpt', 'custom-fields'],
        'menu_icon'    => 'dashicons-portfolio',
        'show_in_menu' => 'cdcf-projects',
        'has_archive'  => false,
    ]);

    // Stat Item
    register_post_type('stat_item', [
        'labels' => [
            'name'          => __('Stat Items', 'cdcf-headless'),
            'singular_name' => __('Stat Item', 'cdcf-headless'),
        ],
        'public'       => true,
        'show_in_rest'  => true,
        'show_in_graphql' => true,
        'graphql_single_name' => 'statItem',
        'graphql_plural_name' => 'statItems',
        'supports'     => ['title', 'custom-fields'],
        'menu_icon'    => 'dashicons-chart-bar',
        'has_archive'  => false,
    ]);

    // Project Tag taxonomy (shared by project and community_project)
    register_taxonomy('project_tag', ['project', 'community_project'], [
        'labels' => [
            'name'          => __('Project Tags', 'cdcf-headless'),
            'singular_name' => __('Project Tag', 'cdcf-headless'),
        ],
        'public'              => true,
        'show_in_rest'        => true,
        'show_in_graphql'     => true,
        'graphql_single_name' => 'projectTag',
        'graphql_plural_name' => 'projectTags',
        'hierarchical'        => false,
    ]);
});

// ─── Admin sidebar grouping: Projects + Community parents ───────────
//
// The "Projects" parent groups the project + community_project CPTs;
// "Community" groups community_channel, local_group, and acad_collab.
// Each CPT's show_in_menu points at one of the parent slugs below.
// Clicking a parent redirects to its first child's list screen.

add_action('admin_menu', function () {
    $projects_hook = add_menu_page(
        __('Projects', 'cdcf-headless'),
        __('Projects', 'cdcf-headless'),
        'edit_posts',
        'cdcf-projects',
        '__return_null',
        'dashicons-portfolio',
        25
    );
    $community_hook = add_menu_page(
        __('Community', 'cdcf-headless'),
        __('Community', 'cdcf-headless'),
        'edit_posts',
        'cdcf-community',
        '__return_null',
        'dashicons-networking',
        26
    );

    add_action("load-{$projects_hook}", function () {
        wp_safe_redirect(admin_url('edit.php?post_type=project'));
        exit;
    });
    add_action("load-{$community_hook}", function () {
        wp_safe_redirect(admin_url('edit.php?post_type=community_channel'));
        exit;
    });
}, 9);

// Remove the auto-injected duplicate first submenu item that mirrors
// each parent (WP adds one labeled with the parent's menu_title at
// render time). Run late so it executes after CPT submenus register.
add_action('admin_menu', function () {
    remove_submenu_page('cdcf-projects', 'cdcf-projects');
    remove_submenu_page('cdcf-community', 'cdcf-community');
}, 999);

// ─── Team Members: council submenus (Board / Ecclesial / Technical) ─
//
// Hook bodies live in includes/admin/team-member-council.php so they
// can be unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/admin/team-member-council.php';

add_action('admin_menu', 'cdcf_register_team_member_council_submenus', 11);
add_action('pre_get_posts', 'cdcf_filter_team_member_council_query');
add_filter('submenu_file', 'cdcf_highlight_team_member_council_submenu');

// ─── Polylang: seed each admin's language filter to the default lang ─
//
// Hook body lives in includes/admin/polylang-default-seed.php so it can
// be unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/admin/polylang-default-seed.php';

add_action('admin_init', 'cdcf_seed_polylang_default_language');

// ─── Register ACF fields as REST-writable post meta ─────────────────

require_once __DIR__ . '/includes/acf-rest-meta.php';

// Priority 20 so it runs after the field groups are registered.
add_action('acf/init', 'cdcf_register_acf_rest_meta', 20);

// ─── REST endpoint for ACF relationship fields ──────────────────────
//
// ACF relationship fields store serialized arrays in post meta and
// cannot be written through the standard WP REST API. This custom
// endpoint allows reading and updating relationship fields via REST.
//
// GET  /wp-json/cdcf/v1/relationship?post_id=5&field=technical_council
// POST /wp-json/cdcf/v1/relationship  { post_id: 5, field: "technical_council", value: [255, 256] }
//
// Handler bodies live in includes/handlers/relationship.php so they
// can be unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/handlers/relationship.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/relationship', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_get_relationship',
            'permission_callback' => 'cdcf_relationship_permission_check',
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'],
                'field'   => ['required' => true, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            ],
        ],
        [
            'methods'             => 'POST',
            'callback'            => 'cdcf_rest_update_relationship',
            'permission_callback' => 'cdcf_relationship_permission_check',
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'],
                'field'   => ['required' => true, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
                'value'   => ['required' => true, 'type' => 'array'],
            ],
        ],
    ]);
});

// ─── REST endpoint for linking Polylang translations ─────────────────
//
// Links existing posts as Polylang translations of each other.
//
// POST /wp-json/cdcf/v1/link-translations (Application Password auth)
// Body: { "translations": { "en": 544, "it": 546, "es": 547, ... } }

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/link-translations', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_link_translations',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'args' => [
            'translations' => [
                'required'          => true,
                'type'              => 'object',
                'sanitize_callback' => 'cdcf_sanitize_translations_map',
            ],
        ],
    ]);
});

require_once __DIR__ . '/includes/handlers/link-translations.php';

// ─── REST endpoint for atomically linking term translations ──────────
//
// Term equivalent of /link-translations. Polylang's term-side
// language + group helpers are PHP-only; this is the thin wrapper.
//
// POST /wp-json/cdcf/v1/link-term-translations (Application Password auth)
// Body: { "taxonomy": "project_tag", "translations": { "en": 169, "it": 231, ... } }

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/link-term-translations', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_link_term_translations',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'args' => [
            'taxonomy'     => [
                'required'          => true,
                'type'              => 'string',
                'sanitize_callback' => 'sanitize_key',
            ],
            'translations' => [
                'required'          => true,
                'type'              => 'object',
                'sanitize_callback' => 'cdcf_sanitize_translations_map',
            ],
        ],
    ]);
});

require_once __DIR__ . '/includes/handlers/link-term-translations.php';

// ─── REST endpoint for updating project status across translations ───
//
// Sets the project_status ACF field on a project and all its Polylang
// translations in a single call.
//
// POST /wp-json/cdcf/v1/project-status (Application Password auth)
// Body: { "post_id": 123, "status": "incubating" }

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/project-status', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_update_project_status',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'args' => [
            'post_id' => ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'],
            'status'  => ['required' => true, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
        ],
    ]);
});

require_once __DIR__ . '/includes/handlers/project-status.php';

// ─── REST endpoint for creating a team member with translations ──────
//
// Creates an English team_member post, translates it to all configured
// languages via OpenAI, and appends each translation to the correct
// language version of the About page's relationship field (council).
//
// POST /wp-json/cdcf/v1/team-member (Application Password auth)
//
// Handler body lives in includes/handlers/team-member.php so it can
// be unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/handlers/team-member.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/team-member', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_create_team_member',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'args' => [
            'title'              => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'content'            => ['required' => true,  'type' => 'string'],
            'member_title'       => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'member_role'        => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'member_linkedin_url' => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'member_github_url'  => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'council'            => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'featured_image_id'  => ['required' => false, 'type' => 'integer', 'sanitize_callback' => 'absint', 'default' => 0],
            'collab_post_id'     => ['required' => false, 'type' => 'integer', 'sanitize_callback' => 'absint', 'default' => 0],
        ],
    ]);
});

// ─── REST endpoint for provisioning a low-privilege WordPress user ───
//
// Creates an author / contributor / subscriber user with a server-generated
// password and sends the standard set-password email. Unlike every other
// cdcf/v1 endpoint (editor baseline), this one gates on the custom
// `cdcf_create_limited_users` capability and hard-codes a role allowlist —
// see includes/handlers/create-user.php and includes/admin/limited-user-
// provisioning.php for the security rationale. Native `create_users` is
// never granted, so core POST /wp/v2/users stays 403 for the bot.
//
// POST /wp-json/cdcf/v1/create-user (Application Password auth)

require_once __DIR__ . '/includes/handlers/create-user.php';
require_once __DIR__ . '/includes/admin/limited-user-provisioning.php';

// Capability guard for the `author_team_member` ACF user field. The
// `group_author_profile` field group below is located with
// `user_form == all`, which ACF renders on profile.php — a user's OWN
// profile — and ACF saves user field groups from $_POST['acf'] with no
// capability check. Since that link is the sole ownership signal for
// /cdcf/v1/my-team-member, an unguarded field lets any subscriber claim
// anyone's bio. prepare_field hides the control; pre_update_value is what
// actually refuses the write, including a hand-crafted POST that carries
// the field key without it ever having been rendered.
require_once __DIR__ . '/includes/admin/author-profile-guard.php';
add_filter('acf/prepare_field/key=field_author_team_member', 'cdcf_guard_author_team_member_field');
// Bare filter, not the /key= variation: ACF registers key variations for
// acf/update_value but not for acf/pre_update_value, so a suffixed filter
// would silently never fire. The guard discriminates on the field key.
add_filter('acf/pre_update_value', 'cdcf_guard_author_team_member_update', 10, 4);

// The Substack handle on the same profile form, for administrators only,
// and the public list of authors made from it.
require_once __DIR__ . '/includes/admin/substack-handle.php';
require_once __DIR__ . '/includes/substack-authors.php';
require_once __DIR__ . '/includes/private-avatar.php';
add_filter('pre_get_avatar_data', 'cdcf_withhold_avatar', 10, 2);

// Comments are written on the website only.
require_once __DIR__ . '/includes/comments/lockdown.php';
require_once __DIR__ . '/includes/comments/comments.php';
add_action('transition_comment_status', 'cdcf_comment_trust_on_transition', 10, 3);
add_action('transition_comment_status', 'cdcf_comment_note_decision', 10, 3);
require_once __DIR__ . '/includes/comments/notices.php';
add_action('transition_comment_status', 'cdcf_comment_on_transition', 20, 3);
require_once __DIR__ . '/includes/handlers/comments.php';
add_action('rest_api_init', function () {
    $id = ['required' => true, 'type' => 'integer', 'minimum' => 1, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'];
    register_rest_route('cdcf/v1', '/article-comments/(?P<post>\d+)', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_comments_get',
            'permission_callback' => '__return_true',
            'args'                => ['post' => $id],
        ],
        [
            'methods'             => 'POST',
            'callback'            => 'cdcf_rest_comments_add',
            'permission_callback' => 'is_user_logged_in',
            'args'                => [
                'post'     => $id,
                'text'     => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'cdcf_sanitize_comment_text', 'validate_callback' => 'rest_validate_request_arg'],
                'reply_to' => ['type' => 'integer', 'default' => 0, 'minimum' => 0, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'],
            ],
        ],
    ]);
    register_rest_route('cdcf/v1', '/comments/(?P<id>\d+)/moderation', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_comments_moderate',
        'permission_callback' => 'is_user_logged_in',
        'args'                => [
            'id'     => $id,
            'action' => ['required' => true, 'type' => 'string', 'enum' => ['approve', 'reject', 'spam'], 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg'],
        ],
    ]);
    register_rest_route('cdcf/v1', '/comments/(?P<id>\d+)', [
        'methods'             => 'DELETE',
        'callback'            => 'cdcf_rest_comments_delete',
        'permission_callback' => 'is_user_logged_in',
        'args'                => ['id' => $id],
    ]);
    register_rest_route('cdcf/v1', '/me/public-name', [
        'methods'             => 'PUT',
        'callback'            => 'cdcf_rest_public_name',
        'permission_callback' => 'is_user_logged_in',
        'args'                => ['name' => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'validate_callback' => 'rest_validate_request_arg']],
    ]);
});
add_action('admin_init', 'cdcf_erase_old_comments', 20);
add_action('cdcf_daily', 'cdcf_erase_old_comments');
add_action('deleted_user', 'cdcf_anonymise_comments');
add_filter('pre_comment_approved', 'cdcf_refuse_wp_comment', PHP_INT_MAX);
add_filter('wp_update_comment_data', 'cdcf_guard_comment_change', PHP_INT_MAX);
add_filter('graphql_excluded_mutations', 'cdcf_exclude_comment_mutations');
add_filter('rest_pre_dispatch', 'cdcf_guard_comment_routes', 10, 3);
add_filter('graphql_data_is_private', 'cdcf_hide_graphql_comment', 10, 2);
add_filter('graphql_connection_should_execute', 'cdcf_run_comment_connection', 10, 2);
add_action('template_redirect', 'cdcf_close_comment_feeds', 0);
add_filter('pings_open', '__return_false', PHP_INT_MAX);
add_filter('xmlrpc_methods', 'cdcf_remove_comment_methods');
add_filter('wp_headers', 'cdcf_remove_pingback_header');
// WordPress's own emails about comments.
add_filter('notify_post_author', '__return_false', PHP_INT_MAX);
add_filter('notify_moderator', '__return_false', PHP_INT_MAX);

add_filter('acf/prepare_field/key=field_substack_handle', 'cdcf_guard_substack_handle_field');
add_filter('acf/pre_update_value', 'cdcf_guard_substack_handle_update', 10, 4);
add_filter('acf/validate_value/key=field_substack_handle', 'cdcf_validate_substack_handle', 10, 4);
add_filter('acf/update_value/key=field_substack_handle', 'cdcf_save_substack_handle');
add_action('graphql_register_types', 'cdcf_register_substack_authors');

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/create-user', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_create_user',
        'permission_callback' => function () {
            return current_user_can('cdcf_create_limited_users');
        },
        'args' => [
            'username'     => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_user'],
            'email'        => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
            'role'         => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_key'],
            'display_name' => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'first_name'   => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'last_name'    => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            // Optional: link the new author to their team_member bio card in
            // one call (best-effort — see cdcf_rest_create_user). 0 = no link.
            'team_member_id' => ['required' => false, 'type' => 'integer', 'sanitize_callback' => 'absint', 'default' => 0],
        ],
    ]);
});

// Grant the custom cap from the per-user meta flag, and expose the
// admin-only toggle that sets it (handlers in includes/admin/).
add_filter('user_has_cap', 'cdcf_grant_limited_user_provisioning', 10, 4);
add_action('edit_user_profile', 'cdcf_render_limited_user_provisioning_field');
add_action('edit_user_profile_update', 'cdcf_save_limited_user_provisioning_field');

// ─── REST endpoint for linking an author to their team_member bio card ─
//
// Writes the `author_team_member` ACF relationship on the USER object so
// author pages reuse the team_member's translated bio/photo/role/socials.
// This needs a dedicated endpoint: /relationship is post-only, and ACF
// 6.x free doesn't expose user-located field groups via the core REST
// `acf` property (a PUT is silently dropped). See the handler file.
// Gated on the same author-provisioning capability as create-user.
//
// POST /wp-json/cdcf/v1/author-team-member (Application Password auth)

require_once __DIR__ . '/includes/handlers/author-team-member.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/author-team-member', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_link_author_team_member',
        'permission_callback' => function () {
            return current_user_can('cdcf_create_limited_users');
        },
        'args' => [
            'user_id'        => ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'],
            // 0 clears the link; a positive id must reference a team_member post.
            'team_member_id' => ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'],
        ],
    ]);
});

// ─── REST endpoint for creating a community channel with translations ─
//
// Creates an English community_channel post, translates it to all configured
// languages via OpenAI, and appends each translation to the correct
// language version of the Community page's channels relationship field.
//
// POST /wp-json/cdcf/v1/community-channel (Application Password auth)
//
// Handler body lives in includes/handlers/community-channel.php so it can
// be unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/handlers/community-channel.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/community-channel', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_create_community_channel',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'args' => [
            'title'               => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'channel_description' => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_textarea_field'],
            'channel_url'         => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'esc_url_raw'],
            'channel_icon'        => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
        ],
    ]);
});

// ─── REST endpoint for creating a local group with translations ──────
//
// Creates an English local_group post, translates it to all configured
// languages via OpenAI, and appends each translation to the correct
// language version of the Community page's local_groups relationship field.
//
// POST /wp-json/cdcf/v1/local-group (Application Password auth)
//
// Handler body lives in includes/handlers/local-group.php so it can be
// unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/handlers/local-group.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/local-group', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_create_local_group',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'args' => [
            'title'             => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'group_description' => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_textarea_field'],
            'group_url'         => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'esc_url_raw'],
            'group_location'    => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
        ],
    ]);
});

// ─── REST endpoint for creating an academic collaboration with translations ──
//
// Creates an English academic_collaboration post, translates it to all
// configured languages via OpenAI, and appends each translation to the
// correct language version of the Community page's academic_collaborations
// relationship field.
//
// POST /wp-json/cdcf/v1/academic-collaboration (Application Password auth)
//
// Handler body lives in includes/handlers/academic-collaboration.php so it
// can be unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/handlers/academic-collaboration.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/academic-collaboration', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_create_academic_collaboration',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'args' => [
            'title'              => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'collab_description' => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_textarea_field'],
            'collab_university'  => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'collab_department'  => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'collab_location'    => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'collab_website_url' => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'featured_image_id'  => ['required' => false, 'type' => 'integer', 'sanitize_callback' => 'absint', 'default' => 0],
        ],
    ]);
});

// ─── Update Disposable Domains List ─────────────────────────────────
//
// POST /wp-json/cdcf/v1/update-disposable-domains (Application Password auth)
// Downloads the latest disposable email domain blocklist from the
// disposable-email-domains community list on GitHub and writes it to
// the theme directory.
//
// Handler body lives in includes/handlers/update-disposable-domains.php
// so it can be unit-tested in isolation (Brain Monkey + Mockery). The
// target file path is read from the CDCF_DISPOSABLE_DOMAINS_FILE
// constant so tests can redirect writes to a tmp path via the test
// bootstrap.

if (!defined('CDCF_DISPOSABLE_DOMAINS_FILE')) {
    define('CDCF_DISPOSABLE_DOMAINS_FILE', __DIR__ . '/disposable-domains.txt');
}

require_once __DIR__ . '/includes/handlers/update-disposable-domains.php';

// Spam-protection helpers (cdcf_check_ip_rbl, cdcf_is_disposable_email,
// cdcf_is_spam_content) used by every public-submission endpoint below.
// Required here — after CDCF_DISPOSABLE_DOMAINS_FILE is defined — so
// the disposable-domain lookup can read the blocklist file path.
require_once __DIR__ . '/includes/sanitizers.php';
require_once __DIR__ . '/includes/security.php';
require_once __DIR__ . '/includes/client-ip.php';

// Footnote/fragment-anchor protection helper, applied at every wp_kses_post
// content sink below so colon-bearing anchors (#fn:…/#fnref:…) survive KSES.
require_once __DIR__ . '/includes/fragment-anchors.php';

// Zitadel bearer-token authenticator. Lets the Next.js frontend authenticate
// WP REST writes for the team-member bio self-edit flow without an
// Application Password round-trip. Priority 20 keeps it AFTER core's cookie
// and Application Password resolvers, so existing auth paths are untouched.
require_once __DIR__ . '/includes/auth/zitadel-bearer.php';
add_filter('determine_current_user', 'cdcf_zitadel_bearer_authenticate', 20);

// Bio self-edit endpoints — discovery + per-language edit. Authorization
// piggybacks on the author_team_member ACF link an admin sets via the
// /cdcf/v1/author-team-member endpoint; the bearer authenticator above
// resolves the WP user from the Zitadel access token.
require_once __DIR__ . '/includes/handlers/my-team-member.php';
require_once __DIR__ . '/includes/handlers/my-articles.php';
require_once __DIR__ . '/includes/handlers/my-events.php';

add_action('rest_api_init', function () {
    $article_id = ['required' => true, 'type' => 'integer', 'minimum' => 1, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'];
    $article_save = [
        'id'         => $article_id,
        'version'    => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'validate_callback' => 'rest_validate_request_arg'],
        'title'      => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'validate_callback' => 'rest_validate_request_arg'],
        'content'    => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'wp_kses_post', 'validate_callback' => 'rest_validate_request_arg'],
        'excerpt'    => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field', 'validate_callback' => 'rest_validate_request_arg'],
        'cover_id'   => ['required' => true, 'type' => 'integer', 'minimum' => 0, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'],
        'action'     => ['type' => 'string', 'default' => 'save', 'enum' => CDCF_MY_ARTICLE_ACTIONS, 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg'],
        'publish_at' => ['type' => 'string', 'default' => '', 'sanitize_callback' => 'sanitize_text_field', 'validate_callback' => 'rest_validate_request_arg'],
        'translate'  => ['type' => 'boolean', 'default' => false, 'sanitize_callback' => 'rest_sanitize_boolean', 'validate_callback' => 'rest_validate_request_arg'],
        'lossless'   => ['type' => 'boolean', 'default' => false, 'sanitize_callback' => 'rest_sanitize_boolean', 'validate_callback' => 'rest_validate_request_arg'],
    ];
    register_rest_route('cdcf/v1', '/my-articles', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_my_articles_list',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => ['page' => ['type' => 'integer', 'default' => 1, 'minimum' => 1, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg']],
        ],
        [
            'methods'             => 'POST',
            'callback'            => 'cdcf_rest_my_articles_create',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => ['lang' => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg']],
        ],
    ]);
    register_rest_route('cdcf/v1', '/my-articles/(?P<id>\d+)', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_my_articles_get',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => ['id' => $article_id],
        ],
        [
            'methods'             => 'PATCH',
            'callback'            => 'cdcf_rest_my_articles_update',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => $article_save,
        ],
        [
            'methods'             => 'DELETE',
            'callback'            => 'cdcf_rest_my_articles_delete',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => [
                'id'      => $article_id,
                'version' => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'validate_callback' => 'rest_validate_request_arg'],
            ],
        ],
    ]);
    register_rest_route('cdcf/v1', '/my-articles/(?P<id>\d+)/images', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_my_articles_image',
        'permission_callback' => 'cdcf_my_articles_permission',
        'args'                => [
            'id'  => $article_id,
            'alt' => ['type' => 'string', 'default' => '', 'sanitize_callback' => 'sanitize_text_field', 'validate_callback' => 'rest_validate_request_arg'],
        ],
    ]);
    // The same for events, which bring their details along.
    register_rest_route('cdcf/v1', '/my-events', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_my_events_list',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => [
                'page'  => ['type' => 'integer', 'default' => 1, 'minimum' => 1, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'],
                'scope' => ['type' => 'string', 'default' => 'mine', 'enum' => ['mine', 'all'], 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg'],
            ],
        ],
        [
            'methods'             => 'POST',
            'callback'            => 'cdcf_rest_my_events_create',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => ['lang' => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg']],
        ],
    ]);
    register_rest_route('cdcf/v1', '/my-events/options', [
        'methods'             => 'GET',
        'callback'            => 'cdcf_rest_my_events_options',
        'permission_callback' => 'cdcf_my_articles_permission',
        'args'                => ['lang' => ['type' => 'string', 'default' => 'en', 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg']],
    ]);
    register_rest_route('cdcf/v1', '/my-events/(?P<id>\d+)', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_my_events_get',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => ['id' => $article_id],
        ],
        [
            'methods'             => 'PATCH',
            'callback'            => 'cdcf_rest_my_events_update',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => $article_save + [
                'change'  => ['type' => 'string', 'default' => '', 'enum' => ['', 'correction', 'rescheduled'], 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg'],
                'details' => ['required' => true, 'type' => 'object', 'sanitize_callback' => 'cdcf_sanitize_event_details', 'validate_callback' => 'rest_validate_request_arg'],
            ],
        ],
        [
            'methods'             => 'DELETE',
            'callback'            => 'cdcf_rest_my_events_delete',
            'permission_callback' => 'cdcf_my_articles_permission',
            'args'                => [
                'id'      => $article_id,
                'version' => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'validate_callback' => 'rest_validate_request_arg'],
            ],
        ],
    ]);
    register_rest_route('cdcf/v1', '/my-events/(?P<id>\d+)/images', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_my_events_image',
        'permission_callback' => 'cdcf_my_articles_permission',
        'args'                => [
            'id'  => $article_id,
            'alt' => ['type' => 'string', 'default' => '', 'sanitize_callback' => 'sanitize_text_field', 'validate_callback' => 'rest_validate_request_arg'],
        ],
    ]);
    register_rest_route('cdcf/v1', '/my-team-member', [
        'methods'             => 'GET',
        'callback'            => 'cdcf_rest_get_my_team_member',
        'permission_callback' => 'cdcf_rest_my_team_member_permission',
    ]);
    // GET reads + PATCH edits use the same ownership invariant (the
    // `author_team_member` link must point at SOME post in the Polylang
    // group containing {lang}'s post). Registering both methods on the
    // same path keeps URL contract + permission_callback consistent;
    // each method has its own args declaration so body sanitization
    // stays per-verb.
    register_rest_route('cdcf/v1', '/my-team-member/(?P<lang>[a-z]{2})', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_get_my_team_member_lang',
            'permission_callback' => 'cdcf_rest_my_team_member_permission',
            'args' => [
                'lang' => [
                    'required'          => true,
                    'type'              => 'string',
                    'sanitize_callback' => 'sanitize_key',
                    'validate_callback' => static fn($v): bool => is_string($v) && (bool) preg_match('/^[a-z]{2}$/', $v),
                ],
            ],
        ],
        [
            'methods'             => 'PATCH',
            'callback'            => 'cdcf_rest_update_my_team_member',
            'permission_callback' => 'cdcf_rest_my_team_member_permission',
            'args' => [
                // The URL regex already constrains lang to two lowercase
                // letters; declaring it here adds sanitize/validate parity
                // with the other args (per AGENTS.md "Sanitization
                // convention") and gives a typed entry the handler reads
                // via $request['lang'].
                'lang' => [
                    'required'          => true,
                    'type'              => 'string',
                    'sanitize_callback' => 'sanitize_key',
                    'validate_callback' => static fn($v): bool => is_string($v) && (bool) preg_match('/^[a-z]{2}$/', $v),
                ],
                // Hostname allowlists for the social URLs are enforced in
                // the handler body (esc_url_raw can't constrain hostnames).
                // Empty string is allowed throughout: it clears the field.
                'content'             => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'wp_kses_post'],
                'member_title'        => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
                'member_linkedin_url' => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw'],
                'member_github_url'   => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw'],
                'translate'           => ['required' => false, 'type' => 'boolean', 'default' => true, 'sanitize_callback' => 'rest_sanitize_boolean'],
            ],
        ],
    ]);
});

// Council review of submitted projects — storage, membership, endpoints.
// See docs/superpowers/specs/2026-10-15-project-review-design.md.
require_once __DIR__ . '/includes/review/schema.php';
require_once __DIR__ . '/includes/review/membership.php';
require_once __DIR__ . '/includes/review/referral.php';
require_once __DIR__ . '/includes/review/repository.php';
require_once __DIR__ . '/includes/review/events.php';
require_once __DIR__ . '/includes/review/inbox.php';
require_once __DIR__ . '/includes/review/submitter-token.php';
require_once __DIR__ . '/includes/review/email-strings.php';
require_once __DIR__ . '/includes/review/mailer.php';
require_once __DIR__ . '/includes/review/member-email-strings.php';
require_once __DIR__ . '/includes/review/member-emails.php';
require_once __DIR__ . '/includes/review/decision.php';
require_once __DIR__ . '/includes/review/attachments.php';
require_once __DIR__ . '/includes/handlers/review.php';
require_once __DIR__ . '/includes/activity/notifications.php';
require_once __DIR__ . '/includes/account-deletion.php';
require_once __DIR__ . '/includes/activity/publish.php';
add_action('cdcf_translation_status_changed', 'cdcf_activity_on_status_changed', 10, 2);
require_once __DIR__ . '/includes/activity/progress.php';
// Recorded before the queue plugin queues the job, and undone when no queue
// takes it (includes/activity/progress.php).
add_action('cdcf_translation_enqueuing', 'cdcf_activity_on_enqueued', 10, 3);
add_action('cdcf_translation_enqueue_failed', 'cdcf_activity_on_enqueue_failed', 10, 3);
require_once __DIR__ . '/includes/activity/rounds.php';
add_action('cdcf_translation_status_changed', 'cdcf_translation_round_on_status_changed', 20, 2);
add_action('cdcf_translation_gave_up', 'cdcf_translation_round_on_gave_up', 10, 2);
require_once __DIR__ . '/includes/activity/history.php';
require_once __DIR__ . '/includes/handlers/activity.php';
// The queue's other jobs on the activity channel (soderlind/redis-queue
// 2.0.1 job lifecycle actions; see includes/handlers/activity.php).
add_action('redis_queue_job_enqueued', 'cdcf_activity_on_job_enqueued', 10, 2);
add_action('redis_queue_job_dequeued', 'cdcf_activity_on_job_dequeued', 10, 1);
add_action('redis_queue_job_completed', 'cdcf_activity_on_job_completed', 10, 2);
add_action('redis_queue_job_retried', 'cdcf_activity_on_job_retried', 10, 4);
add_action('redis_queue_job_permanently_failed', 'cdcf_activity_on_job_permanently_failed', 10, 2);
require_once __DIR__ . '/includes/handlers/notifications.php';
require_once __DIR__ . '/includes/notices/reader-language.php';
require_once __DIR__ . '/includes/notices/preferences.php';
require_once __DIR__ . '/includes/notices/new-article.php';
require_once __DIR__ . '/includes/scheduled-publish.php';
// Composer runtime dependencies (minishlink/web-push), when installed.
// A broken vendor/ must never take the CMS down: push just stays off.
if (is_readable(__DIR__ . '/vendor/autoload.php')) {
    try {
        require_once __DIR__ . '/vendor/autoload.php';
    } catch (\Throwable $e) {
        error_log('[cdcf-push] vendor autoload unavailable');
    }
}
require_once __DIR__ . '/includes/push/subscriptions.php';
require_once __DIR__ . '/includes/push/strings.php';
require_once __DIR__ . '/includes/push/send.php';
add_action('cdcf_notification_written', 'cdcf_push_send_notices', 10, 4);
require_once __DIR__ . '/includes/notices/notice-emails.php';
add_action('cdcf_notification_written', 'cdcf_notice_send_emails', 20, 4);
require_once __DIR__ . '/includes/handlers/push.php';
require_once __DIR__ . '/includes/admin/review-access.php';
// The queued email job needs the redis-queue plugin's base class, which
// is loaded (plugins load before the theme) only when that plugin is
// active; without it, review emails are sent inline.
if (class_exists('Soderlind\\RedisQueue\\Jobs\\Abstract_Base_Job')) {
    require_once __DIR__ . '/includes/job-attempts.php';
    require_once __DIR__ . '/includes/review/email-job.php';
    add_filter('redis_queue_create_job', 'cdcf_review_create_email_job', 10, 3);
    require_once __DIR__ . '/includes/notices/notice-job.php';
    add_filter('redis_queue_create_job', 'cdcf_notice_create_job', 10, 3);
    require_once __DIR__ . '/includes/scheduled-publish-job.php';
    add_filter('redis_queue_create_job', 'cdcf_publish_create_job', 10, 3);
}
add_action('init', 'cdcf_new_article_maybe_upgrade');
add_action('transition_post_status', 'cdcf_new_article_on_publish', 20, 3);
add_action('transition_post_status', 'cdcf_schedule_publish_job', 20, 3);
add_action('transition_post_status', 'cdcf_translate_on_publish', 30, 3);
add_action('transition_post_status', 'cdcf_remember_public_article', 10, 3);
add_filter('wp_unique_post_slug', 'cdcf_event_slug', 10, 5);
add_filter('graphql_pre_resolve_field', 'cdcf_hide_unpublished_event_version', 10, 7);
add_filter('wp_insert_post_empty_content', 'cdcf_allow_empty_draft', 10, 2);

add_action('cdcf_review_event_recorded', 'cdcf_review_email_members_on_event', 10, 6);
add_action('init', 'cdcf_notifications_maybe_upgrade');
add_action('admin_init', 'cdcf_review_maybe_upgrade');
add_action('rest_api_init', 'cdcf_review_maybe_upgrade', 5);
add_action('admin_init', 'cdcf_push_maybe_upgrade');
add_action('admin_init', 'cdcf_remove_account_orphans', 20);
add_action('cdcf_daily', 'cdcf_remove_account_orphans');
add_action('deleted_user', 'cdcf_delete_account_data');
add_action('rest_api_init', 'cdcf_push_maybe_upgrade', 5);
add_action('acf/save_post', 'cdcf_review_flush_on_about_save', 20);
add_action('added_post_meta', 'cdcf_review_flush_on_post_meta', 10, 3);
add_action('updated_post_meta', 'cdcf_review_flush_on_post_meta', 10, 3);
add_action('deleted_post_meta', 'cdcf_review_flush_on_post_meta', 10, 3);
add_action('transition_post_status', 'cdcf_review_flush_on_status_change', 10, 3);
add_action('added_user_meta', 'cdcf_review_flush_on_user_meta', 10, 3);
add_action('updated_user_meta', 'cdcf_review_flush_on_user_meta', 10, 3);
add_action('deleted_user_meta', 'cdcf_review_flush_on_user_meta', 10, 3);
add_action('transition_post_status', 'cdcf_review_admin_override_on_publish', 15, 3);
add_action('admin_notices', 'cdcf_review_edit_screen_notice');
add_action('admin_menu', 'cdcf_review_access_admin_menu', 20);
add_filter('rest_pre_serve_request', 'cdcf_review_serve_attachment', 10, 3);

add_action('rest_api_init', function () {
    $args = cdcf_review_route_args();
    $routes = [
        '/review/me'                             => ['GET', 'cdcf_rest_review_me', 'cdcf_rest_review_permission_signed_in'],
        '/review/inbox'                           => ['GET', 'cdcf_rest_review_inbox', 'cdcf_rest_review_permission_view'],
        '/review/inbox/count'                     => ['GET', 'cdcf_rest_review_inbox_count', 'cdcf_rest_review_permission_view'],
        '/review/inbox/read'                      => ['POST', 'cdcf_rest_review_inbox_read', 'cdcf_rest_review_permission_view'],
        '/review/inbox/remove'                    => ['POST', 'cdcf_rest_review_inbox_remove', 'cdcf_rest_review_permission_view'],
        '/review/projects'                       => ['GET', 'cdcf_rest_review_list_projects', 'cdcf_rest_review_permission_view'],
        '/review/projects/(?P<id>\d+)'           => ['GET', 'cdcf_rest_review_get_project', 'cdcf_rest_review_permission_view'],
        '/review/projects/(?P<id>\d+)/my-review' => ['PUT', 'cdcf_rest_review_put_my_review', 'cdcf_rest_review_permission_vote'],
        '/review/projects/(?P<id>\d+)/entries'   => ['POST', 'cdcf_rest_review_post_entry', 'cdcf_rest_review_permission_discuss'],
        '/review/projects/(?P<id>\d+)/question'  => ['POST', 'cdcf_rest_review_post_question', 'cdcf_rest_review_permission_discuss'],
        '/review/projects/(?P<id>\d+)/decision'  => ['POST', 'cdcf_rest_review_post_decision', 'cdcf_rest_review_permission_decide'],
        '/review/entries/(?P<id>\d+)'            => ['PATCH', 'cdcf_rest_review_patch_entry', 'cdcf_rest_review_permission_discuss'],
        '/review/entries/(?P<id>\d+)/attachments' => ['POST', 'cdcf_rest_review_post_attachment', 'cdcf_rest_review_permission_discuss'],
        '/review/attachments/(?P<id>\d+)'         => ['GET', 'cdcf_rest_review_get_attachment', 'cdcf_rest_review_permission_view'],
    ];
    foreach ($routes as $route => [$method, $callback, $permission]) {
        register_rest_route('cdcf/v1', $route, [
            'methods'             => $method,
            'callback'            => $callback,
            'permission_callback' => $permission,
            'args'                => $args[$route],
        ]);
    }
});

add_action('rest_api_init', function () {
    $signed_in = 'cdcf_rest_notifications_permission';
    register_rest_route('cdcf/v1', '/notifications', [
        'methods'             => 'GET',
        'callback'            => 'cdcf_rest_notifications_list',
        'permission_callback' => $signed_in,
        'args'                => [
            'unread' => ['required' => false, 'type' => 'boolean', 'default' => false, 'sanitize_callback' => 'rest_sanitize_boolean'],
            'page'   => ['required' => false, 'type' => 'integer', 'minimum' => 1, 'default' => 1, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'],
        ],
    ]);
    register_rest_route('cdcf/v1', '/notifications/count', [
        'methods'             => 'GET',
        'callback'            => 'cdcf_rest_notifications_count',
        'permission_callback' => $signed_in,
    ]);
    register_rest_route('cdcf/v1', '/notifications/read', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_notifications_read',
        'permission_callback' => $signed_in,
        'args'                => [
            'ids' => ['required' => false, 'type' => 'array', 'items' => ['type' => 'integer'], 'maxItems' => 200, 'default' => [], 'sanitize_callback' => 'cdcf_review_sanitize_id_list', 'validate_callback' => 'rest_validate_request_arg'],
            'all' => ['required' => false, 'type' => 'boolean', 'default' => false, 'sanitize_callback' => 'rest_sanitize_boolean'],
        ],
    ]);
    register_rest_route('cdcf/v1', '/notifications/remove', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_notifications_remove',
        'permission_callback' => $signed_in,
        'args'                => [
            'ids' => ['required' => true, 'type' => 'array', 'items' => ['type' => 'integer'], 'maxItems' => 200, 'sanitize_callback' => 'cdcf_review_sanitize_id_list', 'validate_callback' => 'rest_validate_request_arg'],
        ],
    ]);
    register_rest_route('cdcf/v1', '/me/reader-language', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_reader_language_get',
            'permission_callback' => $signed_in,
        ],
        [
            'methods'             => 'PUT',
            'callback'            => 'cdcf_rest_reader_language_put',
            'permission_callback' => $signed_in,
            'args'                => [
                'lang'   => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_key'],
                'chosen' => ['required' => false, 'type' => 'boolean', 'default' => false, 'sanitize_callback' => 'rest_sanitize_boolean'],
                'follow' => ['required' => false, 'type' => 'boolean', 'default' => false, 'sanitize_callback' => 'rest_sanitize_boolean'],
            ],
        ],
    ]);
    register_rest_route('cdcf/v1', '/me/notification-settings', [
        [
            'methods'             => 'GET',
            'callback'            => 'cdcf_rest_notification_settings_get',
            'permission_callback' => $signed_in,
        ],
        [
            'methods'             => 'PUT',
            'callback'            => 'cdcf_rest_notification_settings_put',
            'permission_callback' => $signed_in,
            'args'                => [
                'settings' => ['required' => true, 'type' => 'object', 'sanitize_callback' => 'cdcf_sanitize_notification_settings', 'validate_callback' => 'rest_validate_request_arg'],
            ],
        ],
    ]);
});

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/activity', [
        'methods'             => 'GET',
        'callback'            => 'cdcf_rest_activity',
        'permission_callback' => 'cdcf_rest_activity_permission',
    ]);
    register_rest_route('cdcf/v1', '/activity/retry', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_activity_retry',
        'permission_callback' => 'cdcf_rest_activity_retry_permission',
        'args'                => [
            'post_id'     => ['required' => true, 'type' => 'integer', 'minimum' => 1, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'],
            // The original the language was shown under; optional for callers
            // that name the target alone.
            'original_id' => ['type' => 'integer', 'minimum' => 1, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'],
        ],
    ]);
    register_rest_route('cdcf/v1', '/activity/history', [
        'methods'             => 'GET',
        'callback'            => 'cdcf_rest_activity_history',
        'permission_callback' => 'cdcf_rest_activity_history_permission',
        'args'                => [
            'type'   => ['type' => 'string', 'default' => '', 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg'],
            'status' => ['type' => 'string', 'enum' => ['completed', 'failed'], 'sanitize_callback' => 'sanitize_key', 'validate_callback' => 'rest_validate_request_arg'],
            'page'   => ['type' => 'integer', 'minimum' => 1, 'default' => 1, 'sanitize_callback' => 'absint', 'validate_callback' => 'rest_validate_request_arg'],
        ],
    ]);
});

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/push/key', [
        'methods'             => 'GET',
        'callback'            => 'cdcf_rest_push_key',
        'permission_callback' => '__return_true',
    ]);
    register_rest_route('cdcf/v1', '/push/subscriptions', [
        [
            'methods'             => 'POST',
            'callback'            => 'cdcf_rest_push_subscribe',
            'permission_callback' => 'cdcf_rest_review_permission_signed_in',
            'args'                => [
                'endpoint' => ['type' => 'string', 'required' => true, 'sanitize_callback' => 'esc_url_raw'],
                'p256dh'   => ['type' => 'string', 'required' => true, 'sanitize_callback' => 'sanitize_text_field'],
                'auth'     => ['type' => 'string', 'required' => true, 'sanitize_callback' => 'sanitize_text_field'],
                'lang'     => ['type' => 'string', 'sanitize_callback' => 'sanitize_key'],
            ],
        ],
        [
            'methods'             => 'DELETE',
            'callback'            => 'cdcf_rest_push_unsubscribe',
            'permission_callback' => 'cdcf_rest_review_permission_signed_in',
            'args'                => [
                'endpoint' => ['type' => 'string', 'required' => true, 'sanitize_callback' => 'esc_url_raw'],
            ],
        ],
    ]);
});

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/update-disposable-domains', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_update_disposable_domains',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
    ]);
});

// ─── Public Referral Endpoint ────────────────────────────────────────
//
// Allows visitors to submit a local group referral for admin review.
// Creates a pending local_group post and sends an admin notification email.
//
// POST /wp-json/cdcf/v1/refer-local-group (public — no auth required)
//
// Handler bodies live in includes/handlers/ so they can be
// unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/handlers/refer-local-group.php';
require_once __DIR__ . '/includes/handlers/send-verification-code.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/refer-local-group', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_refer_local_group',
        'permission_callback' => '__return_true',
        'args' => [
            'group_name'        => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'description'       => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field'],
            'url'               => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'esc_url_raw'],
            'location'          => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'language'          => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'submitter_name'    => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'submitter_email'   => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
            'verification_code' => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
        ],
    ]);

    register_rest_route('cdcf/v1', '/refer-local-group/send-code', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_send_verification_code',
        'permission_callback' => '__return_true',
        'args' => [
            'group_name'      => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'description'     => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field'],
            'url'             => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'esc_url_raw'],
            'location'        => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'submitter_name'  => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'submitter_email' => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
            'honeypot'        => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'elapsed_ms'      => ['required' => false, 'type' => 'number', 'default' => 0],
        ],
    ]);
});

// Spam-protection helpers (cdcf_check_ip_rbl, cdcf_is_disposable_email,
// cdcf_is_spam_content) live in includes/security.php, required above.

// cdcf_rest_send_verification_code() lives in includes/handlers/send-verification-code.php

// cdcf_rest_refer_local_group() lives in includes/handlers/refer-local-group.php

// ─── Public Community Project Referral Endpoint ──────────────────────
//
// Allows visitors to refer a community project for admin review.
// Creates a pending community_project post and sends an admin notification email.
//
// POST /wp-json/cdcf/v1/refer-community-project (public — no auth required)
//
// Handler body lives in includes/handlers/refer-community-project.php.
// The shared /send-code handler was already required above for
// /refer-local-group; no second require needed here.

require_once __DIR__ . '/includes/handlers/refer-community-project.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/refer-community-project', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_refer_community_project',
        'permission_callback' => '__return_true',
        'args' => [
            'project_name'      => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'description'       => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field'],
            'category'          => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'project_url'       => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'github_url'        => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'tags'              => ['required' => false, 'type' => 'array',  'default' => []],
            'language'          => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'submitter_name'    => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'submitter_email'   => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
            'verification_code' => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
        ],
    ]);

    register_rest_route('cdcf/v1', '/refer-community-project/send-code', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_send_verification_code',
        'permission_callback' => '__return_true',
        'args' => [
            'project_name'    => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'description'     => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field'],
            'category'        => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'project_url'     => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'github_url'      => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'tags'            => ['required' => false, 'type' => 'array',  'default' => []],
            'submitter_name'  => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'submitter_email' => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
            'honeypot'        => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'elapsed_ms'      => ['required' => false, 'type' => 'number', 'default' => 0],
        ],
    ]);
});

// cdcf_rest_refer_community_project() lives in includes/handlers/refer-community-project.php

// ─── Public Project Submission Endpoint ───────────────────────────────
//
// Allows visitors to submit an open-source project for admin review.
// Creates a pending project post and sends an admin notification email.
//
// POST /wp-json/cdcf/v1/submit-project (public — no auth required)
//
// Handler bodies live in includes/handlers/. /submit-project/send-code
// has its own helper (separate IP-rate-limit transient prefix) — see
// the docblock in submit-project-send-code.php.

require_once __DIR__ . '/includes/handlers/submit-project.php';
require_once __DIR__ . '/includes/handlers/submit-project-send-code.php';

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/submit-project', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_submit_project',
        'permission_callback' => '__return_true',
        'args' => [
            'project_name'      => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'category'          => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'description'       => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field'],
            'url'               => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'repo_urls'         => ['required' => false, 'type' => 'array',  'default' => []],
            'tags'              => ['required' => false, 'type' => 'array',  'default' => []],
            'language'          => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'submitter_name'    => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'submitter_email'   => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
            'verification_code' => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
        ],
    ]);

    register_rest_route('cdcf/v1', '/submit-project/send-code', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_submit_project_send_code',
        'permission_callback' => '__return_true',
        'args' => [
            'project_name'    => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'category'        => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'description'     => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field'],
            'url'             => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => ''],
            'repo_urls'       => ['required' => false, 'type' => 'array',  'default' => []],
            'tags'            => ['required' => false, 'type' => 'array',  'default' => []],
            'submitter_name'  => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'submitter_email' => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
            'honeypot'        => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'elapsed_ms'      => ['required' => false, 'type' => 'number', 'default' => 0],
        ],
    ]);
});

// POST /wp-json/cdcf/v1/donation-acknowledgment, /donation-portal-link and
// /donation-cancellation (edit_posts + signature — called server-to-server
// by Next.js). Handler bodies live in includes/handlers/donation-*.php.
require_once __DIR__ . '/includes/handlers/donation-acknowledgment.php';
require_once __DIR__ . '/includes/handlers/donation-portal-link.php';
require_once __DIR__ . '/includes/handlers/donation-cancellation.php';

// Offline gifts (wire transfers, checks): admin-only records that email the
// donor the same receipt as a Stripe gift. See docs/donations.md.
require_once __DIR__ . '/includes/offline-gifts.php';
add_action('init', 'cdcf_register_offline_gifts');
add_action('acf/init', 'cdcf_register_offline_gift_fields');
add_filter('pll_get_post_types', 'cdcf_offline_gift_exclude_from_polylang', 99);
add_action('acf/save_post', 'cdcf_offline_gift_after_save', 20);
add_action('admin_notices', 'cdcf_offline_gift_render_notice');
add_filter('acf/prepare_field/name=gift_send_receipt', 'cdcf_offline_gift_receipt_label');
add_action('add_meta_boxes_offline_gift', 'cdcf_offline_gift_add_meta_box');
add_filter('manage_offline_gift_posts_columns', 'cdcf_offline_gift_columns');
add_action('manage_offline_gift_posts_custom_column', 'cdcf_offline_gift_column', 10, 2);
add_filter('post_row_actions', 'cdcf_offline_gift_row_actions', 10, 2);
add_filter('bulk_actions-edit-offline_gift', 'cdcf_offline_gift_bulk_actions');

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/donation-acknowledgment', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_donation_acknowledgment',
        'permission_callback' => 'cdcf_donation_permission_check',
        'args' => [
            'event_id'      => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'livemode'      => ['required' => true,  'type' => 'boolean'],
            'email'         => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_email'],
            'donor_name'    => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'amount_cents'  => ['required' => true,  'type' => 'integer', 'sanitize_callback' => 'absint'],
            'currency'      => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => 'usd'],
            'frequency'     => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'locale'        => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => 'en'],
            'project_title' => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'paid_as'       => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field', 'default' => ''],
            'occurred_at'   => ['required' => true,  'type' => 'integer', 'sanitize_callback' => 'absint'],
            'portal_url'    => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'esc_url_raw', 'default' => ''],
        ],
    ]);

    register_rest_route('cdcf/v1', '/donation-portal-link', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_donation_portal_link',
        'permission_callback' => 'cdcf_donation_permission_check',
        'args' => [
            'email'      => ['required' => true,  'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
            'locale'     => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => 'en'],
            'portal_url' => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => ''],
        ],
    ]);

    $text = ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => ''];
    $int  = ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'];
    register_rest_route('cdcf/v1', '/donation-cancellation', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_donation_cancellation',
        'permission_callback' => 'cdcf_donation_permission_check',
        'args' => [
            'event_id'         => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'livemode'         => ['required' => true, 'type' => 'boolean'],
            'kind'             => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_key'],
            'subscription_id'  => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field'],
            'email'            => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_email', 'default' => ''],
            'donor_name'       => $text,
            'locale'           => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field', 'default' => 'en'],
            'amount_cents'     => $int,
            'project_title'    => $text,
            'project_title_en' => $text,
            'started_at'       => $int,
            'ends_at'          => $int,
            'occurred_at'      => $int,
            'feedback'         => $text,
            'comment'          => ['required' => false, 'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field', 'default' => ''],
        ],
    ]);
});

// cdcf_rest_submit_project_send_code() lives in includes/handlers/submit-project-send-code.php

// cdcf_rest_submit_project() lives in includes/handlers/submit-project.php

// ─── Public submitter status endpoints (token-authenticated) ─────────
// Handler bodies live in includes/handlers/submission-status.php.
require_once __DIR__ . '/includes/handlers/submission-status.php';

add_action('rest_api_init', function () {
    $id = ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'];
    register_rest_route('cdcf/v1', '/submission-status/(?P<id>\d+)', [
        'methods' => 'GET', 'callback' => 'cdcf_rest_submission_status_get',
        'permission_callback' => '__return_true', 'args' => ['id' => $id],
    ]);
    register_rest_route('cdcf/v1', '/submission-status/(?P<id>\d+)/answer', [
        'methods' => 'POST', 'callback' => 'cdcf_rest_submission_status_answer',
        'permission_callback' => '__return_true',
        'args' => [
            'id'          => $id,
            'question_id' => $id,
            'body'        => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_textarea_field'],
        ],
    ]);
    register_rest_route('cdcf/v1', '/submission-status/resend-link', [
        'methods' => 'POST', 'callback' => 'cdcf_rest_submission_status_resend_link',
        'permission_callback' => '__return_true',
        'args' => [
            'project_id' => $id,
            'email'      => ['required' => true, 'type' => 'string', 'sanitize_callback' => 'sanitize_email'],
        ],
    ]);
});

// ─── ACF Field Groups (registered programmatically) ──────────────────

add_action('acf/init', function () {
    if (!function_exists('acf_add_local_field_group')) {
        return;
    }

    // ── Hero Fields (shared — all page templates) ──

    acf_add_local_field_group([
        'key'      => 'group_hero',
        'title'    => 'Hero Section',
        'fields'   => [
            [
                'key'     => 'field_hero_bg_style',
                'label'   => 'Background Style',
                'name'    => 'hero_bg_style',
                'type'    => 'select',
                'choices' => [
                    'gradient' => 'Navy Gradient',
                    'image'    => 'Background Image',
                    'solid'    => 'Solid Color',
                ],
                'default_value' => 'gradient',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'     => 'field_hero_bg_color',
                'label'   => 'Background Color',
                'name'    => 'hero_bg_color',
                'type'    => 'color_picker',
                'default_value' => '#213463',
                'conditional_logic' => [
                    [['field' => 'field_hero_bg_style', 'operator' => '==', 'value' => 'solid']],
                ],
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'     => 'field_hero_show_logo',
                'label'   => 'Show Logo',
                'name'    => 'hero_show_logo',
                'type'    => 'true_false',
                'default_value' => 1,
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'     => 'field_hero_alignment',
                'label'   => 'Alignment',
                'name'    => 'hero_alignment',
                'type'    => 'select',
                'choices' => [
                    'left'   => 'Left',
                    'center' => 'Center',
                    'right'  => 'Right',
                ],
                'default_value' => 'center',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_hero_tagline',
                'label' => 'Tagline',
                'name'  => 'hero_tagline',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_hero_subtitle',
                'label' => 'Subtitle',
                'name'  => 'hero_subtitle',
                'type'  => 'wysiwyg',
                'media_upload' => 0,
                'tabs'  => 'all',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'     => 'field_hero_background_image',
                'label'   => 'Background Image',
                'name'    => 'hero_background_image',
                'type'    => 'image',
                'return_format' => 'array',
                'conditional_logic' => [
                    [['field' => 'field_hero_bg_style', 'operator' => '==', 'value' => 'image']],
                ],
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_hero_primary_btn_label',
                'label' => 'Primary Button Label',
                'name'  => 'hero_primary_btn_label',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_hero_primary_btn_url',
                'label' => 'Primary Button URL',
                'name'  => 'hero_primary_btn_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_hero_secondary_btn_label',
                'label' => 'Secondary Button Label',
                'name'  => 'hero_secondary_btn_label',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_hero_secondary_btn_url',
                'label' => 'Secondary Button URL',
                'name'  => 'hero_secondary_btn_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'default']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/home.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/about.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/projects.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/community.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/blog.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/contact.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/donate.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'hero',
        'graphql_types' => ['Page'],
        'position' => 'normal',
        'menu_order' => 0,
    ]);

    // ── CTA Fields (shared — templates that use a CTA) ──

    acf_add_local_field_group([
        'key'      => 'group_cta',
        'title'    => 'Call to Action Section',
        'fields'   => [
            [
                'key'     => 'field_cta_style',
                'label'   => 'CTA Style',
                'name'    => 'cta_style',
                'type'    => 'select',
                'choices' => [
                    'banner' => 'Full-width Banner',
                    'card'   => 'Card',
                    'inline' => 'Inline',
                ],
                'default_value' => 'banner',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_cta_heading',
                'label' => 'CTA Heading',
                'name'  => 'cta_heading',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_cta_description',
                'label' => 'CTA Description',
                'name'  => 'cta_description',
                'type'  => 'wysiwyg',
                'media_upload' => 0,
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_cta_primary_btn_label',
                'label' => 'Primary Button Label',
                'name'  => 'cta_primary_btn_label',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_cta_primary_btn_url',
                'label' => 'Primary Button URL',
                'name'  => 'cta_primary_btn_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_cta_secondary_btn_label',
                'label' => 'Secondary Button Label',
                'name'  => 'cta_secondary_btn_label',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_cta_secondary_btn_url',
                'label' => 'Secondary Button URL',
                'name'  => 'cta_secondary_btn_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'default']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/home.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/about.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/projects.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/community.php']],
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/contact.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'cta',
        'graphql_types' => ['Page'],
        'position' => 'normal',
        'menu_order' => 90,
    ]);

    // ── Project CPT Fields ──

    acf_add_local_field_group([
        'key'   => 'group_project',
        'title' => 'Project Details',
        'fields' => [
            [
                'key'     => 'field_project_status',
                'label'   => 'Status',
                'name'    => 'project_status',
                'type'    => 'select',
                'choices' => [
                    'incubating' => 'Incubating',
                    'active'     => 'Active',
                    'archived'   => 'Archived',
                ],
                'default_value' => 'incubating',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_project_repo_url',
                'label' => 'Repository URL',
                'name'  => 'project_repo_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_project_url',
                'label' => 'Project Website URL',
                'name'  => 'project_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_project_license',
                'label' => 'License',
                'name'  => 'project_license',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_project_category',
                'label' => 'Category',
                'name'  => 'project_category',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_project_leads',
                'label' => 'Project Leads',
                'name'  => 'project_leads',
                'type'  => 'relationship',
                'post_type' => ['team_member'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'           => 'field_project_accepts_donations',
                'label'         => 'Accepts Donations',
                'name'          => 'project_accepts_donations',
                'type'          => 'true_false',
                'instructions'  => 'Show this project in the donation page designation picker. Designation is a stated donor preference, not a restricted fund.',
                'default_value' => 0,
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'project']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'projectFields',
    ]);

    // ── Team Member CPT Fields ──

    acf_add_local_field_group([
        'key'   => 'group_team_member',
        'title' => 'Team Member Details',
        'fields' => [
            [
                'key'   => 'field_member_role',
                'label' => 'Role (unused)',
                'name'  => 'member_role',
                'type'  => 'text',
                'instructions' => 'Currently not displayed anywhere on the site. Leave empty. (Use the Title field for the line shown under the name.)',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_member_title',
                'label' => 'Title',
                'name'  => 'member_title',
                'type'  => 'text',
                'instructions' => 'Subheader shown directly under the name on the bio card (and as the subtitle on the author page) — the person\'s position or affiliation, e.g. "Foundation President" or "Professor of Theology, University of Notre Dame". Not an honorific prefix ("Dr.", "Rev.").',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_member_linkedin_url',
                'label' => 'LinkedIn URL',
                'name'  => 'member_linkedin_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_member_github_url',
                'label' => 'GitHub URL',
                'name'  => 'member_github_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'team_member']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'teamMemberFields',
    ]);

    // ── Author Profile (User) Fields ──
    // Links a WordPress user (an article author) to their Team Member entry so
    // author pages reuse the team_member's translated bio (its content), photo
    // (featured image), role, and social links across all locales. Optional —
    // authors without a link fall back to core user fields (display name,
    // Biographical Info, Gravatar).
    acf_add_local_field_group([
        'key'   => 'group_author_profile',
        'title' => 'Author Profile',
        'fields' => [
            [
                'key'          => 'field_author_team_member',
                'label'        => 'Team Member Profile',
                'name'         => 'author_team_member',
                'type'         => 'relationship',
                'instructions' => 'Optional. Link this author to their Team Member entry to show a translated bio, photo, role, and social links on their author page.',
                'post_type'    => ['team_member'],
                'max'          => 1,
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'          => 'field_substack_handle',
                'label'        => 'Substack handle',
                'name'         => 'substack_handle',
                'type'         => 'text',
                'instructions' => 'The name after @ on this person\'s Substack profile. Their Substack articles then appear on their author page, which becomes public. Their display name must be their real name, not their login or email address.',
                'show_in_graphql' => false,
                'show_in_rest' => false,
            ],
        ],
        'location' => [
            [['param' => 'user_form', 'operator' => '==', 'value' => 'all']],
        ],
        // NOTE: ACF 6.x (free) does NOT expose user-located field groups via
        // the core REST `acf` property regardless of show_in_rest, so this
        // field stays GraphQL-only. To set author_team_member programmatically
        // use POST /cdcf/v1/author-team-member (update_field on "user_{id}").
        'show_in_graphql' => true,
        'graphql_field_name' => 'authorProfile',
        'graphql_types' => ['User'],
    ]);

    // ── Sponsor CPT Fields ──

    acf_add_local_field_group([
        'key'   => 'group_sponsor',
        'title' => 'Sponsor Details',
        'fields' => [
            [
                'key'     => 'field_sponsor_tier',
                'label'   => 'Tier',
                'name'    => 'sponsor_tier',
                'type'    => 'select',
                'choices' => [
                    'platinum' => 'Platinum',
                    'gold'     => 'Gold',
                    'silver'   => 'Silver',
                    'bronze'   => 'Bronze',
                ],
                'default_value' => 'silver',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_sponsor_url',
                'label' => 'Website URL',
                'name'  => 'sponsor_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'sponsor']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'sponsorFields',
    ]);

    acf_add_local_field_group([
        'key'   => 'group_partner',
        'title' => 'Partner Details',
        'fields' => [
            [
                'key'   => 'field_partner_url',
                'label' => 'Website URL',
                'name'  => 'partner_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'partner']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'partnerFields',
    ]);

    // ── Community Channel CPT Fields ──

    acf_add_local_field_group([
        'key'   => 'group_community_channel',
        'title' => 'Channel Details',
        'fields' => [
            [
                'key'   => 'field_channel_icon',
                'label' => 'Icon (emoji)',
                'name'  => 'channel_icon',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_channel_url',
                'label' => 'Channel URL',
                'name'  => 'channel_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_channel_description',
                'label' => 'Description',
                'name'  => 'channel_description',
                'type'  => 'textarea',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'community_channel']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'channelFields',
    ]);

    // ── Local Group CPT Fields ──

    acf_add_local_field_group([
        'key'   => 'group_local_group',
        'title' => 'Local Group Details',
        'fields' => [
            [
                'key'   => 'field_group_location',
                'label' => 'Location (city/region)',
                'name'  => 'group_location',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_group_url',
                'label' => 'Group URL',
                'name'  => 'group_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_group_description',
                'label' => 'Description',
                'name'  => 'group_description',
                'type'  => 'textarea',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'local_group']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'localGroupFields',
    ]);

    // ── Academic Collaboration CPT Fields ──

    acf_add_local_field_group([
        'key'   => 'group_academic_collaboration',
        'title' => 'Collaboration Details',
        'fields' => [
            [
                'key'   => 'field_collab_university',
                'label' => 'University',
                'name'  => 'collab_university',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_collab_department',
                'label' => 'Department',
                'name'  => 'collab_department',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_collab_description',
                'label' => 'Description',
                'name'  => 'collab_description',
                'type'  => 'textarea',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_collab_location',
                'label' => 'Location',
                'name'  => 'collab_location',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_collab_website_url',
                'label' => 'Website URL',
                'name'  => 'collab_website_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_collab_projects',
                'label' => 'Related Projects',
                'name'  => 'collab_projects',
                'type'  => 'relationship',
                'post_type' => ['project'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_collab_governance',
                'label' => 'Governance Contacts',
                'name'  => 'collab_governance',
                'type'  => 'relationship',
                'post_type' => ['team_member'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'acad_collab']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'collaborationFields',
    ]);

    // ── Community Project CPT Fields ──

    acf_add_local_field_group([
        'key'   => 'group_community_project',
        'title' => 'Community Project Details',
        'fields' => [
            [
                'key'   => 'field_community_project_category',
                'label' => 'Category',
                'name'  => 'project_category',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_community_project_url',
                'label' => 'Project URL',
                'name'  => 'project_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_community_project_github_url',
                'label' => 'GitHub URL',
                'name'  => 'project_github_url',
                'type'  => 'url',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'community_project']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'communityProjectFields',
    ]);

    // ── Stat Item CPT Fields ──

    acf_add_local_field_group([
        'key'   => 'group_stat_item',
        'title' => 'Stat Details',
        'fields' => [
            [
                'key'   => 'field_stat_icon',
                'label' => 'Icon (emoji)',
                'name'  => 'stat_icon',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_stat_number',
                'label' => 'Number',
                'name'  => 'stat_number',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_stat_label',
                'label' => 'Label',
                'name'  => 'stat_label',
                'type'  => 'text',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'stat_item']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'statFields',
    ]);

    // ── Home Page Specific Fields ──

    acf_add_local_field_group([
        'key'   => 'group_home',
        'title' => 'Home Page Sections',
        'fields' => [
            [
                'key'   => 'field_home_featured_projects',
                'label' => 'Featured Projects',
                'name'  => 'featured_projects',
                'type'  => 'relationship',
                'post_type' => ['project'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_home_stats',
                'label' => 'Stats',
                'name'  => 'stats',
                'type'  => 'relationship',
                'post_type' => ['stat_item'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'     => 'field_home_stats_bg',
                'label'   => 'Stats Background',
                'name'    => 'stats_bg_color',
                'type'    => 'select',
                'choices' => [
                    'navy'  => 'Navy',
                    'white' => 'White',
                ],
                'default_value' => 'navy',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/home.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'homeFields',
        'graphql_types' => ['Page'],
        'menu_order' => 10,
    ]);

    // ── About Page Specific Fields ──

    acf_add_local_field_group([
        'key'   => 'group_about',
        'title' => 'About Page Sections',
        'fields' => [
            [
                'key'   => 'field_about_team_members',
                'label' => 'Board of Directors',
                'name'  => 'team_members',
                'type'  => 'relationship',
                'post_type' => ['team_member'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_about_ecclesial_council',
                'label' => 'Ecclesial Advisory Council',
                'name'  => 'ecclesial_council',
                'type'  => 'relationship',
                'post_type' => ['team_member'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_about_technical_council',
                'label' => 'Technical Advisory Council',
                'name'  => 'technical_council',
                'type'  => 'relationship',
                'post_type' => ['team_member'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'     => 'field_about_governance_columns',
                'label'   => 'Team Grid Columns',
                'name'    => 'governance_columns',
                'type'    => 'select',
                'choices' => [
                    '2' => '2 Columns',
                    '3' => '3 Columns',
                    '4' => '4 Columns',
                ],
                'default_value' => '3',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/about.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'aboutFields',
        'graphql_types' => ['Page'],
        'menu_order' => 10,
    ]);

    // ── Projects Page Specific Fields ──

    acf_add_local_field_group([
        'key'   => 'group_projects_page',
        'title' => 'Projects Page Settings',
        'fields' => [
            [
                'key'   => 'field_projects_show_filters',
                'label' => 'Show Filters',
                'name'  => 'show_filters',
                'type'  => 'true_false',
                'default_value' => 0,
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'     => 'field_projects_columns',
                'label'   => 'Grid Columns',
                'name'    => 'grid_columns',
                'type'    => 'select',
                'choices' => [
                    '2' => '2 Columns',
                    '3' => '3 Columns',
                    '4' => '4 Columns',
                ],
                'default_value' => '3',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_projects_community_projects',
                'label' => 'Community Projects',
                'name'  => 'community_projects',
                'type'  => 'relationship',
                'post_type' => ['community_project'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/projects.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'projectsPageFields',
        'graphql_types' => ['Page'],
        'menu_order' => 10,
    ]);

    // ── Community Page Specific Fields ──

    acf_add_local_field_group([
        'key'   => 'group_community_page',
        'title' => 'Community Page Sections',
        'fields' => [
            [
                'key'   => 'field_community_channels',
                'label' => 'Community Channels',
                'name'  => 'channels',
                'type'  => 'relationship',
                'post_type' => ['community_channel'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_community_local_groups',
                'label' => 'Local Groups',
                'name'  => 'local_groups',
                'type'  => 'relationship',
                'post_type' => ['local_group'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_community_academic_collaborations',
                'label' => 'Academic Collaborations',
                'name'  => 'academic_collaborations',
                'type'  => 'relationship',
                'post_type' => ['acad_collab'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_community_members',
                'label' => 'Team Members',
                'name'  => 'members',
                'type'  => 'relationship',
                'post_type' => ['team_member'],
                'return_format' => 'object',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/community.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'communityFields',
        'graphql_types' => ['Page'],
        'menu_order' => 10,
    ]);

    // ── Blog Page Specific Fields ──

    acf_add_local_field_group([
        'key'   => 'group_blog_page',
        'title' => 'Blog Page Settings',
        'fields' => [
            [
                'key'     => 'field_blog_max_posts',
                'label'   => 'Max Posts',
                'name'    => 'max_posts',
                'type'    => 'number',
                'default_value' => 6,
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/blog.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'blogFields',
        'graphql_types' => ['Page'],
        'menu_order' => 10,
    ]);

    // ── Post Settings (applies to all blog posts) ──

    acf_add_local_field_group([
        'key'   => 'group_post_settings',
        'title' => 'Post Settings',
        'fields' => [
            [
                'key'           => 'field_hide_from_blog',
                'label'         => 'Hide from Blog',
                'name'          => 'hide_from_blog',
                'type'          => 'true_false',
                'instructions'  => 'Enable this to hide the post from the blog listing. The post will still be accessible via direct link.',
                'default_value' => 0,
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'           => 'field_substack_url',
                'label'         => 'On Substack',
                'name'          => 'substack_url',
                'type'          => 'url',
                'readonly'      => 1,
                'instructions'  => 'Filled in when an article is imported from Substack. The original links there and is not listed on the blog; its translations are. To withdraw an article, set it to draft.',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'           => 'field_translated_from',
                'label'         => 'Automatically translated from',
                'name'          => 'translated_from',
                'type'          => 'select',
                'choices'       => CDCF_LOCALE_NAMES,
                'allow_null'    => 1,
                'default_value' => '',
                'instructions'  => 'Filled in by the AI translation. Readers see a note with a link to the original, and this version cannot be translated into other languages.',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'           => 'field_translation_reviewed',
                'label'         => 'Reviewed by a person',
                'name'          => 'translation_reviewed',
                'type'          => 'true_false',
                'instructions'  => 'Tick once a person has reviewed this translation: readers no longer see the note. Translating again unticks it.',
                'default_value' => 0,
                'conditional_logic' => [
                    [['field' => 'field_translated_from', 'operator' => '!=empty']],
                ],
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'post']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'postSettings',
        'graphql_types' => ['Post'],
        'menu_order' => 0,
    ]);

    // ── Automatic translation of pages: the same two fields as articles have ──

    acf_add_local_field_group([
        'key'   => 'group_page_translation',
        'title' => 'Automatic Translation',
        'fields' => [
            [
                'key'           => CDCF_PAGE_TRANSLATED_FROM_FIELD_KEY,
                'label'         => 'Automatically translated from',
                'name'          => 'translated_from',
                'type'          => 'select',
                'choices'       => CDCF_LOCALE_NAMES,
                'allow_null'    => 1,
                'default_value' => '',
                'instructions'  => 'Filled in by the AI translation. Readers of a text page see a note with a link to the original.',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'           => CDCF_PAGE_TRANSLATION_REVIEWED_FIELD_KEY,
                'label'         => 'Reviewed by a person',
                'name'          => 'translation_reviewed',
                'type'          => 'true_false',
                'instructions'  => 'Tick once a person has reviewed this translation: readers no longer see the note. Translating again unticks it.',
                'default_value' => 0,
                'conditional_logic' => [
                    [['field' => CDCF_PAGE_TRANSLATED_FROM_FIELD_KEY, 'operator' => '!=empty']],
                ],
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'page']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'pageTranslation',
        'graphql_types' => ['Page'],
        'menu_order' => 20,
    ]);

    // ── The same two fields on events, for WordPress alone ──

    acf_add_local_field_group([
        'key'   => 'group_event_translation',
        'title' => 'Automatic Translation',
        'fields' => [
            [
                'key'           => CDCF_EVENT_TRANSLATED_FROM_FIELD_KEY,
                'label'         => 'Automatically translated from',
                'name'          => 'translated_from',
                'type'          => 'select',
                'choices'       => CDCF_LOCALE_NAMES,
                'allow_null'    => 1,
                'default_value' => '',
                'instructions'  => 'Filled in by the AI translation. This version is translated from the original, and never the other way round.',
                'show_in_graphql' => false,
                'show_in_rest' => true,
            ],
            [
                'key'           => CDCF_EVENT_TRANSLATION_REVIEWED_FIELD_KEY,
                'label'         => 'Reviewed by a person',
                'name'          => 'translation_reviewed',
                'type'          => 'true_false',
                'instructions'  => 'Tick once a person has reviewed this translation. Translating again unticks it.',
                'default_value' => 0,
                'conditional_logic' => [
                    [['field' => CDCF_EVENT_TRANSLATED_FROM_FIELD_KEY, 'operator' => '!=empty']],
                ],
                'show_in_graphql' => false,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'post_type', 'operator' => '==', 'value' => 'event']],
        ],
        'show_in_graphql' => false,
        'menu_order' => 20,
    ]);

    // ── Contact Page Specific Fields ──

    acf_add_local_field_group([
        'key'   => 'group_contact_page',
        'title' => 'Contact Page Content',
        'fields' => [
            [
                'key'   => 'field_contact_body',
                'label' => 'Body Content',
                'name'  => 'contact_body',
                'type'  => 'wysiwyg',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/contact.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'contactFields',
        'graphql_types' => ['Page'],
        'menu_order' => 10,
    ]);

    // ── Donate Page Specific Fields ──

    acf_add_local_field_group([
        'key'   => 'group_donate_page',
        'title' => 'Donate Page Content',
        'fields' => [
            [
                'key'   => 'field_donate_appeal_body',
                'label' => 'Appeal Body',
                'name'  => 'donate_appeal_body',
                'type'  => 'wysiwyg',
                'instructions' => 'The main appeal copy shown above the donation form.',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_donate_preset_amounts',
                'label' => 'Preset Amounts (USD)',
                'name'  => 'donate_preset_amounts',
                'type'  => 'text',
                'instructions' => 'Comma-separated whole dollars offered as quick-pick buttons, e.g. "10,25,50,100". Values above 200 are ignored — 200 is the hard cap.',
                'default_value' => '10,25,50,100',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_donate_tax_disclaimer',
                'label' => 'Tax Disclaimer',
                'name'  => 'donate_tax_disclaimer',
                'type'  => 'wysiwyg',
                'instructions' => 'Shown beneath the form. Include the Foundation legal name and EIN.',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
            [
                'key'   => 'field_donate_thank_you_body',
                'label' => 'Thank You Body',
                'name'  => 'donate_thank_you_body',
                'type'  => 'wysiwyg',
                'instructions' => 'Shown when a donor returns from Stripe with ?status=success.',
                'show_in_graphql' => true,
                'show_in_rest' => true,
            ],
        ],
        'location' => [
            [['param' => 'page_template', 'operator' => '==', 'value' => 'templates/donate.php']],
        ],
        'show_in_graphql' => true,
        'graphql_field_name' => 'donateFields',
        'graphql_types' => ['Page'],
        'menu_order' => 10,
    ]);
});

// ─── Events ──────────────────────────────────────────────────────────
// Callbacks live in includes/events.php so they can be unit-tested.
require_once __DIR__ . '/includes/events.php';
require_once __DIR__ . '/includes/event-details.php';

add_action('init', 'cdcf_register_event_post_types');
add_action('acf/init', 'cdcf_register_event_field_groups');
add_action('admin_notices', 'cdcf_event_shared_fields_notice');
add_filter('admin_post_thumbnail_html', 'cdcf_event_thumbnail_help', 10, 2);
add_filter('acf/validate_value/name=event_end', 'cdcf_event_validate_end', 10, 3);
add_filter('acf/validate_value/name=event_country', 'cdcf_event_validate_country', 10, 3);
add_filter('rest_pre_insert_event', 'cdcf_event_rest_pre_insert', 10, 2);

// ─── Page Templates ──────────────────────────────────────────────────

// Register page templates for the headless theme
add_filter('theme_page_templates', function ($templates) {
    $templates['templates/home.php']      = 'Home';
    $templates['templates/about.php']     = 'About';
    $templates['templates/projects.php']  = 'Projects';
    $templates['templates/community.php'] = 'Community';
    $templates['templates/blog.php']      = 'Blog';
    $templates['templates/contact.php']   = 'Contact';
    $templates['templates/governance-toc.php'] = 'Governance TOC';
    $templates['templates/donate.php']    = 'Donate';
    $templates['templates/events.php']    = 'Events';
    return $templates;
});

// ─── Polylang: register CPTs for translation ─────────────────────────

add_filter('pll_get_post_types', function ($post_types) {
    $post_types['project']           = 'project';
    $post_types['team_member']       = 'team_member';
    $post_types['sponsor']           = 'sponsor';
    $post_types['partner']           = 'partner';
    $post_types['community_channel'] = 'community_channel';
    $post_types['local_group']       = 'local_group';
    $post_types['stat_item']         = 'stat_item';
    $post_types['acad_collab'] = 'acad_collab';
    $post_types['community_project'] = 'community_project';
    $post_types['event']             = 'event';
    $post_types['event_series']      = 'event_series';
    return $post_types;
}, 10, 2);

add_filter('pll_get_taxonomies', function ($taxonomies) {
    $taxonomies['project_tag'] = 'project_tag';
    return $taxonomies;
}, 10, 2);

// ─── Custom GraphQL fields ──────────────────────────────────────────

add_action('graphql_register_types', function () {
    register_graphql_field('Project', 'projectRepoUrls', [
        'type'        => ['list_of' => 'String'],
        'description' => 'All repository URLs for the project',
        'resolve'     => function ($project) {
            $post_id = $project->databaseId;

            // Try private meta first (JSON array from submission form).
            $json = get_post_meta($post_id, '_submission_repo_urls', true);
            if ($json) {
                $urls = json_decode($json, true);
                if (is_array($urls) && !empty($urls)) {
                    return $urls;
                }
            }

            // Fall back to the single ACF repo URL field.
            $single = get_field('project_repo_url', $post_id);
            if ($single) {
                return [$single];
            }

            return null;
        },
    ]);
});

// ─── CORS for GraphQL endpoint ───────────────────────────────────────

add_action('graphql_response_headers_to_send', function ($headers) {
    $frontend = defined('CDCF_FRONTEND_URL')
        ? CDCF_FRONTEND_URL
        : 'http://localhost:3000';

    $headers['Access-Control-Allow-Origin']  = $frontend;
    $headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    $headers['Access-Control-Allow-Methods'] = 'POST, GET, OPTIONS';

    return $headers;
});

// ─── Published permalink → Next.js frontend ─────────────────────────
// Make the admin "View Post"/"View Page" links (and admin bar / post-list /
// block-editor permalink) point at the live headless frontend instead of the
// dead WP-side URL, for every post type with a frontend route. Bodies live in
// includes/frontend-permalinks.php so they're testable.
require_once __DIR__ . '/includes/frontend-permalinks.php';

add_filter('post_link', 'cdcf_frontend_permalink', 10, 2);      // posts
add_filter('page_link', 'cdcf_frontend_permalink', 10, 2);      // pages
add_filter('post_type_link', 'cdcf_frontend_permalink', 10, 2); // project, acad_collab, event, event_series

// ─── Preview URL → Next.js draft mode ────────────────────────────────

add_filter('preview_post_link', function ($preview_link, $post) {
    // Only the types in CDCF_FRONTEND_PREVIEWABLE_TYPES (post, page, project,
    // acad_collab) have a by-id preview route on the Next.js frontend. Other
    // CPTs (team_member, sponsor, …) have no by-id preview path, so leave
    // their preview link untouched rather than redirect to a 404 on the
    // headless frontend.
    if (!in_array($post->post_type, CDCF_FRONTEND_PREVIEWABLE_TYPES, true)) {
        return $preview_link;
    }
    return cdcf_build_frontend_preview_url($post);
}, 10, 2);

// The editor's "View" link / hamburger menu / post-list "View" row action on
// a draft all read get_permalink(). The permalink filter routes them at this
// admin-post.php handler instead of the default ?p=<id> link. admin_post_
// prefix means WP core gates the request as logged-in only; the handler
// further capability-checks edit_post before redirecting to the frontend
// /api/preview URL (secret added server-side, never embedded in the permalink).
add_action('admin_post_cdcf_preview_redirect', 'cdcf_redirect_to_frontend_preview');

// ─── Application Password auth for WPGraphQL ─────────────────────────
// WordPress core only honours Application Passwords on requests it considers
// "API requests" (REST and XML-RPC). WPGraphQL's /graphql endpoint is neither,
// so without this the headless frontend cannot authenticate to fetch draft /
// preview content. Opt /graphql in so Basic-auth app passwords work there too.
add_filter('application_password_is_api_request', function ($is_api_request) {
    if ($is_api_request) {
        return true;
    }

    $uri = isset($_SERVER['REQUEST_URI'])
        ? wp_unslash($_SERVER['REQUEST_URI'])
        : '';

    return is_string($uri) && strpos($uri, '/graphql') !== false;
});

// ─── Theme setup ─────────────────────────────────────────────────────

add_action('after_setup_theme', function () {
    add_theme_support('post-thumbnails');
    add_theme_support('title-tag');
});

// ─── AI Translation for Polylang ─────────────────────────────────────
//
// Translates post title, content, excerpt, and all translatable ACF
// fields using the OpenAI API. Triggered via a button in the post editor
// when editing a Polylang translation post.

// ACF field types that contain human-readable text worth translating.
// Everything else (urls, selects, booleans, numbers, images, colors,
// relationships) is copied verbatim by Polylang and should not be sent
// to the AI.
define('CDCF_TRANSLATABLE_ACF_TYPES', ['text', 'textarea', 'wysiwyg']);

// Text fields that hold the same value in every language (an event's postal
// address). They are never sent to the AI, nor overwritten by a translation;
// they copy over from the source like any non-translatable field.
define('CDCF_NON_TRANSLATABLE_ACF_FIELDS', ['event_street_address', 'event_postal_code', 'event_region']);

// Locale code → human-readable language name for the AI prompt.
define('CDCF_LOCALE_NAMES', [
    'en' => 'English',
    'it' => 'Italian',
    'es' => 'Spanish',
    'fr' => 'French',
    'pt' => 'Portuguese',
    'de' => 'German',
]);

// ── Settings page (under Languages menu) ──

add_action('admin_menu', function () {
    add_submenu_page(
        'mlang',  // Polylang's top-level menu slug
        'AI Translation Settings',
        'AI Translation',
        'manage_options',
        'cdcf-ai-translate',
        'cdcf_ai_translate_settings_page'
    );
});

add_action('admin_init', function () {
    register_setting('cdcf_ai_translate', 'cdcf_openai_api_key', [
        'type'              => 'string',
        'sanitize_callback' => 'sanitize_text_field',
        'default'           => '',
    ]);
    register_setting('cdcf_ai_translate', 'cdcf_openai_model', [
        'type'              => 'string',
        'sanitize_callback' => 'sanitize_text_field',
        'default'           => 'gpt-4o-mini',
    ]);
});

function cdcf_ai_translate_settings_page() {
    ?>
    <div class="wrap">
        <h1>AI Translation Settings</h1>
        <?php settings_errors(); ?>
        <form method="post" action="options.php">
            <?php settings_fields('cdcf_ai_translate'); ?>
            <table class="form-table">
                <tr>
                    <th scope="row"><label for="cdcf_openai_api_key">OpenAI API Key</label></th>
                    <td>
                        <input type="password" id="cdcf_openai_api_key" name="cdcf_openai_api_key"
                               value="<?php echo esc_attr(get_option('cdcf_openai_api_key')); ?>"
                               class="regular-text" autocomplete="off" />
                        <p class="description">Your OpenAI API key. Obtain one at
                            <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">platform.openai.com</a>.
                        </p>
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="cdcf_openai_model">Model</label></th>
                    <td>
                        <input type="text" id="cdcf_openai_model" name="cdcf_openai_model"
                               value="<?php echo esc_attr(get_option('cdcf_openai_model', 'gpt-4o-mini')); ?>"
                               class="regular-text" />
                        <p class="description">OpenAI model ID (e.g. <code>gpt-4o-mini</code>, <code>gpt-4o</code>, <code>gpt-4.1-nano</code>).</p>
                    </td>
                </tr>
            </table>
            <?php submit_button(); ?>
        </form>
    </div>
    <?php
}

// ── "Translate with AI" meta box in the post editor ──

add_action('add_meta_boxes', function () {
    if (!function_exists('pll_get_post_language') || !get_option('cdcf_openai_api_key')) {
        return;
    }

    // Show on all public post types registered with Polylang.
    $post_types = get_post_types(['public' => true]);
    foreach ($post_types as $pt) {
        add_meta_box(
            'cdcf_ai_translate',
            'AI Translation',
            'cdcf_ai_translate_meta_box',
            $pt,
            'side',
            'high'
        );
    }
});

function cdcf_ai_translate_meta_box($post) {
    if (!function_exists('pll_get_post_language')) {
        echo '<p>Polylang is not active.</p>';
        return;
    }

    $lang = pll_get_post_language($post->ID, 'slug');
    if (!$lang) {
        echo '<p>Save the post with a language first.</p>';
        return;
    }

    $source_id = cdcf_translation_source_id(
        (int) $post->ID,
        $lang,
        isset($_GET['from_post']) ? absint($_GET['from_post']) : 0
    );
    $is_source = ($source_id === (int) $post->ID);

    wp_nonce_field('cdcf_ai_translate', 'cdcf_ai_translate_nonce');

    if ($is_source) {
        // ── Source post: show buttons for each target language ──
        $all_langs = pll_languages_list(['fields' => 'slug']);
        $target_langs = array_values(array_filter($all_langs, fn($l) => $l !== $lang));
        $translations = pll_get_post_translations($post->ID);

        if (empty($target_langs)) {
            echo '<p>No other languages configured.</p>';
            return;
        }
        ?>
        <p>Translate from <strong><?php echo esc_html(CDCF_LOCALE_NAMES[$lang] ?? $lang); ?></strong>
           to other languages using OpenAI.</p>
        <p><em>Creates translation posts if needed, then translates title, content, excerpt, and ACF fields.</em></p>
        <div style="margin-top:8px;">
        <?php foreach ($target_langs as $tl):
            $lang_name = CDCF_LOCALE_NAMES[$tl] ?? $tl;
            $existing_id = $translations[$tl] ?? 0;
        ?>
            <div style="margin-bottom:6px;display:flex;align-items:center;gap:6px;">
                <button type="button" class="button cdcf-ai-translate-btn"
                        data-source-id="<?php echo esc_attr($post->ID); ?>"
                        data-target-lang="<?php echo esc_attr($tl); ?>"
                        data-post-id="<?php echo esc_attr($existing_id); ?>">
                    <?php echo esc_html($lang_name); ?>
                </button>
                <span class="cdcf-ai-translate-status" style="font-size:12px;"></span>
            </div>
        <?php endforeach; ?>
        </div>
        <div style="margin-top:10px;">
            <button type="button" id="cdcf-ai-translate-all" class="button button-primary">
                Translate All
            </button>
        </div>
        <?php
    } else {
        // ── Translation post: single translate button ──
        if (!$source_id) {
            echo '<p>There is no original to translate from.</p>';
            return;
        }
        $source_lang = pll_get_post_language($source_id, 'slug');
        $lang_name   = CDCF_LOCALE_NAMES[$lang] ?? $lang;
        ?>
        <p>Translate from <strong><?php echo esc_html(CDCF_LOCALE_NAMES[$source_lang] ?? $source_lang); ?></strong>
           to <strong><?php echo esc_html($lang_name); ?></strong> using OpenAI.</p>
        <p><em>This will overwrite the title, content, excerpt, and translatable ACF fields on this post.</em></p>
        <div style="margin-bottom:6px;display:flex;align-items:center;gap:6px;">
            <button type="button" class="button button-primary cdcf-ai-translate-btn"
                    data-post-id="<?php echo esc_attr($post->ID); ?>"
                    data-source-id="<?php echo esc_attr($source_id); ?>"
                    data-target-lang="<?php echo esc_attr($lang); ?>">
                Translate with AI
            </button>
            <span class="cdcf-ai-translate-status" style="font-size:12px;"></span>
        </div>
        <?php
    }
    ?>
    <script>
    (function() {
        // Status polling: after the AJAX enqueue returns, the badge starts
        // at "⏳ Queued" and we poll GET /cdcf/v1/translation-status until
        // the worker reports "completed" / "failed", at which point the
        // badge flips. The status meta is written by the worker
        // (cdcf_process_translation) so this poll is a thin read.
        var STATUS_POLL_URL = '<?php echo esc_url_raw(rest_url('cdcf/v1/translation-status')); ?>';
        var STATUS_NONCE    = '<?php echo esc_js(wp_create_nonce('wp_rest')); ?>';
        var EDIT_URL_BASE   = '<?php echo admin_url('post.php?action=edit&post='); ?>';
        var POLL_INTERVAL_MS = 5000;
        var POLL_MAX_ATTEMPTS = 60; // ≈5 min before giving up + leaving "Queued"

        function setBadgeQueued(status, postId) {
            // postId may be 0 (target post hadn't been resolved yet); only
            // emit the Edit link when we actually have one.
            status.style.color = '#0073aa';
            status.textContent = '⏳ Queued';
            if (postId) {
                status.textContent = '⏳ Queued — ';
                var a = document.createElement('a');
                a.href = EDIT_URL_BASE + encodeURIComponent(postId);
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.textContent = 'Edit';
                status.appendChild(a);
            }
        }

        function setBadgeCompleted(status, postId) {
            status.style.color = '#46b450';
            status.textContent = '✅ Done';
            if (postId) {
                status.textContent = '✅ Done — ';
                var a = document.createElement('a');
                a.href = EDIT_URL_BASE + encodeURIComponent(postId);
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.textContent = 'Edit';
                status.appendChild(a);
            }
        }

        function setBadgeFailed(status, message) {
            status.style.color = '#dc3232';
            // textContent (not innerHTML) — server-returned error strings
            // are not trusted as markup.
            status.textContent = '❌ Failed' + (message ? ': ' + message : '');
        }

        function pollStatus(btn, status, postId) {
            if (!postId) return;
            var attempts = 0;
            var timer = setInterval(function() {
                attempts++;
                if (attempts > POLL_MAX_ATTEMPTS) {
                    clearInterval(timer);
                    return; // leave the "Queued" badge so the user can reload
                }
                fetch(STATUS_POLL_URL + '?post_id=' + encodeURIComponent(postId), {
                    credentials: 'same-origin',
                    headers: { 'X-WP-Nonce': STATUS_NONCE },
                })
                    .then(function(r) { return r.ok ? r.json() : null; })
                    .then(function(resp) {
                        if (!resp || !resp.status) return;
                        if (resp.status === 'completed' || resp.status === 'unknown') {
                            clearInterval(timer);
                            setBadgeCompleted(status, postId);
                            btn.disabled = false;
                        } else if (resp.status === 'failed') {
                            clearInterval(timer);
                            setBadgeFailed(status, resp.error || '');
                            btn.disabled = false;
                        }
                        // "enqueued" / "processing" → keep polling
                    })
                    .catch(function() { /* transient network blip — try again next tick */ });
            }, POLL_INTERVAL_MS);
        }

        function translateOne(btn) {
            var status = btn.parentElement.querySelector('.cdcf-ai-translate-status');
            btn.disabled = true;
            status.textContent = 'Queuing…';
            status.style.color = '#0073aa';

            var data = new FormData();
            data.append('action', 'cdcf_ai_translate');
            data.append('source_id', btn.dataset.sourceId);
            data.append('target_lang', btn.dataset.targetLang);
            data.append('post_id', btn.dataset.postId || '0');
            data.append('_wpnonce', document.getElementById('cdcf_ai_translate_nonce').value);

            return fetch(ajaxurl, { method: 'POST', body: data })
                .then(function(r) { return r.json(); })
                .then(function(resp) {
                    if (resp.success) {
                        var postId = (resp.data && resp.data.post_id) ? resp.data.post_id : 0;
                        if (postId) {
                            btn.dataset.postId = postId;
                        }
                        setBadgeQueued(status, postId);
                        pollStatus(btn, status, postId);
                    } else {
                        status.textContent = resp.data || 'Error';
                        status.style.color = '#dc3232';
                        btn.disabled = false;
                        throw new Error(resp.data);
                    }
                })
                .catch(function(err) {
                    if (!status.textContent || status.textContent === 'Queuing…') {
                        status.textContent = 'Failed';
                        status.style.color = '#dc3232';
                        btn.disabled = false;
                    }
                    throw err;
                });
        }

        // Individual language buttons
        document.querySelectorAll('.cdcf-ai-translate-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                translateOne(btn).catch(function() {});
            });
        });

        // "Translate All" button — POST to cdcf_ai_translate_all so the five
        // target-language drafts are created and linked into Polylang in ONE
        // atomic call. Replaces the prior fan-out of five concurrent
        // cdcf_ai_translate requests, which lost-update the Polylang
        // translation group (read-modify-write race; 2-3 of 5 languages
        // ended up orphaned). The server returns the per-language post_ids
        // map; we then start each per-language status poll the same way the
        // single-language flow does, so the UI behaviour is unchanged.
        var allBtn = document.getElementById('cdcf-ai-translate-all');
        if (allBtn) {
            allBtn.addEventListener('click', function() {
                if (!confirm('This will queue translations for ALL languages (existing ones are overwritten when the worker runs). Continue?')) return;
                allBtn.disabled = true;
                var buttons = Array.from(document.querySelectorAll('.cdcf-ai-translate-btn'));
                buttons.forEach(function(btn) {
                    var s = btn.parentElement.querySelector('.cdcf-ai-translate-status');
                    btn.disabled = true;
                    s.textContent = 'Queuing…';
                    s.style.color = '#0073aa';
                });

                // sourceId is the same on every per-language button — they all
                // descend from the same source post — so just read it off
                // the first one.
                var sourceId = buttons.length > 0 ? buttons[0].dataset.sourceId : '';
                var data = new FormData();
                data.append('action', 'cdcf_ai_translate_all');
                data.append('source_id', sourceId);
                data.append('_wpnonce', document.getElementById('cdcf_ai_translate_nonce').value);

                fetch(ajaxurl, { method: 'POST', body: data })
                    .then(function(r) { return r.json(); })
                    .then(function(resp) {
                        if (!resp.success) {
                            allBtn.textContent = 'Failed to queue: ' + (resp.data || 'unknown error');
                            allBtn.disabled = false;
                            buttons.forEach(function(btn) {
                                var s = btn.parentElement.querySelector('.cdcf-ai-translate-status');
                                s.textContent = '';
                                btn.disabled = false;
                            });
                            return;
                        }
                        var postIds = (resp.data && resp.data.post_ids) || {};
                        var serverErrors = (resp.data && resp.data.errors) || [];
                        var queuedCount = 0;
                        buttons.forEach(function(btn) {
                            var lang = btn.dataset.targetLang;
                            var pid = postIds[lang];
                            var s = btn.parentElement.querySelector('.cdcf-ai-translate-status');
                            if (pid) {
                                btn.dataset.postId = pid;
                                setBadgeQueued(s, pid);
                                pollStatus(btn, s, pid);
                                queuedCount++;
                            } else {
                                // Server reported a per-language create failure (rare;
                                // recorded in resp.data.errors). Surface it on that
                                // language's badge.
                                setBadgeFailed(s, 'enqueue failed');
                                btn.disabled = false;
                            }
                        });
                        if (queuedCount === buttons.length) {
                            allBtn.textContent = 'All queued — translations will appear shortly.';
                        } else {
                            allBtn.textContent = (buttons.length - queuedCount) + ' of ' + buttons.length + ' failed to queue — see per-language status.';
                            allBtn.disabled = false;
                        }
                        if (serverErrors.length) {
                            console.warn('cdcf_ai_translate_all server-side errors:', serverErrors);
                        }
                    })
                    .catch(function(err) {
                        allBtn.textContent = 'Failed to queue (network error)';
                        allBtn.disabled = false;
                        buttons.forEach(function(btn) {
                            var s = btn.parentElement.querySelector('.cdcf-ai-translate-status');
                            s.textContent = '';
                            btn.disabled = false;
                        });
                        console.error(err);
                    });
            });
        }
    })();
    </script>
    <?php
}

// ── AJAX handler ──
//
// Handler body lives in includes/admin/ai-translate.php so it can be
// unit-tested in isolation (Brain Monkey + Mockery).
require_once __DIR__ . '/includes/admin/ai-translate.php';
add_action('wp_ajax_cdcf_ai_translate', 'cdcf_ajax_ai_translate');

// ─── Background translation processor (WP Cron) ─────────────────────
//
// Pipeline (chunking, OpenAI client + bounded retries, post-write
// orchestrator) lives in includes/translation.php so it can be
// unit-tested in isolation. Required here — after CDCF_TRANSLATABLE_ACF_TYPES
// and CDCF_LOCALE_NAMES are defined above — because the orchestrator
// consults both at runtime.
require_once __DIR__ . '/includes/translation-status.php';
require_once __DIR__ . '/includes/translation-origin.php';
// "Reviewed by a person" cannot be ticked while a translation is in progress.
foreach ([CDCF_TRANSLATION_REVIEWED_FIELD_KEY, CDCF_PAGE_TRANSLATION_REVIEWED_FIELD_KEY, CDCF_EVENT_TRANSLATION_REVIEWED_FIELD_KEY] as $cdcf_key) {
    add_filter("acf/prepare_field/key={$cdcf_key}", 'cdcf_lock_review_while_translating');
    add_filter("acf/validate_value/key={$cdcf_key}", 'cdcf_validate_review_while_translating', 10, 2);
}
unset($cdcf_key);
add_filter('update_post_metadata', 'cdcf_refuse_review_while_translating', 10, 4);
add_filter('rest_pre_insert_post', 'cdcf_rest_refuse_review_while_translating', 10, 2);
add_filter('rest_pre_insert_page', 'cdcf_rest_refuse_review_while_translating', 10, 2);
add_filter('rest_pre_insert_event', 'cdcf_rest_refuse_review_while_translating', 10, 2);
require_once __DIR__ . '/includes/translation.php';
// Through a wrapper, because WP-Cron runs a job once: its failure is final.
add_action('cdcf_async_translate', 'cdcf_async_translate_once', 10, 3);

// ─── REST endpoint for AI translation ────────────────────────────────
//
// Mirrors the admin-ajax cdcf_ai_translate handler but uses REST API
// authentication (Application Passwords) instead of cookie + nonce.
//
// POST /wp-json/cdcf/v1/translate { source_id: 255, target_lang: "it", post_id: 0 }
//
// Handler body lives in includes/handlers/translate.php so it can be
// unit-tested in isolation (Brain Monkey + Mockery).

require_once __DIR__ . '/includes/handlers/translate.php';
require_once __DIR__ . '/includes/handlers/translate-all.php';
require_once __DIR__ . '/includes/handlers/deploy-translation.php';
require_once __DIR__ . '/includes/handlers/translation-status.php';

// ─── Import from Substack ────────────────────────────────────────────
//
// POST /wp-json/cdcf/v1/import-substack (Application Password auth)
// Stores new and changed Substack posts and queues their translations.
// A scheduled GitHub Actions workflow calls it once a day.

require_once __DIR__ . '/includes/substack/source.php';
require_once __DIR__ . '/includes/substack/import.php';
require_once __DIR__ . '/includes/handlers/import-substack.php';
add_action('before_delete_post', 'cdcf_remember_deleted_substack_article');

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/import-substack', [
        'methods'             => 'POST',
        'callback'            => 'cdcf_rest_import_substack',
        'permission_callback' => 'cdcf_can_import_substack',
    ]);
});

add_action('wp_ajax_cdcf_ai_translate_all', 'cdcf_ajax_ai_translate_all');

add_action('rest_api_init', function () {
    register_rest_route('cdcf/v1', '/translate', [
        'methods'             => 'POST',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'callback' => 'cdcf_rest_translate',
        'args' => [
            'source_id'   => ['required' => true,  'type' => 'integer', 'sanitize_callback' => 'absint'],
            'target_lang' => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'post_id'     => ['required' => false, 'type' => 'integer', 'sanitize_callback' => 'absint', 'default' => 0],
        ],
    ]);

    register_rest_route('cdcf/v1', '/translate-all', [
        'methods'             => 'POST',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'callback' => 'cdcf_rest_translate_all',
        'args' => [
            'source_id' => ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'],
        ],
    ]);

    register_rest_route('cdcf/v1', '/deploy-translation', [
        'methods'             => 'POST',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'callback' => 'cdcf_rest_deploy_translation',
        'args' => [
            'source_id'   => ['required' => true,  'type' => 'integer', 'sanitize_callback' => 'absint'],
            'target_lang' => ['required' => true,  'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'title'       => ['required' => false, 'type' => 'string',  'sanitize_callback' => 'sanitize_text_field'],
            'content'     => ['required' => true,  'type' => 'string'],
            'reviewed'    => ['required' => false, 'type' => 'boolean', 'default' => false, 'sanitize_callback' => 'rest_sanitize_boolean'],
        ],
    ]);

    register_rest_route('cdcf/v1', '/translation-status', [
        'methods'             => 'GET',
        'permission_callback' => function () {
            return current_user_can('edit_posts');
        },
        'callback' => 'cdcf_rest_translation_status',
        'args' => [
            'post_id' => ['required' => true, 'type' => 'integer', 'sanitize_callback' => 'absint'],
        ],
    ]);
});


// ═══════════════════════════════════════════════════════════════════════════
// Bulk Translate media from the Media Library list view
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Add "Translate All Languages" to the Media Library bulk-actions dropdown.
 */
add_filter('bulk_actions-upload', function ($actions) {
    if (function_exists('pll_default_language') && get_option('cdcf_openai_api_key')) {
        $actions['cdcf_bulk_translate'] = 'Translate All Languages';
    }
    return $actions;
});

/**
 * Handle the bulk action — redirect to a progress page.
 */
add_filter('handle_bulk_actions-upload', function ($redirect_url, $action, $post_ids) {
    if ($action !== 'cdcf_bulk_translate') {
        return $redirect_url;
    }
    $redirect_url = add_query_arg([
        'page'     => 'cdcf-bulk-translate',
        'post_ids' => implode(',', array_map('intval', $post_ids)),
    ], admin_url('admin.php'));
    return $redirect_url;
}, 10, 3);

/**
 * Register the hidden admin page for the bulk-translate progress screen.
 */
add_action('admin_menu', function () {
    add_submenu_page(
        null, // hidden — no menu entry
        'Bulk Translate Media',
        'Bulk Translate Media',
        'edit_posts',
        'cdcf-bulk-translate',
        'cdcf_bulk_translate_page'
    );
});

/**
 * Render the bulk-translate progress page.
 * Uses the existing cdcf_ai_translate AJAX endpoint sequentially.
 */
function cdcf_bulk_translate_page() {
    if (!current_user_can('edit_posts')) {
        wp_die('Insufficient permissions.');
    }

    $post_ids = array_filter(array_map('intval', explode(',', $_GET['post_ids'] ?? '')));
    if (empty($post_ids)) {
        echo '<div class="wrap"><h1>Bulk Translate Media</h1><p>No media items selected.</p></div>';
        return;
    }

    $default_lang = function_exists('pll_default_language') ? pll_default_language('slug') : 'en';
    $all_langs    = function_exists('pll_languages_list') ? pll_languages_list(['fields' => 'slug']) : [];
    $target_langs = array_values(array_filter($all_langs, fn($l) => $l !== $default_lang));

    if (empty($target_langs)) {
        echo '<div class="wrap"><h1>Bulk Translate Media</h1><p>No target languages configured.</p></div>';
        return;
    }

    $nonce = wp_create_nonce('cdcf_ai_translate');
    ?>
    <div class="wrap">
        <h1>Bulk Translate Media</h1>
        <p>Translating <strong><?php echo (int) count($post_ids); ?></strong> media item(s)
           into <strong><?php echo (int) count($target_langs); ?></strong> language(s).
           Total API calls: <strong><?php echo (int) (count($post_ids) * count($target_langs)); ?></strong>.</p>

        <table class="widefat fixed striped" style="max-width:800px;">
            <thead>
                <tr>
                    <th style="width:40%;">Media</th>
                    <?php foreach ($target_langs as $tl): ?>
                        <th style="text-align:center;"><?php echo esc_html(CDCF_LOCALE_NAMES[$tl] ?? $tl); ?></th>
                    <?php endforeach; ?>
                </tr>
            </thead>
            <tbody>
                <?php foreach ($post_ids as $pid):
                    $post = get_post($pid);
                    if (!$post || $post->post_type !== 'attachment') continue;
                    $thumb = wp_get_attachment_image($pid, [48, 48]);
                    $translations = function_exists('pll_get_post_translations') ? pll_get_post_translations($pid) : [];
                ?>
                <tr data-source-id="<?php echo esc_attr($pid); ?>">
                    <td>
                        <div style="display:flex;align-items:center;gap:8px;">
                            <?php echo $thumb; ?>
                            <span><?php echo esc_html($post->post_title); ?></span>
                        </div>
                    </td>
                    <?php foreach ($target_langs as $tl): ?>
                        <td style="text-align:center;">
                            <span class="cdcf-bulk-status"
                                  data-target-lang="<?php echo esc_attr($tl); ?>"
                                  data-post-id="<?php echo esc_attr($translations[$tl] ?? 0); ?>">
                                &mdash;
                            </span>
                        </td>
                    <?php endforeach; ?>
                </tr>
                <?php endforeach; ?>
            </tbody>
        </table>

        <p style="margin-top:16px;">
            <button type="button" id="cdcf-bulk-start" class="button button-primary button-hero">
                Start Translating
            </button>
            <span id="cdcf-bulk-overall" style="margin-left:12px;font-size:14px;"></span>
        </p>
    </div>

    <script>
    (function() {
        var nonce = <?php echo wp_json_encode($nonce); ?>;
        var startBtn = document.getElementById('cdcf-bulk-start');
        var overallStatus = document.getElementById('cdcf-bulk-overall');

        // Collect all translation tasks.
        var tasks = [];
        document.querySelectorAll('tr[data-source-id]').forEach(function(row) {
            var sourceId = row.dataset.sourceId;
            row.querySelectorAll('.cdcf-bulk-status').forEach(function(cell) {
                tasks.push({
                    sourceId: sourceId,
                    targetLang: cell.dataset.targetLang,
                    postId: cell.dataset.postId || '0',
                    cell: cell
                });
            });
        });

        startBtn.addEventListener('click', function() {
            if (!confirm('This will translate ' + tasks.length + ' item(s). Continue?')) return;
            startBtn.disabled = true;

            var done = 0;
            var failed = 0;
            var total = tasks.length;

            function updateOverall() {
                overallStatus.textContent = done + '/' + total + ' done' + (failed ? ', ' + failed + ' failed' : '');
            }

            // Mark all tasks as in-progress
            tasks.forEach(function(task) {
                task.cell.textContent = '…';
                task.cell.style.color = '#0073aa';
            });
            updateOverall();

            Promise.all(tasks.map(function(task) {
                var data = new FormData();
                data.append('action', 'cdcf_ai_translate');
                data.append('source_id', task.sourceId);
                data.append('target_lang', task.targetLang);
                data.append('post_id', task.postId);
                data.append('_wpnonce', nonce);

                return fetch(ajaxurl, { method: 'POST', body: data })
                    .then(function(r) { return r.json(); })
                    .then(function(resp) {
                        if (resp.success) {
                            task.cell.textContent = '✓';
                            task.cell.style.color = '#46b450';
                            if (resp.data && resp.data.post_id) {
                                task.cell.dataset.postId = resp.data.post_id;
                            }
                            done++;
                        } else {
                            task.cell.textContent = '✗';
                            task.cell.title = resp.data || 'Error';
                            task.cell.style.color = '#dc3232';
                            failed++;
                        }
                    })
                    .catch(function() {
                        task.cell.textContent = '✗';
                        task.cell.style.color = '#dc3232';
                        failed++;
                    })
                    .then(function() {
                        updateOverall();
                    });
            })).then(function() {
                overallStatus.textContent = 'Complete! ' + done + ' translated' + (failed ? ', ' + failed + ' failed' : '') + '.';
                startBtn.textContent = 'Done';
            });
        });
    })();
    </script>
    <?php
}

// ═══════════════════════════════════════════════════════════════════════════
// Next.js on-demand revalidation when post status changes
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Notify the Next.js frontend to revalidate cached data (e.g. sitemap)
 * whenever a page, post, or project is published, unpublished, or trashed.
 *
 * Requires two constants in wp-config.php:
 *   define('CDCF_FRONTEND_URL',       'https://catholicdigitalcommons.org');
 *   define('CDCF_PREVIEW_SECRET',     'your-shared-secret');
 */
add_action('transition_post_status', function ($new_status, $old_status, $post) {
    if ($new_status === $old_status) {
        return;
    }

    $revalidatable_types    = ['page', 'post', 'project', 'event', 'event_series'];
    $revalidatable_statuses = ['publish', 'trash'];

    if (!in_array($post->post_type, $revalidatable_types, true)) {
        return;
    }

    if (
        !in_array($new_status, $revalidatable_statuses, true) &&
        !in_array($old_status, $revalidatable_statuses, true)
    ) {
        return;
    }

    $frontend_url = defined('CDCF_FRONTEND_URL')
        ? CDCF_FRONTEND_URL
        : 'http://localhost:3000';

    $secret = defined('CDCF_PREVIEW_SECRET')
        ? CDCF_PREVIEW_SECRET
        : (getenv('WP_PREVIEW_SECRET') ?: '');

    if (empty($secret)) {
        return;
    }

    wp_remote_post($frontend_url . '/api/revalidate', [
        'blocking' => false,
        'headers'  => ['Content-Type' => 'application/json'],
        'body'     => wp_json_encode([
            'secret' => $secret,
            'tags'   => ['sitemap'],
        ]),
    ]);
}, 10, 3);

// ─── API Documentation (wp-admin page with Redoc) ────────────────────

add_action('admin_menu', function () {
    add_menu_page(
        'API Docs',
        'API Docs',
        'edit_posts',
        'cdcf-api-docs',
        'cdcf_api_docs_page',
        'dashicons-rest-api',
        90
    );
});

function cdcf_api_docs_page() {
    $spec_file = get_template_directory() . '/openapi.json';
    if (!file_exists($spec_file)) {
        echo '<div class="wrap"><h1>API Documentation</h1>';
        echo '<div class="notice notice-error"><p>OpenAPI spec not found at <code>openapi.json</code> in theme directory.</p></div></div>';
        return;
    }

    $spec_json = file_get_contents($spec_file);
    ?>
    <style>
        #cdcf-api-docs { margin: 0 -20px -10px 0; }
        #cdcf-api-docs .redoc-wrap { min-height: calc(100vh - 32px); }
        #cdcf-api-docs [role="search"] { position: relative; display: flex; align-items: center; }
        #cdcf-api-docs [role="search"] svg { flex-shrink: 0; margin-left: 8px; margin-right: -26px; z-index: 1; }
        #cdcf-api-docs [role="search"] input { padding-left: 28px !important; }
    </style>
    <div id="cdcf-api-docs"></div>
    <script src="https://cdn.redoc.ly/redoc/latest/bundles/redoc.standalone.js"></script>
    <script>
        Redoc.init(<?php echo $spec_json; ?>, {
            scrollYOffset: 32,
            hideDownloadButton: false,
            theme: {
                colors: {
                    primary: { main: '#213463' },
                },
                typography: {
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif',
                    headings: { fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif' },
                },
            },
        }, document.getElementById('cdcf-api-docs'));
    </script>
    <?php
}

// ─── Submission Lifecycle (helpers + transition hooks) ──────────────
//
// Helpers (cdcf_get_source_post_id, cdcf_is_public_submission,
// cdcf_enqueue_translations_for_submission) + the two
// transition_post_status callbacks below live in
// includes/admin/submission-lifecycle.php so they can be
// unit-tested in isolation.
require_once __DIR__ . '/includes/admin/submission-lifecycle.php';
require_once __DIR__ . '/includes/admin/term-propagation.php';

// ─── Referral Submitter Meta Box ─────────────────────────────────────

/**
 * Show referral submitter info on the local_group edit screen.
 */
add_action('add_meta_boxes_local_group', function () {
    $post_id   = get_the_ID();
    $source_id = cdcf_get_source_post_id($post_id);
    $name  = get_post_meta($source_id, '_referral_submitter_name', true);
    $email = get_post_meta($source_id, '_referral_submitter_email', true);

    // Only show the meta box if the source post was submitted via the referral form.
    if (!$name && !$email) {
        return;
    }

    add_meta_box(
        'cdcf_referral_submitter',
        'Referred by',
        'cdcf_render_referral_submitter_meta_box',
        'local_group',
        'side',
        'high'
    );
});

function cdcf_render_referral_submitter_meta_box(WP_Post $post): void {
    $source_id = cdcf_get_source_post_id($post->ID);
    $name  = esc_html(get_post_meta($source_id, '_referral_submitter_name', true));
    $email = esc_html(get_post_meta($source_id, '_referral_submitter_email', true));

    if ($name) {
        echo "<p><strong>{$name}</strong></p>";
    }
    if ($email) {
        printf(
            '<p><a href="mailto:%1$s">%1$s</a></p>',
            $email
        );
    }
}

// ─── Pending Local Groups: Menu Bubble + Dashboard Widget ───────────

/**
 * Add a pending-count bubble to the Local Groups menu item.
 */
add_action('admin_menu', function () {
    global $menu, $submenu;

    $count = wp_count_posts('local_group')->pending ?? 0;
    if ($count < 1) {
        return;
    }

    $bubble = sprintf(
        ' <span class="awaiting-mod update-plugins count-%1$d"><span class="pending-count">%1$d</span></span>',
        $count
    );

    // Bubble the parent "Community" item (shown when sidebar is collapsed)
    foreach ($menu as &$item) {
        if ($item[2] === 'cdcf-community') {
            $item[0] .= $bubble;
            break;
        }
    }
    unset($item);

    // Bubble the Local Groups submenu entry
    if (!empty($submenu['cdcf-community'])) {
        foreach ($submenu['cdcf-community'] as &$sub) {
            if ($sub[2] === 'edit.php?post_type=local_group') {
                $sub[0] .= $bubble;
                break;
            }
        }
    }
}, 50);

/**
 * Dashboard widget showing pending local group referrals.
 */
add_action('wp_dashboard_setup', function () {
    $count = wp_count_posts('local_group')->pending ?? 0;
    if ($count < 1) {
        return;
    }

    wp_add_dashboard_widget(
        'cdcf_pending_local_groups',
        sprintf('Pending Local Group Referrals (%d)', $count),
        'cdcf_render_pending_local_groups_widget'
    );
});

function cdcf_render_pending_local_groups_widget(): void {
    $posts = get_posts([
        'post_type'   => 'local_group',
        'post_status' => 'pending',
        'numberposts' => 10,
        'orderby'     => 'date',
        'order'       => 'DESC',
    ]);

    if (empty($posts)) {
        echo '<p>No pending referrals.</p>';
        return;
    }

    echo '<table class="widefat striped"><thead><tr>'
       . '<th>Group</th><th>Submitted by</th><th>Date</th><th></th>'
       . '</tr></thead><tbody>';

    foreach ($posts as $post) {
        $name  = esc_html(get_post_meta($post->ID, '_referral_submitter_name', true));
        $email = esc_html(get_post_meta($post->ID, '_referral_submitter_email', true));
        $date  = get_the_date('M j, Y', $post);
        $edit  = get_edit_post_link($post->ID);
        $title = esc_html($post->post_title);

        $submitter = $name;
        if ($email) {
            $submitter .= $name ? " ({$email})" : $email;
        }

        echo "<tr>"
           . "<td><strong>{$title}</strong></td>"
           . "<td>{$submitter}</td>"
           . "<td>{$date}</td>"
           . "<td><a href=\"{$edit}\" class=\"button button-small\">Review</a></td>"
           . "</tr>";
    }

    echo '</tbody></table>';

    $total = wp_count_posts('local_group')->pending ?? 0;
    if ($total > 10) {
        $url = admin_url('edit.php?post_type=local_group&post_status=pending');
        printf('<p><a href="%s">View all %d pending referrals &rarr;</a></p>', $url, $total);
    }
}

// ─── Pending Community Projects: Menu Bubble + Dashboard Widget ─────

/**
 * Add a pending-count bubble to the Community Projects menu item.
 */
add_action('admin_menu', function () {
    global $menu, $submenu;

    $count = wp_count_posts('community_project')->pending ?? 0;
    if ($count < 1) {
        return;
    }

    $bubble = sprintf(
        ' <span class="awaiting-mod update-plugins count-%1$d"><span class="pending-count">%1$d</span></span>',
        $count
    );

    // Bubble the parent "Projects" item (community_project lives under
    // cdcf-projects per its show_in_menu, NOT cdcf-community).
    foreach ($menu as &$item) {
        if ($item[2] === 'cdcf-projects') {
            $item[0] .= $bubble;
            break;
        }
    }
    unset($item);

    // Bubble the Community Projects submenu entry
    if (!empty($submenu['cdcf-projects'])) {
        foreach ($submenu['cdcf-projects'] as &$sub) {
            if ($sub[2] === 'edit.php?post_type=community_project') {
                $sub[0] .= $bubble;
                break;
            }
        }
    }
}, 50);

/**
 * Dashboard widget showing pending community project referrals.
 */
add_action('wp_dashboard_setup', function () {
    $count = wp_count_posts('community_project')->pending ?? 0;
    if ($count < 1) {
        return;
    }

    wp_add_dashboard_widget(
        'cdcf_pending_community_projects',
        sprintf('Community Project Referrals Under Council Review (%d)', $count),
        'cdcf_render_pending_community_projects_widget'
    );
});

function cdcf_render_pending_community_projects_widget(): void {
    $posts = get_posts([
        'post_type'   => 'community_project',
        'post_status' => 'pending',
        'numberposts' => 10,
        'orderby'     => 'date',
        'order'       => 'DESC',
    ]);

    if (empty($posts)) {
        echo '<p>No referrals under council review.</p>';
        return;
    }

    echo '<p>These referrals are under council review. Publishing one here closes its review.</p>';

    echo '<table class="widefat striped"><thead><tr>'
       . '<th>Project</th><th>Submitted by</th><th>Date</th><th></th>'
       . '</tr></thead><tbody>';

    foreach ($posts as $post) {
        $name  = esc_html(get_post_meta($post->ID, '_referral_submitter_name', true));
        $email = esc_html(get_post_meta($post->ID, '_referral_submitter_email', true));
        $date  = get_the_date('M j, Y', $post);
        $review = esc_url(cdcf_review_workspace_url($post->ID, 'en'));
        $title = esc_html($post->post_title);

        $submitter = $name;
        if ($email) {
            $submitter .= $name ? " ({$email})" : $email;
        }

        echo "<tr>"
           . "<td><strong>{$title}</strong></td>"
           . "<td>{$submitter}</td>"
           . "<td>{$date}</td>"
           . "<td><a href=\"{$review}\" class=\"button button-small\" target=\"_blank\" rel=\"noopener\">Open review</a></td>"
           . "</tr>";
    }

    echo '</tbody></table>';

    $total = wp_count_posts('community_project')->pending ?? 0;
    if ($total > 10) {
        $frontend = defined('CDCF_FRONTEND_URL') ? (string) CDCF_FRONTEND_URL : 'http://localhost:3000';
        printf(
            '<p><a href="%s" target="_blank" rel="noopener">See all %d in the review workspace &rarr;</a></p>',
            esc_url(rtrim($frontend, '/') . '/review'),
            (int) $total
        );
    }
}

// ─── Restore Public Submissions to Pending on Untrash ────────────────

// cdcf_repend_submission_on_untrash() lives in includes/admin/submission-lifecycle.php
add_action('transition_post_status', 'cdcf_repend_submission_on_untrash', 10, 3);

// ─── Auto-Translate Public Submissions on Approval ───────────────────
//
// When an admin publishes a public-submission post (project,
// community_project, or local_group whose source has submitter meta),
// the hook below creates draft sibling posts in it/es/fr/pt/de, links
// them via Polylang, and enqueues background AI translations. The
// existing worker (cdcf_process_translation) auto-publishes each
// translation when its source is `publish`.
//
// Helpers + callback live in includes/admin/submission-lifecycle.php
// (required above). Priority 20 here so it runs after all priority-10
// hooks (sitemap revalidation and the untrash/re-pend hook).
add_action('transition_post_status', 'cdcf_enqueue_translations_on_publish', 20, 3);

// ─── Auto-Link Public Referrals to Parent Page on Publish ────────────
//
// When a community_project or local_group referral (or any of its
// auto-translated siblings) transitions to publish, link it into the
// matching-language parent page's relationship field — same end state
// the admin CREATE endpoints reach inline. Without this, an admin
// approves a referral but the post never surfaces on the frontend.
//
// Priority 25 so it runs after the priority-20 enqueue-translations
// hook (the new EN-source publish first creates the sibling drafts,
// then each sibling's later publish-transition fires this hook to do
// its own parent-page link).
add_action('transition_post_status', 'cdcf_link_referral_on_publish', 25, 3);

// ─── Propagate Project Tags to Translated Sibling on Publish ─────────
//
// When a translated `project` or `community_project` sibling is
// promoted to publish by the auto-translation worker, mirror the EN
// source's project_tag terms onto it — OpenAI-translating tag names
// and reusing Polylang sibling terms when they exist. Without this,
// the translation worker delivers translated title+content but no
// tags, so translated posts render with an empty tag row on the
// frontend even though the EN source is properly tagged.
//
// Priority 30 so it runs after both the priority-20 enqueue-
// translations hook and the priority-25 link-on-publish hook above.
// Callback lives in includes/admin/term-propagation.php.
add_action('transition_post_status', 'cdcf_propagate_project_tags_on_publish', 30, 3);

// ─── Project Submission: Meta Box ────────────────────────────────────

/**
 * Show submitter info + repo URLs on the project edit screen.
 */
add_action('add_meta_boxes_project', function () {
    $post_id   = get_the_ID();
    $source_id = cdcf_get_source_post_id($post_id);
    $name  = get_post_meta($source_id, '_submission_submitter_name', true);
    $email = get_post_meta($source_id, '_submission_submitter_email', true);

    // Only show the meta box if the source post was submitted via the public form.
    if (!$name && !$email) {
        return;
    }

    add_meta_box(
        'cdcf_project_submitter',
        'Submitted by',
        'cdcf_render_project_submitter_meta_box',
        'project',
        'side',
        'high'
    );
});

function cdcf_render_project_submitter_meta_box(WP_Post $post): void {
    $source_id = cdcf_get_source_post_id($post->ID);
    $name      = esc_html(get_post_meta($source_id, '_submission_submitter_name', true));
    $email     = esc_html(get_post_meta($source_id, '_submission_submitter_email', true));
    $repo_json = get_post_meta($source_id, '_submission_repo_urls', true);

    if ($name) {
        echo "<p><strong>{$name}</strong></p>";
    }
    if ($email) {
        printf('<p><a href="mailto:%1$s">%1$s</a></p>', $email);
    }
    if ($repo_json) {
        $repos = json_decode($repo_json, true);
        if (is_array($repos) && count($repos) > 1) {
            echo '<p style="margin-top:8px"><strong>Additional Repository URLs:</strong></p><ul style="margin:4px 0 0 16px;list-style:disc">';
            // Skip the first URL since it's already in the ACF project_repo_url field.
            foreach (array_slice($repos, 1) as $repo) {
                $safe = esc_url($repo);
                printf('<li><a href="%1$s" target="_blank" rel="noopener">%1$s</a></li>', $safe);
            }
            echo '</ul>';
        }
    }
}

// ─── Pending Projects: Menu Bubble + Dashboard Widget ────────────────

/**
 * Add a pending-count bubble to the Projects menu item.
 */
add_action('admin_menu', function () {
    global $menu, $submenu;

    $count = wp_count_posts('project')->pending ?? 0;
    if ($count < 1) {
        return;
    }

    $bubble = sprintf(
        ' <span class="awaiting-mod update-plugins count-%1$d"><span class="pending-count">%1$d</span></span>',
        $count
    );

    foreach ($menu as &$item) {
        if ($item[2] === 'cdcf-projects') {
            $item[0] .= $bubble;
            break;
        }
    }
    unset($item);

    if (!empty($submenu['cdcf-projects'])) {
        foreach ($submenu['cdcf-projects'] as &$sub) {
            if ($sub[2] === 'edit.php?post_type=project') {
                $sub[0] .= $bubble;
                break;
            }
        }
    }
}, 50);

/**
 * Dashboard widget showing pending project submissions.
 */
add_action('wp_dashboard_setup', function () {
    $count = wp_count_posts('project')->pending ?? 0;
    if ($count < 1) {
        return;
    }

    wp_add_dashboard_widget(
        'cdcf_pending_projects',
        sprintf('Pending Project Submissions (%d)', $count),
        'cdcf_render_pending_projects_widget'
    );
});

function cdcf_render_pending_projects_widget(): void {
    $posts = get_posts([
        'post_type'   => 'project',
        'post_status' => 'pending',
        'numberposts' => 10,
        'orderby'     => 'date',
        'order'       => 'DESC',
    ]);

    if (empty($posts)) {
        echo '<p>No pending project submissions.</p>';
        return;
    }

    echo '<table class="widefat striped"><thead><tr>'
       . '<th>Project</th><th>Submitted by</th><th>Date</th><th></th>'
       . '</tr></thead><tbody>';

    foreach ($posts as $post) {
        $name  = esc_html(get_post_meta($post->ID, '_submission_submitter_name', true));
        $email = esc_html(get_post_meta($post->ID, '_submission_submitter_email', true));
        $date  = get_the_date('M j, Y', $post);
        $edit  = get_edit_post_link($post->ID);
        $title = esc_html($post->post_title);

        $submitter = $name;
        if ($email) {
            $submitter .= $name ? " ({$email})" : $email;
        }

        echo "<tr>"
           . "<td><strong>{$title}</strong></td>"
           . "<td>{$submitter}</td>"
           . "<td>{$date}</td>"
           . "<td><a href=\"{$edit}\" class=\"button button-small\">Review</a></td>"
           . "</tr>";
    }

    echo '</tbody></table>';

    $total = wp_count_posts('project')->pending ?? 0;
    if ($total > 10) {
        $url = admin_url('edit.php?post_type=project&post_status=pending');
        printf('<p><a href="%s">View all %d pending submissions &rarr;</a></p>', $url, $total);
    }
}
