<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/notices/new-article.php.
 */
final class NewArticleNoticeTest extends TestCase
{
    private FakeWpdb $wpdb;
    /** @var array<int, array<string, mixed>> */
    private array $meta = [];
    /** @var list<array<string, mixed>> */
    private array $queued = [];
    /** @var array<string, mixed> */
    private array $notified = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->wpdb = new FakeWpdb();
        $this->wpdb->grantLocks = true;
        $GLOBALS['wpdb'] = $this->wpdb;
        $this->meta = [];
        $this->queued = [];
        $this->notified = [];

        Functions\when('get_option')->justReturn('2026-12-01 00:00:00');
        Functions\when('error_log')->justReturn(true);
        Functions\when('get_post_meta')->alias(fn($id, $key) => $this->meta[$id][$key] ?? '');
        Functions\when('update_post_meta')->alias(function ($id, $key, $value) {
            $this->meta[$id][$key] = $value;
            return true;
        });
        Functions\when('add_post_meta')->alias(function ($id, $key, $value, $unique = false) {
            if ($unique && isset($this->meta[$id][$key])) {
                return false;
            }
            $this->meta[$id][$key] = $value;
            return 1;
        });
        Functions\when('delete_post_meta')->alias(function ($id, $key) {
            unset($this->meta[$id][$key]);
            return true;
        });
        Functions\when('get_field')->alias(fn($key, $id) => $this->meta[$id]['acf:' . $key] ?? '');
        Functions\when('get_post_field')->alias(fn($field, $id) => $this->meta[$id]['field:' . $field] ?? '');
        Functions\when('get_post_status')->justReturn('publish');
        Functions\when('pll_get_post_language')->justReturn('it');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('get_permalink')->justReturn('https://site.test/it/blog/titolo');
        Functions\when('cdcf_notice_enqueue')->alias(function (array $payload) {
            $this->queued[] = $payload;
            return true;
        });
        Functions\when('cdcf_notify')->alias(function ($users, $kind, $post_id, $data) {
            $this->notified = compact('users', 'kind', 'post_id', 'data');
            return count($users);
        });
        $this->article(10, 'it', '2026-12-10 08:00:00', 2);
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function article(int $id, string $lang, string $date, int $author): void
    {
        $this->meta[$id]['field:post_date_gmt'] = $date;
        $this->meta[$id]['field:post_author'] = $author;
        $this->meta[$id]['field:post_title'] = 'Titolo';
        unset($lang);
    }

    private function post(int $id = 10, string $type = 'post'): WP_Post
    {
        $post = new WP_Post();
        $post->ID = $id;
        $post->post_type = $type;
        return $post;
    }

    public function test_a_first_publish_queues_one_job(): void
    {
        cdcf_new_article_on_publish('publish', 'draft', $this->post());

        $this->assertSame([['article' => ['post_id' => 10]]], $this->queued);
        $this->assertSame('1', $this->meta[10]['_cdcf_new_article_noticed']);
    }

    public function test_new_to_publish_counts(): void
    {
        cdcf_new_article_on_publish('publish', 'new', $this->post());

        $this->assertCount(1, $this->queued);
    }

    public function test_a_republish_is_not_announced_again(): void
    {
        $this->meta[10]['_cdcf_new_article_noticed'] = '1';

        cdcf_new_article_on_publish('publish', 'draft', $this->post());

        $this->assertSame([], $this->queued);
    }

    public function test_publish_to_publish_is_ignored(): void
    {
        cdcf_new_article_on_publish('publish', 'publish', $this->post());

        $this->assertSame([], $this->queued);
    }

    public function test_only_articles(): void
    {
        cdcf_new_article_on_publish('publish', 'draft', $this->post(10, 'page'));

        $this->assertSame([], $this->queued);
    }

    public function test_an_article_older_than_the_launch_stays_silent(): void
    {
        $this->meta[10]['field:post_date_gmt'] = '2026-11-30 23:59:59';

        cdcf_new_article_on_publish('publish', 'draft', $this->post());

        $this->assertSame([], $this->queued);
        $this->assertArrayNotHasKey('_cdcf_new_article_noticed', $this->meta[10]);
    }

