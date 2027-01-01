<?php
/**
 * What the theme's own tables hold about an account goes with the account:
 * its phone notification devices and its notices. WordPress removes the user
 * meta itself. Review entries and events stay: they are the record of a
 * decision.
 */

defined('ABSPATH') || exit;

/** When rows of accounts that no longer exist were last removed. */
const CDCF_ORPHANS_REMOVED_OPTION = 'cdcf_account_orphans_removed';

/** @return list<string> Tables with one owner, `user_id`, per row. */
function cdcf_account_tables(): array {
    return [cdcf_push_table(), cdcf_notifications_table(), cdcf_review_table('notifications')];
}

/** `deleted_user`. */
function cdcf_delete_account_data(int $user_id): void {
    global $wpdb;
    foreach (cdcf_account_tables() as $table) {
        if ($wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE user_id = %d", $user_id)) === false) {
            // Left to cdcf_remove_account_orphans().
            error_log("[cdcf-account] rows of deleted user {$user_id} could not be removed from {$table}");
        }
    }
}

/**
 * Remove the rows of accounts that no longer exist, once a day: those of
 * accounts deleted before this existed, those a deletion could not remove, and
 * those a request under way wrote after it. Their comments stay, without the
 * account. On `cdcf_daily` and on `admin_init`, after the tables are created; a
 * failure is tried again on the next visit.
 */
function cdcf_remove_account_orphans(): void {
    if ((int) get_option(CDCF_ORPHANS_REMOVED_OPTION) > time() - DAY_IN_SECONDS) {
        return;
    }
    global $wpdb;
    $done = true;
    foreach (cdcf_account_tables() as $table) {
        if ($wpdb->query(
            "DELETE FROM {$table} WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT ID FROM {$wpdb->users})"
        ) === false) {
            $done = false;
        }
    }
    if (cdcf_anonymise_orphaned_comments() && $done) {
        update_option(CDCF_ORPHANS_REMOVED_OPTION, time());
    }
}
