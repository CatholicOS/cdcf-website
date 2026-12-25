<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/** Tests for includes/handlers/my-articles.php. */
final class MyArticlesTest extends TestCase
{
    private FakeWpdb $wpdb;
    /** @var array<int, WP_Post> */
    private array $posts = [];
    /** @var array<string, mixed> */
    private array $meta = [];
    /** @var array<int, int> */
    private array $covers = [];
    /** @var list<string> capabilities the caller lacks */
    private array $denied = [];
    /** @var list<int> */
    private array $translated = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $GLOBALS['wpdb'] = $this->wpdb = new FakeWpdb();
        $this->wpdb->grantLocks = true;
        $this->posts = $this->meta = $this->covers = $this->denied = $this->translated = [];
        Functions\when('get_current_user_id')->justReturn(7);
        Functions\when('current_user_can')->alias(fn(string $cap) => !in_array($cap, $this->denied, true));
        Functions\when('get_post')->alias(fn(int $id) => $this->posts[$id] ?? null);
        Functions\when('get_post_meta')->alias(fn($id, $key) => $this->meta["$id:$key"] ?? '');
        Functions\when('add_post_meta')->alias(function ($id, $key, $value, $unique): bool {
            $this->meta["$id:$key"] ??= $value;
            return $unique;
        });
        Functions\when('update_post_meta')->alias(function ($id, $key, $value): bool {
            $this->meta["$id:$key"] = $value;
            return true;
        });
        Functions\when('get_post_thumbnail_id')->alias(fn($id) => $this->covers[$id] ?? 0);
        Functions\when('set_post_thumbnail')->alias(function ($id, $cover): bool {
            $this->covers[$id] = $cover;
            return true;
        });
        Functions\when('delete_post_thumbnail')->alias(function ($id): bool {
            unset($this->covers[$id]);
            return true;
        });
        Functions\when('wp_attachment_is_image')->alias(static fn(int $id) => $id === 90);
        Functions\when('wp_get_attachment_image_url')->alias(static fn(int $id) => "https://cms.example.org/$id.jpg");
        Functions\when('wp_json_encode')->alias('json_encode');
        Functions\when('wp_strip_all_tags')->alias('strip_tags');
        Functions\when('sanitize_text_field')->alias('strip_tags');
        Functions\when('sanitize_textarea_field')->alias('strip_tags');
        Functions\when('wp_slash')->returnArg(1);
        Functions\when('clean_post_cache')->justReturn(null);
        Functions\when('get_post_modified_time')->justReturn('2026-12-25T00:00:00+00:00');
        Functions\when('get_edit_post_link')->justReturn('https://cms.example.org/edit');
        Functions\when('get_permalink')->justReturn('https://www.example.org/blog/x');
        Functions\when('cdcf_new_article_language')->justReturn('it');
        Functions\when('rest_ensure_response')->returnArg(1);
        Functions\when('delete_post_meta')->alias(function ($id, $key): bool {
            unset($this->meta["$id:$key"]);
            return true;
        });
        Functions\when('rest_parse_date')->alias(static fn(string $d) => preg_match('/^\d{4}-\d\d-\d\dT/', $d) ? strtotime($d) : false);
        Functions\when('get_date_from_gmt')->returnArg(1);
        Functions\when('wp_update_post')->alias(function (array $data): int {
            foreach (array_diff_key($data, ['post_date' => 1, 'edit_date' => 1]) as $key => $value) {
                $this->posts[$data['ID']]->$key = $value;
            }
            return $data['ID'];
        });
        Functions\when('cdcf_translate_all_caller_denied')->justReturn(null);
        Functions\when('cdcf_enqueue_all_translations')->alias(function (int $id): array {
            $this->translated[] = $id;
            return ['source_lang' => 'it', 'queued' => ['en', 'de'], 'errors' => []];
        });
        Functions\when('pll_languages_list')->justReturn(['it', 'en', 'de']);
        Functions\when('get_post_status')->alias(fn(int $id) => $this->posts[$id]->post_status);
        Functions\when('redis_queue')->justReturn((object) ['queue_manager' => new class {
            public function enqueue(): int
            {
                return 1;
            }
        }]);
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function article(array $over = [], bool $web = true): WP_Post
    {
        $post = new WP_Post();
        foreach ($over + ['ID' => 5, 'post_title' => 'T', 'post_content' => '<p>x</p>', 'post_status' => 'draft', 'post_author' => 7] as $key => $value) {
            $post->$key = $value;
        }
        $this->posts[$post->ID] = $post;
        if ($web) {
            $this->meta["{$post->ID}:" . CDCF_WEB_EDITOR_META] = cdcf_article_hash($post->post_content);
        }
        return $post;
    }