    public function test_a_new_translation_of_an_old_article_stays_silent(): void
    {
        $this->article(20, 'en', '2026-11-01 00:00:00', 2);
        $this->meta[10]['acf:translated_from'] = 'en';
        Functions\when('pll_get_post_translations')->justReturn(['en' => 20, 'it' => 10]);

        cdcf_new_article_on_publish('publish', 'draft', $this->post());

        $this->assertSame([], $this->queued);
    }

    public function test_a_new_translation_of_a_new_article_is_announced(): void
    {
        $this->article(20, 'en', '2026-12-05 00:00:00', 2);
        $this->meta[10]['acf:translated_from'] = 'en';
        Functions\when('pll_get_post_translations')->justReturn(['en' => 20, 'it' => 10]);

        cdcf_new_article_on_publish('publish', 'draft', $this->post());

        $this->assertCount(1, $this->queued);
    }

    public function test_without_the_queue_it_delivers_inline(): void
    {
        Functions\when('cdcf_notice_enqueue')->justReturn(false);
        $this->wpdb->results = [[3]];

        cdcf_new_article_on_publish('publish', 'draft', $this->post());

        $this->assertSame('new_article', $this->notified['kind']);
        $this->assertSame([3], $this->notified['users']);
    }

    public function test_a_throw_during_inline_delivery_does_not_escape_the_publish_hook(): void
    {
        Functions\when('cdcf_notice_enqueue')->justReturn(false);
        Functions\when('cdcf_notify')->alias(static function () {
            throw new RuntimeException('connection details');
        });
        Functions\when('error_log')->justReturn(true);
        $this->wpdb->results = [[3]];

        cdcf_new_article_on_publish('publish', 'draft', $this->post());

        $this->addToAssertionCount(1);
    }

    public function test_readers_of_the_language_are_told(): void
    {
        $this->wpdb->results = [['2', '4']];
        $this->assertSame([2, 4], cdcf_new_article_recipients(10, 'it'));
        $sql = $this->wpdb->queries[0];
        $this->assertStringContainsString("m.meta_key = 'cdcf_reader_lang'", $sql);
        $this->assertStringContainsString("m.meta_value = 'it'", $sql);
        $this->assertStringNotContainsString('IS NULL', $sql);

        $this->wpdb->results = [['2', '3']];
        cdcf_new_article_recipients(10, 'en');
        $this->assertStringContainsString('m.meta_value IS NULL', $this->wpdb->queries[1]);
    }

    public function test_the_author_and_the_originals_author_are_not_told(): void
    {
        $this->article(20, 'en', '2026-12-05 00:00:00', 4);
        $this->meta[10]['acf:translated_from'] = 'en';
        Functions\when('pll_get_post_translations')->justReturn(['en' => 20, 'it' => 10]);
        // The database applies the exclusion; the fake answers nothing.
        $this->wpdb->results = [[]];

        $this->assertSame([], cdcf_new_article_recipients(10, 'it'));
        $this->assertStringContainsString('u.ID NOT IN (2,4)', $this->wpdb->queries[0]);
    }

    public function test_the_notice_carries_title_lang_and_link(): void
    {
        $this->wpdb->results = [['2']];

        $this->assertSame(1, cdcf_new_article_deliver(10));

        $this->assertSame(10, $this->notified['post_id']);
        $this->assertSame(
            ['title' => 'Titolo', 'lang' => 'it', 'link' => 'https://site.test/it/blog/titolo'],
            $this->notified['data']
        );
    }

    public function test_a_substack_original_links_to_substack(): void
    {
        $this->meta[10]['substack_url'] = 'https://news.substack.com/p/titolo';
        $this->wpdb->results = [['2']];

        cdcf_new_article_deliver(10);

        $this->assertSame('https://news.substack.com/p/titolo', $this->notified['data']['link']);
    }

