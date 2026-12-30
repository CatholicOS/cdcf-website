<?php
/**
 * REST route handler for /cdcf/v1/refer-community-project.
 *
 * Sibling of /cdcf/v1/refer-local-group: same verification-code flow,
 * different target CPT (`community_project`) and different optional
 * ACF fields (category / project_url / github_url) plus the
 * project_tag taxonomy assignment.
 *
 * Extracted from functions.php so the body can be unit-tested with
 * Brain Monkey + Mockery.
 */

if (defined('ABSPATH') === false) {
    return;
}

function cdcf_rest_refer_community_project(WP_REST_Request $request) {
    // Resolve + validate the submission content language up front so we
    // refuse tampered values before any side effects.
    $language = cdcf_validate_submission_language($request['language']);
    if (is_wp_error($language)) {
        return $language;
    }

    // Rate limiting via transients: 3 submissions per hour per IP (defense-in-depth).
    $ip = cdcf_request_client_ip($request); // the visitor, not the Next.js server
    $transient_key = 'cdcf_refer_cp_' . md5($ip);
    $count = (int) get_transient($transient_key);

    if ($count >= 3) {
        return new WP_Error(
            'rate_limited',
            'Too many submissions. Please try again later.',
            ['status' => 429]
        );
    }

    set_transient($transient_key, $count + 1, HOUR_IN_SECONDS);

    // IP DNSBL check.
    if (cdcf_check_ip_rbl($ip)) {
        return new WP_Error('forbidden', 'Request blocked.', ['status' => 403]);
    }

    // Validate email format.
    if (!is_email($request['submitter_email'])) {
        return new WP_Error('invalid_email', 'Please provide a valid email address.', ['status' => 400]);
    }

    // Disposable email check.
    if (cdcf_is_disposable_email($request['submitter_email'])) {
        return new WP_Error('disposable_email', 'Please use a permanent email address.', ['status' => 400]);
    }

    // Content spam scoring — silent success so bots don't adapt.
    if (cdcf_is_spam_content($request['description'] . ' ' . $request['project_name'])) {
        return rest_ensure_response(['success' => true, 'post_id' => 0]);
    }

    // Verify email verification code.
    $email    = $request['submitter_email'];
    $code_key = 'cdcf_email_code_' . md5($email);
    $stored   = get_transient($code_key);

    if (!$stored) {
        return new WP_Error('code_expired', 'Verification code has expired. Please request a new one.', ['status' => 400]);
    }

    if ($stored['attempts'] >= 5) {
        delete_transient($code_key);
        return new WP_Error('too_many_attempts', 'Too many incorrect attempts. Please request a new code.', ['status' => 429]);
    }

    if ($request['verification_code'] !== $stored['code']) {
        $stored['attempts']++;
        set_transient($code_key, $stored, 600);
        return new WP_Error('invalid_code', 'Invalid verification code. Please check and try again.', ['status' => 400]);
    }

    // Code is valid — delete it (single use).
    delete_transient($code_key);

    // Create a pending community_project post.
    $post_id = wp_insert_post([
        'post_type'    => 'community_project',
        'post_status'  => 'pending',
        'post_title'   => $request['project_name'],
        'post_content' => $request['description'],
    ]);

    if (is_wp_error($post_id) || !$post_id) {
        return new WP_Error('insert_failed', 'Failed to create referral.', ['status' => 500]);
    }

    // Tag the post with its submission content language so Polylang
    // can link translations later. Defaults to 'en' for legacy callers
    // that don't send the field; see cdcf_validate_submission_language.
    if (function_exists('pll_set_post_language')) {
        pll_set_post_language($post_id, $language);
    }

    // Set ACF fields if ACF is active.
    if (function_exists('update_field')) {
        if ($request['category']) {
            update_field('project_category', $request['category'], $post_id);
        }
        if ($request['project_url']) {
            update_field('project_url', $request['project_url'], $post_id);
        }
        if ($request['github_url']) {
            update_field('project_github_url', $request['github_url'], $post_id);
        }
    }

    // Assign project tags.
    $tags = array_filter(array_map('sanitize_text_field', (array) $request['tags']));
    if (!empty($tags)) {
        wp_set_object_terms($post_id, $tags, 'project_tag');
    }

    // Store submitter info as private post meta.
    update_post_meta($post_id, '_referral_submitter_name', $request['submitter_name']);
    update_post_meta($post_id, '_referral_submitter_email', $request['submitter_email']);

    // Hand the referral to the councils (see includes/review/), then
    // confirm to the referrer (their address was verified by code above).
    update_post_meta($post_id, CDCF_REVIEW_STAGE_META, 'in_review');
    cdcf_review_record_event((int) $post_id, 'submission_received', null);
    cdcf_review_send_submitter_email((int) $post_id, 'confirmation');

    // For council members who read another language; only when the form said
    // so, which one opened before an update did not.
    if (!empty($request['translation_notice'])) {
        cdcf_review_queue_translations((int) $post_id);
    }

    // Send admin notification email.
    $admin_email = get_option('admin_email');
    $review_link = cdcf_review_workspace_url((int) $post_id, 'en');
    $subject     = sprintf('[CDCF] New Community Project Referral: %s', $request['project_name']);
    $body        = sprintf(
        "A new community project referral has been submitted and is now under council review.\n\n" .
        "Project Name: %s\n" .
        "Category: %s\n" .
        "Project URL: %s\n" .
        "GitHub URL: %s\n" .
        "Description:\n%s\n\n" .
        "Submitted by: %s (%s)\n\n" .
        "Follow the review here:\n%s",
        $request['project_name'],
        $request['category'] ?: '(not provided)',
        $request['project_url'] ?: '(not provided)',
        $request['github_url'] ?: '(not provided)',
        $request['description'],
        $request['submitter_name'],
        $request['submitter_email'],
        $review_link
    );

    wp_mail($admin_email, $subject, $body);

    return rest_ensure_response([
        'success' => true,
        'post_id' => $post_id,
    ]);
}