    private function request(array $params): WP_REST_Request
    {
        $r = new WP_REST_Request();
        foreach ($params as $key => $value) {
            $r->set_param($key, $value);
        }
        return $r;
    }

    private function save(array $over = []): mixed
    {
        return cdcf_rest_my_articles_update($this->request($over + [
            'id' => 5, 'version' => cdcf_article_version($this->posts[5]), 'title' => 'New', 'content' => '<p>new</p>',
            'excerpt' => 'e', 'cover_id' => 0, 'action' => 'save', 'publish_at' => '', 'translate' => false,
        ]));
    }

    private function refusal(mixed $answer): array
    {
        $this->assertInstanceOf(WP_Error::class, $answer);
        return [$answer->get_error_code(), $answer->get_error_data()['status']];
    }

    public function test_only_the_author_s_own_article_can_be_read(): void
    {
        $get = fn() => cdcf_rest_my_articles_get($this->request(['id' => 5]));
        $this->assertSame(['article_not_found', 404], $this->refusal($get()));
        foreach ([['post_author' => 8], ['post_type' => 'page'], ['post_status' => 'trash']] as $over) {
            $this->article($over);
            $this->assertSame(['article_not_found', 404], $this->refusal($get()));
        }
        $this->article(['post_title' => 'Faith &amp; code']);
        $this->assertSame(['Faith & code', '<p>x</p>'], [$get()['title'], $get()['content']]);
        $this->denied = ['edit_post'];
        $this->assertSame(['article_forbidden', 403], $this->refusal($get()));
    }

    public function test_a_copy_of_a_substack_post_is_not_editable_here(): void
    {
        $post = $this->article();
        $this->meta['5:substack_url'] = 'https://example.substack.com/p/x';
        $this->assertSame([true, false], [cdcf_present_my_article($post)['substack'], cdcf_present_my_article($post)['editable']]);
        $this->assertSame(['edit_on_substack', 409], $this->refusal(cdcf_rest_my_articles_get($this->request(['id' => 5]))));
        $this->assertSame(['edit_on_substack', 409], $this->refusal($this->save(['lossless' => true])));
    }

    public function test_an_article_from_wordpress_is_saved_only_when_nothing_is_lost(): void
    {
        $post = $this->article();
        $post->post_content = '<!-- wp:gallery -->';

        $read = cdcf_rest_my_articles_get($this->request(['id' => 5]));
        $this->assertSame([true, false], [$read['editable'], $read['web_edited']]);
        $this->assertSame(['edit_in_wordpress', 409], $this->refusal($this->save()));
        $this->article([], false);
        $this->meta = [];
        $this->assertSame(['edit_in_wordpress', 409], $this->refusal($this->save()));

        $this->assertTrue($this->save(['lossless' => true])['web_edited']);
        $this->assertSame('New', $this->save()['title'], 'as any other from then on');
    }

    public function test_a_save_stores_the_draft_and_stays_editable(): void
    {
        $this->article();
        $before = cdcf_article_version($this->posts[5]);

        $saved = $this->save(['cover_id' => 90]);

        $this->assertSame(['New', '<p>new</p>', 'draft', true], [$saved['title'], $saved['content'], $saved['status'], $saved['editable']]);
        $this->assertSame(90, $saved['cover']['id']);
        $this->assertNotSame($before, $saved['version']);
        $this->assertSame([], $this->translated);
        $this->assertSame(['get:cdcf_my_article_5', 'release:cdcf_my_article_5'], $this->wpdb->locks);
    }

    public function test_a_title_and_excerpt_not_changed_keep_their_formatting(): void
    {
        $this->article(['post_title' => 'On <em>Laudato si</em>', 'post_excerpt' => 'Faith &amp; <a href="/x">code</a>']);
        $this->save(['title' => 'On Laudato si', 'excerpt' => 'Faith & code']);
        $this->assertSame(['On <em>Laudato si</em>', 'Faith &amp; <a href="/x">code</a>'], [$this->posts[5]->post_title, $this->posts[5]->post_excerpt]);
        $this->save(['title' => 'On Laudato', 'excerpt' => '']);
        $this->assertSame(['On Laudato', ''], [$this->posts[5]->post_title, $this->posts[5]->post_excerpt]);
    }

