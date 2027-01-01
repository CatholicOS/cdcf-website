<?php

declare(strict_types=1);

use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\TestWith;

/** Tests for includes/comments/comments.php: deciding, deleting and names. */
final class CommentDecisionsTest extends CommentsTestCase
{
    private function state(int $id): ?string
    {
        return isset($this->comments->rows[$id]) ? $this->comments->rows[$id]->comment_approved : null;
    }

    #[TestWith(['0', 'approve', '1'])]
    #[TestWith(['0', 'reject', 'trash'])]
    #[TestWith(['0', 'spam', 'spam'])]
    #[TestWith(['1', 'spam', 'spam'])]
    public function test_decisions(string $from, string $action, string $to): void
    {
        foreach ([self::ANN, self::ED] as $moderator) {
            $id = $this->comments->add(self::RITA, self::ARTICLE, $from);
            $this->assertTrue(cdcf_moderate_comment($moderator, $id, $action));
            $this->assertSame($to, $this->state($id));
        }
        $this->assertContains('get:cdcf_comment_decision_1', $this->db->locks);
    }

    #[TestWith(['1', 'approve'])]
    #[TestWith(['1', 'reject'])]
    #[TestWith(['trash', 'approve'])]
    #[TestWith(['spam', 'spam'])]
    public function test_a_second_decision_is_told_so(string $now, string $action): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, $now);
        $this->assertRefused(409, 'already_decided', cdcf_moderate_comment(self::ED, $id, $action));
        $this->assertSame($now, $this->state($id));
    }

    public function test_only_moderators_decide(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, '0');
        foreach ([self::RITA, self::SAM] as $user) {
            $this->assertRefused(403, 'comment_forbidden', cdcf_moderate_comment($user, $id, 'approve'));
        }
        $this->assertRefused(404, 'comment_not_found', cdcf_moderate_comment(self::ED, 999, 'approve'));
        $this->assertSame('0', $this->state($id));
    }

    public function test_a_decision_that_is_not_saved_is_reported(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, '0');
        $this->comments->failStatus = true;
        $this->assertRefused(500, 'comment_not_saved', cdcf_moderate_comment(self::ED, $id, 'approve'));
    }

    /** wp-admin does not take turns with the website. */
    public function test_an_approval_does_not_undo_a_decision_made_in_wp_admin_meanwhile(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, '0');
        $this->comments->onPublish = fn(int $id) => $this->comments->setStatus($id, 'spam');
        $this->assertRefused(409, 'already_decided', cdcf_moderate_comment(self::ED, $id, 'approve'));
        $this->assertSame('spam', $this->state($id));
        $this->assertSame('1', $this->userMeta[self::RITA]['_cdcf_comments_distrusted'], 'their next one waits');
    }

    /** Its effects come after the approval itself, and must not undo those of the later decision. */
    public function test_spam_marked_right_after_an_approval_keeps_its_effect(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, '0');
        Functions\when('wp_update_comment_count')->alias(function () use ($id): void {
            $this->comments->setStatus($id, 'spam');
        });
        $this->assertTrue(cdcf_moderate_comment(self::ED, $id, 'approve'));
        $this->assertSame('spam', $this->state($id));
        $this->assertSame('1', $this->userMeta[self::RITA]['_cdcf_comments_distrusted'] ?? '');
    }

    #[TestWith(['0'])]
    #[TestWith(['1'])]
    public function test_a_writer_erases_their_own(string $status): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, $status);
        $this->assertTrue(cdcf_remove_comment(self::RITA, $id));
        $this->assertNull($this->state($id));
    }

    public function test_a_moderator_removes_to_the_trash(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE);
        $this->assertTrue(cdcf_remove_comment(self::ANN, $id));
        $this->assertSame('trash', $this->state($id));
    }

    /** These routes are for the comments of articles; others are WordPress's. */
    public function test_a_comment_on_something_else_is_left_alone(): void
    {
        $this->posts[8] = $this->post(8, 'publish', 'page');
        $id = $this->comments->add(self::RITA, 8, '0');
        foreach ([self::ANN, self::ED] as $who) {
            $this->assertRefused(404, 'comment_not_found', cdcf_moderate_comment($who, $id, 'approve'));
            $this->assertRefused(404, 'comment_not_found', cdcf_remove_comment($who, $id));
        }
        $this->assertRefused(404, 'comment_not_found', cdcf_remove_comment(self::RITA, $id));
        $this->assertSame('0', $this->state($id));
    }

    public function test_others_remove_nothing(): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE);
        $this->assertRefused(403, 'comment_forbidden', cdcf_remove_comment(self::SAM, $id));
        $gone = $this->comments->add(self::RITA, self::ARTICLE, 'spam');
        $this->assertRefused(404, 'comment_not_found', cdcf_remove_comment(self::RITA, $gone));
        $this->assertSame(['1', 'spam'], [$this->state($id), $this->state($gone)]);
    }

    public function test_choosing_a_public_name(): void
    {
        $saved = [];
        Functions\when('wp_update_user')->alias(static function (array $user) use (&$saved): int {
            $saved[] = $user;
            return $user['ID'];
        });
        $this->assertSame("Nina O'Hara", cdcf_set_public_name(self::UNNAMED, "  Nina   O'Hara "));
        $this->assertSame([['ID' => self::UNNAMED, 'display_name' => "Nina O\\'Hara"]], $saved);
    }

    #[TestWith(['N'])]
    #[TestWith(['nina@example.org'])]
    #[TestWith(['Buy https://a.org'])]
    public function test_a_name_that_will_not_do(string $name): void
    {
        $this->assertRefused(400, 'invalid_name', cdcf_set_public_name(self::UNNAMED, $name));
        $this->assertRefused(400, 'invalid_name', cdcf_set_public_name(self::UNNAMED, str_repeat('é', 61)));
    }

    public function test_a_public_name_is_not_changed_here(): void
    {
        $this->assertRefused(409, 'name_already_set', cdcf_set_public_name(self::RITA, 'Somebody'));
    }

    /** wp-admin's edit form changes the status without noting when. */
    #[TestWith(['spam'])]
    #[TestWith(['trash'])]
    public function test_the_time_of_every_decision_is_noted(string $status): void
    {
        $id = $this->comments->add(self::RITA, self::ARTICLE, '1', ['_wp_trash_meta_time' => '5']);
        $this->comments->setStatus($id, $status);
        $this->assertEqualsWithDelta(time(), (int) $this->comments->meta[$id]['_wp_trash_meta_time'], 2);
        $this->comments->meta[$id]['_wp_trash_meta_time'] = '5';
        $this->comments->setStatus($id, '1');
        $this->assertSame('5', $this->comments->meta[$id]['_wp_trash_meta_time'], 'only when put aside');
    }

    private function keepOptions(): void
    {
        $options = [];
        Functions\when('get_option')->alias(static function (string $n) use (&$options) {
            return $options[$n] ?? false;
        });
        Functions\when('update_option')->alias(static function (string $n, $v) use (&$options): bool {
            $options[$n] = $v;
            return true;
        });
    }

    public function test_one_restored_meanwhile_is_not_erased(): void
    {
        $this->keepOptions();
        $old = ['_wp_trash_meta_time' => '1'];
        [$restored, $again, $gone] = array_map(fn(): int => $this->comments->add(self::RITA, self::ARTICLE, 'spam', $old), [1, 2, 3]);
        $this->comments->onFresh = function (int $id) use ($restored, $again): void {
            if ($id === $restored) {
                $this->comments->rows[$id]->comment_approved = '1';
            } elseif ($id === $again) {
                $this->comments->meta[$id]['_wp_trash_meta_time'] = (string) time();
            }
        };
        cdcf_erase_old_comments();
        $this->assertSame([$restored, $again], array_keys($this->comments->rows));
        $this->assertContains("get:cdcf_comment_decision_{$gone}", $this->db->locks);
    }

    public function test_an_erasure_that_failed_is_tried_again_the_same_day(): void
    {
        $this->keepOptions();
        $id = $this->comments->add(self::RITA, self::ARTICLE, 'spam', ['_wp_trash_meta_time' => '1']);
        $this->comments->failDelete = true;
        cdcf_erase_old_comments();
        $this->assertSame('spam', $this->state($id));
        $this->assertSame('1', $this->comments->meta[$id]['_wp_trash_meta_time'], 'the 30 days do not start again');
        $this->comments->failDelete = false;
        cdcf_erase_old_comments();
        $this->assertNull($this->state($id));
    }

    public function test_one_without_a_time_is_erased_30_days_from_now(): void
    {
        $this->keepOptions();
        $id = $this->comments->add(self::RITA, self::ARTICLE, 'spam');
        cdcf_erase_old_comments();
        $this->assertSame('spam', $this->state($id));
        $this->assertEqualsWithDelta(time(), (int) $this->comments->meta[$id]['_wp_trash_meta_time'], 2);
    }

    public function test_spam_and_rejected_comments_are_erased_after_30_days(): void
    {
        $this->keepOptions();
        $ids = [];
        foreach (['spam', 'trash', '1'] as $status) {
            foreach ([29, 31] as $days) {
                $ids[] = $this->comments->add(self::RITA, self::ARTICLE, $status, ['_wp_trash_meta_time' => (string) (time() - $days * 86400)], 90 * 86400);
            }
        }
        cdcf_erase_old_comments();
        $this->assertSame([$ids[0], $ids[2], $ids[4], $ids[5]], array_keys($this->comments->rows));

        $again = $this->comments->add(self::RITA, self::ARTICLE, 'spam', ['_wp_trash_meta_time' => '1']);
        cdcf_erase_old_comments();
        $this->assertSame('spam', $this->state($again), 'once a day is enough');
    }

    public function test_old_comments_on_other_things_are_not_erased(): void
    {
        $this->keepOptions();
        $this->posts[8] = $this->post(8, 'publish', 'page');
        $id = $this->comments->add(self::RITA, 8, 'spam', ['_wp_trash_meta_time' => '1']);
        cdcf_erase_old_comments();
        $this->assertSame('spam', $this->state($id));
    }

    public function test_a_deleted_accounts_comments_stay_without_it(): void
    {
        $this->db->results = [['4', '5']];
        cdcf_anonymise_comments(self::RITA);
        $update = end($this->db->queries);
        $this->assertStringStartsWith("UPDATE wp_comments SET user_id = 0, comment_author = ''", $update);
        $this->assertStringEndsWith('WHERE user_id = 3', $update);
        $this->assertStringNotContainsString('comment_content', $update);
    }
}