    public function test_an_unpublished_post_is_not_delivered(): void
    {
        Functions\when('get_post_status')->justReturn('draft');

        $this->assertSame(0, cdcf_new_article_deliver(10));
        $this->assertSame([], $this->notified);
    }

    public function test_the_claim_adds_the_marker_once_under_a_lock(): void
    {
        $added = [];
        Functions\when('add_post_meta')->alias(function ($id, $key, $value, $unique = false) use (&$added) {
            $added[] = [$id, $key, $value, $unique];
            return 1;
        });

        $this->assertTrue(cdcf_new_article_claim(10));
        $this->assertSame([[10, '_cdcf_new_article_noticed', '1', true]], $added);
        $this->assertSame(['get:cdcf_new_article_10', 'release:cdcf_new_article_10'], $this->wpdb->locks);
    }

    public function test_the_claim_fails_when_the_marker_exists(): void
    {
        Functions\when('add_post_meta')->justReturn(false);

        $this->assertFalse(cdcf_new_article_claim(10));
        $this->assertSame(['get:cdcf_new_article_10', 'release:cdcf_new_article_10'], $this->wpdb->locks);
    }

    public function test_the_claim_fails_without_the_lock(): void
    {
        Functions\expect('add_post_meta')->never();
        Functions\when('error_log')->justReturn(true);
        $this->wpdb->grantLocks = false;
        $this->wpdb->results = ['0'];

        $this->assertFalse(cdcf_new_article_claim(10));
        $this->assertCount(1, $this->wpdb->queries);
    }

    public function test_an_article_without_a_language_yet_is_not_claimed(): void
    {
        Functions\when('pll_get_post_language')->justReturn('');

        cdcf_new_article_on_publish('publish', 'draft', $this->post());

        $this->assertSame([], $this->queued);
        $this->assertArrayNotHasKey('_cdcf_new_article_noticed', $this->meta[10]);
    }

    public function test_an_article_unpublished_before_the_job_ran_can_be_announced_later(): void
    {
        $this->meta[10]['_cdcf_new_article_noticed'] = '1';
        Functions\when('get_post_status')->justReturn('draft');

        $this->assertSame(0, cdcf_new_article_deliver(10));
        $this->assertArrayNotHasKey('_cdcf_new_article_noticed', $this->meta[10]);
    }

    public function test_an_article_that_no_longer_qualifies_releases_the_claim(): void
    {
        $this->meta[10]['_cdcf_new_article_noticed'] = '1';
        Functions\when('pll_get_post_language')->justReturn('xx');

        $this->assertSame(0, cdcf_new_article_deliver(10));
        $this->assertArrayNotHasKey('_cdcf_new_article_noticed', $this->meta[10]);
    }

    public function test_a_broadcast_with_nothing_written_releases_the_claim(): void
    {
        $this->meta[10]['_cdcf_new_article_noticed'] = '1';
        $this->wpdb->results = [['2', '4']];
        Functions\when('cdcf_notify')->justReturn(0);

        $this->assertSame(0, cdcf_new_article_deliver(10));
        $this->assertArrayNotHasKey('_cdcf_new_article_noticed', $this->meta[10]);
    }

    public function test_a_partly_written_broadcast_keeps_the_claim(): void
    {
        $this->meta[10]['_cdcf_new_article_noticed'] = '1';
        $this->wpdb->results = [['2', '4']];
        Functions\when('cdcf_notify')->justReturn(1);

        $this->assertSame(1, cdcf_new_article_deliver(10));
        $this->assertSame('1', $this->meta[10]['_cdcf_new_article_noticed']);
    }

    public function test_no_readers_keeps_the_claim(): void
    {
        $this->meta[10]['_cdcf_new_article_noticed'] = '1';
        $this->wpdb->results = [[]];

        $this->assertSame(0, cdcf_new_article_deliver(10));
        $this->assertSame('1', $this->meta[10]['_cdcf_new_article_noticed']);
    }
}