    public function test_a_draft_can_be_emptied_and_nothing_else(): void
    {
        $this->article();
        $allowed = null;
        Functions\when('wp_update_post')->alias(function (array $data) use (&$allowed): int {
            $allowed = has_filter('wp_insert_post_empty_content', '__return_false') !== false;
            return $data['ID'];
        });
        $this->save(['title' => '', 'content' => '', 'excerpt' => '']);
        $this->assertTrue($allowed);
        $this->assertFalse(has_filter('wp_insert_post_empty_content', '__return_false'));
        $this->save(['action' => 'publish']);
        $this->assertFalse($allowed);
    }

    public function test_a_failed_save_leaves_the_cover_and_the_translation_choice(): void
    {
        $this->article(['post_status' => 'future', 'post_date_gmt' => '2099-01-01 00:00:00']);
        $this->covers[5] = 90;
        $this->meta['5:' . CDCF_TRANSLATE_ON_PUBLISH_META] = '1';
        $before = cdcf_article_version($this->posts[5]);
        Functions\when('wp_update_post')->justReturn(new WP_Error('db', 'Down'));

        $this->assertSame(['article_not_saved', 500], $this->refusal($this->save()));
        $this->assertSame([5 => 90], $this->covers);
        $this->assertSame($before, cdcf_article_version($this->posts[5]));
    }

    public function test_the_translation_choice_is_part_of_the_version(): void
    {
        $this->article(['post_status' => 'future', 'post_date_gmt' => '2099-01-01 00:00:00']);
        $before = cdcf_article_version($this->posts[5]);
        $this->save(['title' => 'T', 'content' => '<p>x</p>', 'excerpt' => '', 'translate' => true]);
        $this->assertNotSame($before, cdcf_article_version($this->posts[5]));
    }

    public function test_languages_still_to_be_queued_survive_a_plain_save_only(): void
    {
        $this->article(['post_status' => 'publish']);
        $key = '5:' . CDCF_TRANSLATE_ON_PUBLISH_META;
        $this->meta[$key] = 'de';
        $this->save();
        $this->assertSame('de', $this->meta[$key]);
        $this->save(['translate' => true]);
        $this->assertArrayNotHasKey($key, $this->meta);
    }

    public function test_a_stale_version_or_a_busy_lock_changes_nothing(): void
    {
        $this->article();
        $this->assertSame(['article_changed', 409], $this->refusal($this->save(['version' => 'old'])));
        $this->wpdb->grantLocks = false;
        $this->wpdb->results = ['0'];
        $this->assertSame(['article_busy', 409], $this->refusal($this->save()));
        $this->assertSame('T', $this->posts[5]->post_title);
    }

    public function test_publishing_queues_the_translations_when_asked(): void
    {
        $this->article();
        $saved = $this->save(['action' => 'publish', 'translate' => true]);

        $this->assertSame(['publish', ['en', 'de'], false], [$saved['status'], $saved['queued'], $saved['translation_failed']]);
        $this->assertSame([5], $this->translated);
    }

    public function test_languages_not_accepted_are_left_for_another_try(): void
    {
        $this->article();
        Functions\when('cdcf_enqueue_all_translations')->justReturn(['source_lang' => 'it', 'queued' => ['en'], 'errors' => ['x']]);
        $saved = $this->save(['action' => 'publish', 'translate' => true]);

        $this->assertSame([['en'], true], [$saved['queued'], $saved['translation_failed']]);
        $this->assertSame('de', $this->meta['5:' . CDCF_TRANSLATE_ON_PUBLISH_META]);
    }

    public function test_a_translation_that_cannot_be_queued_does_not_undo_publishing(): void
    {
        $this->article();
        Functions\when('cdcf_enqueue_all_translations')->justReturn(new WP_Error('x', 'y'));
        $saved = $this->save(['action' => 'publish', 'translate' => true]);

        $this->assertSame(['publish', true], [$saved['status'], $saved['translation_failed']]);
    }

    public function test_a_contributor_submits_for_review_and_nothing_is_translated(): void
    {
        $this->article();
        $this->denied = ['publish_post', 'publish_posts'];

        $this->assertSame('pending', $this->save(['action' => 'publish', 'translate' => true])['status']);
        $this->assertSame([], $this->translated);
    }

    public function test_a_scheduled_article_is_translated_only_when_it_goes_public(): void
    {
        $this->article();
        $at    = time() + 3600;
        $saved = $this->save(['action' => 'schedule', 'publish_at' => gmdate('Y-m-d\TH:i:s\Z', $at), 'translate' => true]);

        $this->assertSame(['future', gmdate('Y-m-d\TH:i:s\Z', $at), true], [$saved['status'], $saved['publish_at'], $saved['translate']]);
        $this->assertSame([], $this->translated);
        $this->assertSame(['article_incomplete', 400], $this->refusal($this->save(['title' => ''])));

        $now = $this->save(['action' => 'publish', 'translate' => true]);
        $this->assertSame(['publish', '', false], [$now['status'], $now['publish_at'], $now['translate']]);
        $this->assertLessThanOrEqual(gmdate('Y-m-d H:i:s'), $this->posts[5]->post_date_gmt);
        $this->assertSame([5], $this->translated, 'once');
    }

    public function test_a_schedule_can_be_taken_back(): void
    {
        $this->article(['post_status' => 'future', 'post_date_gmt' => '2099-01-01 00:00:00']);
        $this->meta['5:' . CDCF_TRANSLATE_ON_PUBLISH_META] = '1';
        $saved = $this->save(['action' => 'draft', 'translate' => true]);

        $this->assertSame(['draft', false], [$saved['status'], $saved['translate']]);
        $this->article(['post_status' => 'publish']);
        $this->assertSame(['article_published', 409], $this->refusal($this->save(['action' => 'draft'])));
        $this->assertSame(['article_published', 409], $this->refusal($this->save(['action' => 'schedule'])));
    }

    /** Delete the article as the author sees it now; `$db` answers the transaction and the row lock. */
    private function deletion(?string $version = null, array $db = [1, '5']): mixed
    {
        $this->wpdb->results = $db;
        return cdcf_rest_my_articles_delete($this->request([
            'id' => 5, 'version' => $version ?? cdcf_article_version($this->posts[5]),
        ]));
    }

    public function test_only_a_draft_that_was_never_public_can_be_deleted(): void
    {
        $trashed = [];
        $never   = ['post_date_gmt' => '0000-00-00 00:00:00'];
        Functions\when('wp_trash_post')->alias(function (int $id) use (&$trashed): WP_Post {
            $trashed[] = $id;
            return $this->posts[$id];
        });
        $delete = $this->deletion(...);

        $post = $this->article($never);
        $version = cdcf_article_version($post);
        $post->post_author = 8;
        $this->assertNotSame($version, cdcf_article_version($post));
        $post->post_author = 7;
        $this->assertSame(['article_changed', 409], $this->refusal($delete('old')));
        foreach (['publish', 'future', 'pending'] as $status) {
            $post->post_status = $status;
            $this->assertSame(['article_not_deletable', 409], $this->refusal($delete()));
        }

        $post->post_status = 'draft';
        cdcf_remember_public_article('draft', 'future', $post);
        $this->assertTrue(cdcf_present_my_article_full($post)['deletable']);
        cdcf_remember_public_article('publish', 'draft', $post);
        $this->assertFalse(cdcf_present_my_article_full($post)['deletable']);
        $this->assertSame(['article_not_deletable', 409], $this->refusal($delete()));

        // Withdrawn after having been public before this was remembered.
        $this->meta = [];
        $post = $this->article(['post_date_gmt' => '2026-12-01 08:00:00']);
        $this->assertSame(['article_not_deletable', 409], $this->refusal($delete()));
        $this->meta['5:' . CDCF_ARTICLE_WAS_PUBLIC_META] = '0';
        $this->assertTrue(cdcf_present_my_article_full($post)['deletable']);
        cdcf_remember_public_article('draft', 'publish', $post);
        $this->assertFalse(cdcf_present_my_article_full($post)['deletable']);

        $this->meta = [];
        $this->article($never);
        $this->denied = ['delete_post'];
        $this->assertSame(['article_not_deletable', 409], $this->refusal($delete()));
        $this->article(['post_author' => 8]);
        $this->denied = [];
        $this->assertSame(['article_not_found', 404], $this->refusal($delete()));
        $this->assertSame([], $trashed);

        $this->article($never);
        $this->assertSame(['deleted' => true], $delete());
        $this->assertSame([5], $trashed);
        $this->assertSame('0', $this->meta['5:' . CDCF_ARTICLE_WAS_PUBLIC_META]);
    }

    public function test_a_change_made_in_wordpress_just_before_the_deletion_is_seen(): void
    {
        Functions\expect('wp_trash_post')->never();
        $changes = [
            'article_not_found'     => fn() => $this->posts[5]->post_author = 8,
            'article_changed'       => fn() => $this->posts[5]->post_content = '<p>more</p>',
            // Published and withdrawn: a draft again, as it was.
            'article_not_deletable' => fn() => $this->meta['5:' . CDCF_ARTICLE_WAS_PUBLIC_META] = '1',
        ];
        foreach ($changes as $code => $change) {
            $this->meta = [];
            $this->article(['post_date_gmt' => '0000-00-00 00:00:00']);
            Functions\when('clean_post_cache')->alias(function () use ($change): void {
                // Only what is read under the row lock can know of it.
                if (str_ends_with(end($this->wpdb->queries) ?: '', 'FOR UPDATE')) {
                    $change();
                }
            });
            $this->assertSame($code, $this->refusal($this->deletion())[0]);
            $this->assertSame('COMMIT', $this->lastTransactionQuery());
        }
    }

    public function test_nothing_is_deleted_without_the_row_lock(): void
    {
        Functions\expect('wp_trash_post')->never();
        $this->article(['post_date_gmt' => '0000-00-00 00:00:00']);
        $this->assertSame(['article_not_deleted', 500], $this->refusal($this->deletion(null, [false])));
        $this->assertSame('START TRANSACTION', $this->lastTransactionQuery());
        $this->assertSame(['article_busy', 409], $this->refusal($this->deletion(null, [1, null])));
    }

    public function test_a_deletion_that_was_not_committed_is_not_reported_as_done(): void
    {
        $this->article(['post_date_gmt' => '0000-00-00 00:00:00']);
        Functions\when('wp_trash_post')->alias(fn(int $id) => $this->posts[$id]);
        $this->assertSame(['article_not_deleted', 500], $this->refusal($this->deletion(null, [1, '5', false])));
        $this->assertContains('ROLLBACK', $this->wpdb->queries);
    }

    /** The last statement but for the article lock's own. */
    private function lastTransactionQuery(): string
    {
        $queries = array_filter($this->wpdb->queries, static fn(string $sql) => !str_contains($sql, '_LOCK('));
        return (string) end($queries);
    }

    public function test_a_failed_deletion_leaves_no_trace(): void
    {
        $this->article(['post_date_gmt' => '0000-00-00 00:00:00']);
        Functions\when('wp_trash_post')->alias(function (int $id): bool {
            $this->meta["$id:_wp_trash_meta_status"] = 'draft';
            $this->meta["$id:_wp_trash_meta_time"]   = 1;
            return false;
        });
        $this->assertSame(['article_not_deleted', 500], $this->refusal($this->deletion()));
        $this->assertArrayNotHasKey('5:_wp_trash_meta_status', $this->meta);
        $this->assertArrayNotHasKey('5:_wp_trash_meta_time', $this->meta);
        $this->assertContains('COMMIT', $this->wpdb->queries);
    }

    public function test_an_empty_draft_never_public_can_go_to_the_trash_and_back(): void
    {
        $this->meta['5:' . CDCF_ARTICLE_WAS_PUBLIC_META] = '0';
        $this->meta['6:' . CDCF_ARTICLE_WAS_PUBLIC_META] = '1';
        foreach (['trash' => false, 'draft' => false, 'publish' => true] as $status => $refused) {
            $this->assertSame($refused, cdcf_allow_empty_draft(true, ['ID' => 5, 'post_status' => $status]));
        }
        $this->assertTrue(cdcf_allow_empty_draft(true, ['ID' => 6, 'post_status' => 'draft']));
        $this->assertTrue(cdcf_allow_empty_draft(true, ['post_status' => 'draft']));
        $this->assertFalse(cdcf_allow_empty_draft(false, ['ID' => 6, 'post_status' => 'publish']));
    }

    public function test_a_save_in_the_last_minute_does_not_publish_early(): void
    {
        $this->article(['post_status' => 'future', 'post_date_gmt' => gmdate('Y-m-d H:i:s', time() + 90)]);
        $this->assertSame(['invalid_date', 400], $this->refusal($this->save()));
        $this->assertSame('future', $this->posts[5]->post_status);
        $this->assertSame('draft', $this->save(['action' => 'draft'])['status']);
    }

    public function test_a_schedule_needs_a_coming_time_and_the_right_to_publish(): void
    {
        $this->article();
        foreach (['', 'x', gmdate('c', time() - 5), gmdate('c', time() + 30), gmdate('c', time() + 2 * YEAR_IN_SECONDS)] as $at) {
            $this->assertSame(['invalid_date', 400], $this->refusal($this->save(['action' => 'schedule', 'publish_at' => $at])));
        }
        $this->denied = ['publish_post'];
        $this->assertSame(['article_forbidden', 403], $this->refusal($this->save(['action' => 'schedule', 'publish_at' => gmdate('c', time() + 600)])));
    }

    public function test_a_public_article_needs_a_title_and_a_text(): void
    {
        $this->article();
        foreach ([['title' => ' '], ['content' => '<p> </p>']] as $over) {
            $this->assertSame(['article_incomplete', 400], $this->refusal($this->save($over + ['action' => 'publish'])));
        }
        $this->assertSame('draft', $this->save(['title' => ''])['status'], 'a draft may be incomplete');
        $this->article(['post_status' => 'publish']);
        $this->assertSame(['article_incomplete', 400], $this->refusal($this->save(['title' => ''])));
    }

    public function test_the_cover_must_be_an_image_the_caller_may_edit(): void
    {
        $this->article();
        $this->assertSame(['invalid_cover', 400], $this->refusal($this->save(['cover_id' => 91])));
        $this->covers[5] = 90;
        $this->save();
        $this->assertSame([], $this->covers, 'removed');
    }

    public function test_a_new_article_is_an_editable_draft_in_its_language(): void
    {
        $lang = null;
        Functions\when('pll_languages_list')->justReturn(['en', 'it']);
        Functions\when('pll_set_post_language')->alias(function (int $id, string $l) use (&$lang): bool {
            $lang = [$id, $l];
            return true;
        });
        Functions\when('wp_insert_post')->alias(function (array $data): int {
            $this->assertSame(['post', 'draft', 7], [$data['post_type'], $data['post_status'], $data['post_author']]);
            return 5;
        });

        $this->assertSame(['invalid_lang', 400], $this->refusal(cdcf_rest_my_articles_create($this->request(['lang' => 'xx']))));
        $this->assertSame(['id' => 5], cdcf_rest_my_articles_create($this->request(['lang' => 'it']))->get_data());
        $this->assertSame([5, 'it'], $lang);
        $this->assertTrue(cdcf_article_is_web_edited($this->article(['post_content' => ''], false)));
        $this->assertTrue(cdcf_article_was_never_public($this->posts[5]));

        // Published in wp-admin before the creation has ended.
        $this->meta['5:' . CDCF_ARTICLE_WAS_PUBLIC_META] = '1';
        cdcf_rest_my_articles_create($this->request(['lang' => 'it']));
        $this->assertFalse(cdcf_article_was_never_public($this->posts[5]));
    }

    public function test_an_image_is_checked_by_its_content_and_kept_with_its_description(): void
    {
        $this->article();
        $mime = 'image/svg+xml';
        Functions\when('cdcf_review_is_uploaded_file')->justReturn(true);
        Functions\when('wp_get_image_mime')->alias(function () use (&$mime): string {
            return $mime;
        });
        Functions\when('sanitize_file_name')->returnArg(1);
        $stored = null;
        Functions\when('media_handle_sideload')->alias(function (array $file, int $post) use (&$stored): int {
            $stored = [$file['name'], $post];
            return 90;
        });
        $upload = function (array $over = []) {
            $r = $this->request(['id' => 5, 'alt' => 'A church']);
            $r->set_file_params(['file' => $over + ['name' => 'a.php', 'tmp_name' => '/tmp/x', 'size' => 10, 'error' => UPLOAD_ERR_OK]]);
            return cdcf_rest_my_articles_image($r);
        };

        $this->assertSame(['unsupported_type', 400], $this->refusal($upload()));
        $this->assertSame(['file_too_large', 413], $this->refusal($upload(['size' => CDCF_ARTICLE_IMAGE_MAX_BYTES + 1])));
        $this->assertSame(['upload_failed', 400], $this->refusal($upload(['error' => UPLOAD_ERR_PARTIAL])));
        $mime = 'image/png';
        $this->assertSame(['id' => 90, 'url' => 'https://cms.example.org/90.jpg', 'alt' => 'A church'], $upload()->get_data());
        $this->assertSame(['a.png', 5], $stored);
        $this->denied = ['upload_files'];
        $this->assertSame(['upload_forbidden', 403], $this->refusal($upload()));
    }
}
