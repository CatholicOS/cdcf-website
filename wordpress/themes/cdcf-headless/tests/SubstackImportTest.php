<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/substack/import.php, against a small in-memory WordPress:
 * posts with their meta, language and translations, terms, and users.
 */
final class SubstackImportTest extends TestCase
{
    private const URL = 'https://catholicdigitalcommons.substack.com/p/one';

    /** @var array<int,array<string,mixed>> */
    private array $posts = [];
    /** @var array<int,array<string,mixed>> */
    private array $meta = [];
    /** @var array<int,string> */
    private array $postLang = [];
    /** @var array<int,array<string,int>> Translations of each original. */
    private array $groups = [];
    /** @var array<int,array{slug:string,name:string,lang:string,in:array<string,int>}> */
    private array $terms = [];
    /** @var array<int,list<int>> */
    private array $postTerms = [];
    /** @var array<string,list<int>> */
    private array $users = ['alice' => [7]];
    /** @var array<string,mixed> The account of user 7. */
    private array $account = ['user_login' => 'alice', 'user_nicename' => 'alice', 'display_name' => 'Alice Lee'];
    /** @var list<array<string,mixed>>|WP_Error */
    private array|WP_Error $archive = [];
    /** @var array<string,string|WP_Error> */
    private array $bodies = [];
    /** @var list<string> */
    private array $queued = [];
    /** @var array<string,mixed> */
    private array $options = [];
    /** @var list<string> */
    private array $bodiesRead = [];
    private string $queueFailsFor = '';
    private bool $publishingFails = false;
    private string|WP_Error $download = '/tmp/cover';
    private int $inserts = 0;
    private int $updates = 0;
    private int $downloads = 0;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $GLOBALS['wpdb'] = new class {
            public int $free = 1;
            public int $released = 0;
            /** @var list<string> */
            public array $calls = [];
            /** @var ?\Closure Runs when a lock is asked for, as another request would. */
            public ?\Closure $onLock = null;
            public function prepare(string $sql, mixed ...$args): string
            {
                return vsprintf(str_replace(['%s', '%d'], "'%s'", $sql), $args);
            }
            public function get_var(string $sql): int
            {
                $this->calls[] = $sql;
                if ($this->onLock && str_contains($sql, 'GET_LOCK')) {
                    ($this->onLock)($sql);
                }
                return $this->free;
            }
            public function query(string $sql): int
            {
                $this->calls[] = $sql;
                if (str_contains($sql, "'cdcf_substack_import'")) {
                    $this->released++;
                }
                return 1;
            }
        };
        Functions\when('wp_cache_delete')->justReturn(true);

        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('wp_json_encode')->alias(static fn($v) => json_encode($v));
        Functions\when('wp_slash')->returnArg(1);
        Functions\when('get_date_from_gmt')->alias(static fn(string $d): string => "local {$d}");
        Functions\when('wp_parse_url')->alias(static fn(string $u, int $c) => parse_url($u, $c));
        $this->stubPosts();
        $this->stubTerms();
        $this->stubTranslations();

        Functions\when('cdcf_substack_archive')->alias(fn() => $this->archive);
        Functions\when('cdcf_substack_body')->alias(function (string $slug) {
            $this->bodiesRead[] = $slug;
            return $this->bodies[$slug] ?? "<p>Text of {$slug}</p>";
        });
        Functions\when('get_users')->alias(
            fn(array $q): array => array_slice($this->users[$q['meta_value']] ?? [], 0, 1)
        );
        Functions\when('get_option')->alias(fn(string $name, $default = false) => $this->options[$name] ?? $default);
        Functions\when('update_option')->alias(function (string $name, $value): bool {
            $this->options[$name] = $value;
            return true;
        });
        Functions\when('get_post_type')->alias(fn(int $id) => $this->posts[$id]['post_type'] ?? 'post');
        Functions\when('get_userdata')->alias(fn(int $id): object => (object) (['ID' => $id] + $this->account));
        Functions\when('wp_update_user')->alias(function (array $args): int {
            $this->account = array_merge($this->account, $args);
            return $args['ID'];
        });
        Functions\when('sanitize_title')->alias(
            static fn(string $s): string => trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($s)), '-')
        );
        Functions\when('download_url')->alias(function () {
            $this->downloads++;
            return $this->download;
        });
        Functions\when('wp_get_image_mime')->justReturn('image/jpeg');
        Functions\when('wp_delete_file')->justReturn(null);
        Functions\when('media_handle_sideload')->justReturn(900);
        Functions\when('get_post_thumbnail_id')->alias(fn(int $id): int => $this->meta[$id]['_thumbnail_id'] ?? 0);
        Functions\when('set_post_thumbnail')->alias(function (int $id, int $image): bool {
            $this->meta[$id]['_thumbnail_id'] = $image;
            return true;
        });
    }

    private function stubPosts(): void
    {
        Functions\when('wp_insert_post')->alias(function (array $args): int {
            $this->inserts++;
            $id = 100 + count($this->posts);
            $this->meta[$id] = $args['meta_input'];
            unset($args['meta_input']);
            $this->posts[$id] = $args;
            return $id;
        });
        Functions\when('get_post')->alias(fn(int $id): object => (object) $this->posts[$id]);
        Functions\when('wp_update_post')->alias(function (array $args): int|WP_Error {
            if ($this->publishingFails && ($args['post_status'] ?? '') === 'publish') {
                return new WP_Error('db_update_error', 'Could not update post.');
            }
            $this->updates++;
            $this->posts[$args['ID']] = array_merge($this->posts[$args['ID']], $args);
            return $args['ID'];
        });
        Functions\when('get_posts')->alias(fn(array $q): array => array_keys(array_filter(
            $this->meta,
            static fn(array $m): bool => ($m[$q['meta_key']] ?? null) === $q['meta_value']
        )));
        Functions\when('get_post_status')->alias(fn(int $id) => $this->posts[$id]['post_status'] ?? false);
        Functions\when('get_post_meta')->alias(fn(int $id, string $key) => $this->meta[$id][$key] ?? '');
        Functions\when('update_post_meta')->alias(function (int $id, string $key, $value): bool {
            $this->meta[$id][$key] = $value;
            return true;
        });
        Functions\when('delete_post_meta')->alias(function (int $id, string $key): bool {
            unset($this->meta[$id][$key]);
            return true;
        });
        Functions\when('get_field')->alias(fn(string $key, int $id) => $this->meta[$id][$key] ?? '');
    }

    private function stubTerms(): void
    {
        Functions\when('get_term_by')->alias(function (string $by, string $slug) {
            foreach ($this->terms as $id => $term) {
                if ($term['slug'] === $slug) {
                    return (object) ['term_id' => $id];
                }
            }
            return false;
        });
        Functions\when('wp_insert_term')->alias(function (string $name, string $taxonomy, array $args): array {
            $id = 600 + count($this->terms);
            $this->terms[$id] = ['slug' => $args['slug'], 'name' => $name, 'lang' => '', 'in' => []];
            return ['term_id' => $id];
        });
        Functions\when('pll_set_term_language')->alias(function (int $id, string $lang): bool {
            $this->terms[$id]['lang'] = $lang;
            return true;
        });
        Functions\when('pll_get_term_language')->alias(fn(int $id): string => $this->terms[$id]['lang']);
        Functions\when('pll_get_term')->alias(fn(int $id, string $lang): int => $this->terms[$id]['in'][$lang] ?? 0);
        Functions\when('wp_set_object_terms')->alias(function (int $id, array $terms): array {
            $this->postTerms[$id] = $terms;
            return $terms;
        });
    }

    private function stubTranslations(): void
    {
        Functions\when('pll_set_post_language')->alias(function (int $id, string $lang): bool {
            $this->postLang[$id] = $lang;
            return true;
        });
        Functions\when('pll_get_post_translations')->alias(function (int $id): array {
            foreach ($this->groups as $source => $group) {
                if ($id === $source || in_array($id, $group, true)) {
                    return ['en' => $source] + $group;
                }
            }
            return [];
        });
        Functions\when('pll_get_post_language')->alias(fn(int $id): string => $this->postLang[$id] ?? '');
        Functions\when('pll_get_post')->alias(fn(int $id, string $lang): int => $this->groups[$id][$lang] ?? 0);
        Functions\when('cdcf_enqueue_post_translation')->alias(function (int $source, string $lang) {
            if ($lang === $this->queueFailsFor) {
                return new WP_Error('link_failed', 'Failed to link.');
            }
            $this->queued[] = $lang;
            $id = $this->groups[$source][$lang] ?? 1000 + count($this->posts);
            $this->groups[$source][$lang] = $id;
            $this->posts[$id] ??= ['post_status' => 'draft'];
            $this->meta[$id] = [
                'translated_from'           => 'en',
                '_cdcf_translation_status'  => 'enqueued',
                '_cdcf_translation_since'   => time(),
            ] + ($this->meta[$id] ?? []);
            return ['post_id' => $id, 'queue' => 'redis', 'errors' => []];
        });
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private static function entry(string $slug = 'one', array $overrides = []): array
    {
        return $overrides + [
            'url'      => "https://catholicdigitalcommons.substack.com/p/{$slug}",
            'slug'     => $slug,
            'title'    => "Title {$slug}",
            'subtitle' => 'Subtitle',
            'date'     => '2026-12-01T19:20:32.154Z',
            'language' => 'en',
            'cover'    => 'https://substackcdn.com/a.jpeg',
            'handles'  => ['alice'],
            'tags'     => [],
        ];
    }

    /** Run the import, then let the worker finish every queued translation. */
    private function importAndTranslate(): array
    {
        $result = cdcf_import_substack();
        foreach ($this->groups as $source => $group) {
            foreach ($group as $id) {
                $this->posts[$id]['post_status'] = 'publish';
                $this->meta[$id]['_cdcf_translation_status'] = 'completed';
                $this->meta[$id]['_cdcf_translation_made'] = 1;
                $this->meta[$id]['substack_url'] = $this->meta[$source]['substack_url'];
            }
        }
        $this->queued = [];
        return $result;
    }

    public function test_a_new_post_is_stored_published_and_queued(): void
    {
        $this->archive = [self::entry()];

        $result = cdcf_import_substack();

        $this->assertSame([self::URL], $result['imported']);
        $this->assertSame([], $result['errors']);
        $post = $this->posts[100];
        $this->assertSame('post', $post['post_type']);
        $this->assertSame('publish', $post['post_status']);
        $this->assertSame(7, $post['post_author']);
        $this->assertSame('Title one', $post['post_title']);
        $this->assertSame('Subtitle', $post['post_excerpt']);
        $this->assertSame('<p>Text of one</p>', $post['post_content']);
        $this->assertSame('2026-12-01 19:20:32', $post['post_date_gmt']);
        $this->assertSame('local 2026-12-01 19:20:32', $post['post_date']);
        $this->assertSame(self::URL, $this->meta[100]['substack_url']);
        $this->assertSame('field_substack_url', $this->meta[100]['_substack_url']);
        $this->assertSame('en', $this->postLang[100]);
        $this->assertSame(900, $this->meta[100]['_thumbnail_id']);
        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], $this->queued);
        $this->assertSame(self::URL . ' (it)', $result['queued'][0]);
        $this->assertSame(1, $GLOBALS['wpdb']->released);
    }

    public function test_a_post_in_italian_is_translated_into_the_others(): void
    {
        $this->archive = [self::entry('one', ['language' => 'it'])];

        cdcf_import_substack();

        $this->assertSame(['en', 'es', 'fr', 'pt', 'de'], $this->queued);
    }

    public function test_a_second_run_changes_nothing(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $before = [$this->inserts, $this->updates];

        $result = cdcf_import_substack();

        $this->assertSame($before, [$this->inserts, $this->updates]);
        $this->assertSame([], $this->queued);
        $this->assertSame([], $result['imported']);
        $this->assertSame([], $result['updated']);
    }

    public function test_a_run_while_translations_wait_does_not_queue_them_twice(): void
    {
        $this->archive = [self::entry()];
        cdcf_import_substack();
        $this->queued = [];

        cdcf_import_substack();

        $this->assertSame([], $this->queued);
    }

    public function test_an_unfinished_post_is_completed_not_duplicated(): void
    {
        $this->archive = [self::entry()];
        cdcf_import_substack();
        unset($this->meta[100]['_cdcf_substack_fingerprint']);
        $this->posts[100]['post_status'] = 'draft';
        $this->groups = [];
        $this->queued = [];

        $result = cdcf_import_substack();

        $this->assertSame(1, $this->inserts);
        $this->assertSame(1, $this->downloads);
        $this->assertSame('publish', $this->posts[100]['post_status']);
        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], $this->queued);
        $this->assertSame([self::URL], $result['imported']);
    }

    public function test_a_translation_that_cannot_be_queued_is_tried_again(): void
    {
        $this->archive = [self::entry()];
        $this->queueFailsFor = 'fr';
        $result = $this->importAndTranslate();
        $this->assertStringContainsString('(fr)', $result['errors'][0]);

        $this->queueFailsFor = '';
        cdcf_import_substack();

        $this->assertSame(['fr'], $this->queued);
        $this->assertSame(1, $this->inserts);
    }

    public function test_a_post_waits_until_its_author_is_known(): void
    {
        $this->archive = [self::entry('one', ['handles' => ['bob']])];

        $result = cdcf_import_substack();

        $this->assertSame(0, $this->inserts);
        $this->assertSame(self::URL, $result['waiting'][0]['url']);
        $this->assertStringContainsString('bob', $result['waiting'][0]['reason']);
    }

    public function test_the_first_author_with_an_account_is_used(): void
    {
        $this->archive = [self::entry('one', ['handles' => ['bob', 'alice']])];

        cdcf_import_substack();

        $this->assertSame(7, $this->posts[100]['post_author']);
    }

    /**
     * Website sign-in makes an account's login from the email address, and
     * WordPress its public address from the login.
     */
    public function test_publishing_does_not_reveal_the_authors_email(): void
    {
        $this->account = [
            'user_login'    => 'alice@example.org',
            'user_nicename' => 'aliceexample-org',
            'display_name'  => 'Alice Lee',
        ];
        $this->archive = [self::entry()];

        cdcf_import_substack();

        $this->assertSame('alice-lee', $this->account['user_nicename']);
        $this->assertSame('alice@example.org', $this->account['user_login']);
    }

    public function test_other_accounts_keep_their_address(): void
    {
        $this->archive = [self::entry()];
        Functions\expect('wp_update_user')->never();

        cdcf_import_substack();

        $this->assertSame('alice', $this->account['user_nicename']);
    }

    public function test_a_post_waits_when_the_authors_name_is_an_email(): void
    {
        $this->account['display_name'] = 'alice@example.org';
        $this->archive = [self::entry()];

        $result = cdcf_import_substack();

        $this->assertSame(0, $this->inserts);
        $this->assertStringContainsString('display name', $result['waiting'][0]['reason']);
        $this->assertStringNotContainsString('example.org', $result['waiting'][0]['reason']);
    }

    public function test_a_post_is_not_stored_when_the_address_cannot_be_changed(): void
    {
        $this->account['user_login'] = 'alice@example.org';
        $this->archive = [self::entry()];
        Functions\when('wp_update_user')->justReturn(new WP_Error('db', 'Could not update user.'));

        $this->assertStringContainsString('Could not update', cdcf_import_substack()['errors'][0]);
        $this->assertSame(0, $this->inserts);
    }

    public function test_a_post_in_another_language_waits(): void
    {
        $this->archive = [self::entry('one', ['language' => 'nl'])];

        $result = cdcf_import_substack();

        $this->assertSame(0, $this->inserts);
        $this->assertStringContainsString('nl', $result['waiting'][0]['reason']);
    }

    public function test_a_post_without_a_usable_date_waits(): void
    {
        $this->archive = [self::entry('one', ['date' => ''])];

        $this->assertStringContainsString('date', cdcf_import_substack()['waiting'][0]['reason']);
        $this->assertSame(0, $this->inserts);
    }

    public function test_changed_text_is_translated_again_except_where_reviewed(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $this->meta[$this->groups[100]['fr']]['translation_reviewed'] = 1;
        $this->bodies['one'] = '<p>Corrected</p>';

        $result = cdcf_import_substack();

        $this->assertSame([self::URL], $result['updated']);
        $this->assertSame('<p>Corrected</p>', $this->posts[100]['post_content']);
        $this->assertSame(['it', 'es', 'pt', 'de'], $this->queued);
        $this->assertSame([self::URL . ' (fr)'], $result['reviewed']);
        $this->importAndTranslate();
        $this->assertSame([], cdcf_import_substack()['updated']);
    }

    public function test_a_failed_translation_is_tried_again(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $this->meta[$this->groups[100]['es']]['_cdcf_translation_status'] = 'failed';

        cdcf_import_substack();

        $this->assertSame(['es'], $this->queued);
    }

    public function test_the_reason_of_a_failure_is_reported(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $es = $this->groups[100]['es'];
        $this->meta[$es]['_cdcf_translation_status'] = 'failed';
        $this->meta[$es]['_cdcf_translation_error']  = 'OpenAI error';

        $this->assertSame([self::URL . ' (es): OpenAI error'], cdcf_import_substack()['retried']);
    }

    /** The run stopped after creating the draft, before queuing it. */
    public function test_a_translation_that_was_never_queued_is_queued(): void
    {
        $this->archive = [self::entry()];
        cdcf_import_substack();
        unset($this->meta[$this->groups[100]['it']]['_cdcf_translation_status']);
        $this->queued = [];

        cdcf_import_substack();

        $this->assertSame(['it'], $this->queued);
    }

    public function test_a_translation_published_by_hand_is_kept(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $it = $this->groups[100]['it'];
        unset($this->meta[$it]['_cdcf_translation_status'], $this->meta[$it]['_cdcf_translation_made']);

        cdcf_import_substack();

        $this->assertSame([], $this->queued);
    }

    /** The worker stopped during a job, which Redis then no longer has. */
    public function test_a_translation_lost_by_the_worker_is_queued_again(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        foreach (['it' => 'processing', 'fr' => 'enqueued'] as $lang => $status) {
            $this->meta[$this->groups[100][$lang]]['_cdcf_translation_status'] = $status;
            $this->meta[$this->groups[100][$lang]]['_cdcf_translation_since']  = time() - 7 * 3600;
        }

        $result = cdcf_import_substack();

        $this->assertSame(['it', 'fr'], $this->queued);
        $this->assertCount(2, $result['retried']);
    }

    public function test_a_withdrawn_translation_stays_so_whatever_its_last_job_did(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        foreach (['it' => 'failed', 'fr' => 'processing'] as $lang => $status) {
            $id = $this->groups[100][$lang];
            $this->posts[$id]['post_status'] = 'draft';
            $this->meta[$id]['_cdcf_translation_status'] = $status;
            $this->meta[$id]['_cdcf_translation_since']  = 0;
        }

        cdcf_import_substack();

        $this->assertSame([], $this->queued);
    }

    /** WordPress empties the trash after 30 days. */
    public function test_a_deleted_article_does_not_come_back(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $this->posts[100]['post_type'] = 'post';
        cdcf_remember_deleted_substack_article(100);
        unset($this->posts[100], $this->meta[100]);
        $inserts = $this->inserts;

        cdcf_import_substack();

        $this->assertSame($inserts, $this->inserts);
        $this->assertSame([], $this->queued);
    }

    public function test_a_deleted_translation_does_not_come_back(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $it = $this->groups[100]['it'];
        $this->postLang[$it] = 'it';
        cdcf_remember_deleted_substack_article($it);
        unset($this->posts[$it], $this->meta[$it], $this->groups[100]['it']);
        $this->bodies['one'] = '<p>Corrected</p>';

        cdcf_import_substack();

        $this->assertSame(['es', 'fr', 'pt', 'de'], $this->queued);
    }

    /** The address reaches a translation only when its job succeeds. */
    public function test_a_deleted_translation_that_never_succeeded_does_not_come_back(): void
    {
        $this->archive = [self::entry()];
        cdcf_import_substack();
        $it = $this->groups[100]['it'];
        $this->postLang[$it] = 'it';

        cdcf_remember_deleted_substack_article($it);

        $this->assertSame([self::URL . ' (it)'], $this->options['cdcf_substack_deleted']);
    }

    /** The same post at another address, with the same text. */
    private function rename(): void
    {
        $this->archive = [self::entry('new', ['id' => 42, 'title' => 'Same'])];
        $this->bodies['new'] = '<p>Same text</p>';
    }

    private function importNumbered(): void
    {
        $this->archive = [self::entry('one', ['id' => 42, 'title' => 'Same'])];
        $this->bodies['one'] = '<p>Same text</p>';
        $this->importAndTranslate();
    }

    public function test_a_renamed_post_is_followed_not_imported_again(): void
    {
        $this->importNumbered();
        $inserts = $this->inserts;
        $this->rename();

        cdcf_import_substack();

        $new = 'https://catholicdigitalcommons.substack.com/p/new';
        $this->assertSame($inserts, $this->inserts);
        $this->assertSame([], $this->queued);
        $this->assertSame($new, $this->meta[100]['substack_url']);
        foreach ($this->groups[100] as $translation) {
            $this->assertSame($new, $this->meta[$translation]['substack_url']);
        }
    }

    public function test_an_article_imported_before_learns_its_number(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $this->archive = [self::entry('one', ['id' => 42])];

        cdcf_import_substack();

        $this->assertSame(42, (int) $this->meta[100]['_cdcf_substack_id']);
    }

    public function test_an_entry_without_a_number_is_matched_by_address(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $inserts = $this->inserts;
        $this->archive = [self::entry('two', ['id' => 0]), self::entry('one', ['id' => 0])];

        cdcf_import_substack();

        $this->assertSame($inserts + 1, $this->inserts);
        $this->assertSame(self::URL, $this->meta[100]['substack_url']);
    }

    public function test_a_deleted_article_stays_deleted_after_a_rename(): void
    {
        $this->importNumbered();
        $this->posts[100]['post_type'] = 'post';
        cdcf_remember_deleted_substack_article(100);
        unset($this->posts[100], $this->meta[100]);
        $inserts = $this->inserts;
        $this->rename();

        cdcf_import_substack();

        $this->assertSame($inserts, $this->inserts);
        $this->assertSame([], $this->queued);
    }

    public function test_a_deleted_translation_stays_deleted_after_a_rename(): void
    {
        $this->importNumbered();
        $it = $this->groups[100]['it'];
        $this->postLang[$it] = 'it';
        cdcf_remember_deleted_substack_article($it);
        unset($this->posts[$it], $this->meta[$it], $this->groups[100]['it']);
        $this->rename();
        $this->bodies['new'] = '<p>Corrected</p>';

        cdcf_import_substack();

        $this->assertSame(['es', 'fr', 'pt', 'de'], $this->queued);
    }

    /** A translation job that read the address just before a rename writes the old one. */
    public function test_a_translation_left_with_the_old_address_is_repaired(): void
    {
        $this->importNumbered();
        $this->rename();
        cdcf_import_substack();
        $it = $this->groups[100]['it'];
        $this->meta[$it]['substack_url'] = self::URL;

        cdcf_import_substack();

        $this->assertSame('https://catholicdigitalcommons.substack.com/p/new', $this->meta[$it]['substack_url']);
    }

    public function test_a_deletion_is_remembered_by_number_and_by_address(): void
    {
        $this->importNumbered();
        $it = $this->groups[100]['it'];
        $this->postLang[$it] = 'it';

        cdcf_remember_deleted_substack_article($it);

        $this->assertSame(['substack:42 (it)', self::URL . ' (it)'], $this->options['cdcf_substack_deleted']);
    }

    public function test_a_deletion_remembered_by_address_learns_the_number(): void
    {
        $this->archive = [self::entry('one', ['title' => 'Same'])];
        $this->bodies['one'] = '<p>Same text</p>';
        $this->importAndTranslate();
        $it = $this->groups[100]['it'];
        $this->postLang[$it] = 'it';
        cdcf_remember_deleted_substack_article($it);
        unset($this->posts[$it], $this->meta[$it], $this->groups[100]['it']);
        $this->archive = [self::entry('one', ['id' => 42, 'title' => 'Same'])];
        cdcf_import_substack();
        $this->rename();
        $this->bodies['new'] = '<p>Corrected</p>';

        cdcf_import_substack();

        $this->assertContains('substack:42 (it)', $this->options['cdcf_substack_deleted']);
        $this->assertSame(['es', 'fr', 'pt', 'de'], $this->queued);
    }

    public function test_numbering_keeps_a_deletion_saved_meanwhile(): void
    {
        $this->options['cdcf_substack_deleted'] = [self::URL . ' (it)'];
        $GLOBALS['wpdb']->onLock = function (string $sql): void {
            if (str_contains($sql, "'cdcf_substack_deleted'")) {
                $this->options['cdcf_substack_deleted'][] = 'https://example.substack.com/p/other';
            }
        };

        cdcf_number_substack_deletions(self::URL, 42);

        $this->assertEqualsCanonicalizing(
            [self::URL . ' (it)', 'https://example.substack.com/p/other', 'substack:42 (it)'],
            $this->options['cdcf_substack_deleted']
        );
        $this->assertContains("SELECT RELEASE_LOCK('cdcf_substack_deleted')", $GLOBALS['wpdb']->calls);
    }

    public function test_a_deletion_keeps_another_saved_meanwhile(): void
    {
        $this->importNumbered();
        $it = $this->groups[100]['it'];
        $this->postLang[$it] = 'it';
        $GLOBALS['wpdb']->onLock = function (string $sql): void {
            if (str_contains($sql, "'cdcf_substack_deleted'")) {
                $this->options['cdcf_substack_deleted'][] = 'substack:7';
            }
        };

        cdcf_remember_deleted_substack_article($it);

        $this->assertEqualsCanonicalizing(
            ['substack:7', 'substack:42 (it)', self::URL . ' (it)'],
            $this->options['cdcf_substack_deleted']
        );
        $this->assertContains("SELECT RELEASE_LOCK('cdcf_substack_deleted')", $GLOBALS['wpdb']->calls);
    }

    public function test_an_article_that_could_not_be_published_is_tried_again(): void
    {
        $this->archive = [self::entry()];
        $this->publishingFails = true;

        $result = cdcf_import_substack();

        $this->assertSame([], $result['imported']);
        $this->assertSame([self::URL . ': Could not update post.'], $result['errors']);
        $this->assertSame([], $this->queued);

        $this->publishingFails = false;
        cdcf_import_substack();

        $this->assertSame('publish', $this->posts[100]['post_status']);
        $this->assertSame(1, $this->inserts);
    }

    /** One language could not be queued, and the text changed before the next run. */
    public function test_a_change_before_the_post_was_finished_reaches_every_language(): void
    {
        $this->archive = [self::entry()];
        $this->queueFailsFor = 'fr';
        $this->importAndTranslate();
        $this->queueFailsFor = '';
        $this->bodies['one'] = '<p>Corrected</p>';

        cdcf_import_substack();

        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], $this->queued);
    }

    /** The corrected text was saved, but the run stopped before queuing it. */
    public function test_a_change_survives_a_run_that_stopped_after_saving_it(): void
    {
        $this->archive = [self::entry()];
        $this->queueFailsFor = 'fr';
        $this->importAndTranslate();
        $this->bodies['one'] = '<p>Corrected</p>';
        $this->publishingFails = true;
        cdcf_import_substack();
        $this->publishingFails = false;
        $this->queueFailsFor = '';
        $this->queued = [];

        cdcf_import_substack();

        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], $this->queued);
        $this->assertArrayNotHasKey('_cdcf_substack_changed', $this->meta[100]);
    }

    /** Revisions carry the address too, and WordPress deletes old ones. */
    public function test_only_deleted_articles_from_substack_are_remembered(): void
    {
        $this->meta  = [5 => ['substack_url' => self::URL], 6 => []];
        $this->posts = [5 => ['post_type' => 'revision'], 6 => ['post_type' => 'post']];

        cdcf_remember_deleted_substack_article(5);
        cdcf_remember_deleted_substack_article(6);

        $this->assertSame([], $this->options);
    }

    public function test_a_withdrawn_article_is_left_alone(): void
    {
        foreach (['draft', 'trash'] as $status) {
            $this->archive = [self::entry($status)];
            $this->importAndTranslate();
            $id = array_key_last($this->groups);
            $this->posts[$id]['post_status'] = $status;
            $this->bodies[$status] = '<p>Corrected</p>';

            cdcf_import_substack();

            $this->assertSame($status, $this->posts[$id]['post_status']);
            $this->assertSame([], $this->queued);
        }
    }

    public function test_a_withdrawn_translation_is_left_alone(): void
    {
        $this->archive = [self::entry()];
        $this->importAndTranslate();
        $this->posts[$this->groups[100]['de']]['post_status'] = 'draft';
        $this->bodies['one'] = '<p>Corrected</p>';

        cdcf_import_substack();

        $this->assertSame(['it', 'es', 'fr', 'pt'], $this->queued);
    }

    public function test_tags_are_reused_by_address_in_the_posts_language_or_created(): void
    {
        $this->terms = [
            501 => ['slug' => 'cdcf', 'name' => 'CDCF', 'lang' => 'en', 'in' => ['it' => 502]],
            502 => ['slug' => 'cdcf-it', 'name' => 'CDCF', 'lang' => 'it', 'in' => []],
        ];
        $tags = [['name' => 'CDCF', 'slug' => 'cdcf'], ['name' => 'Building', 'slug' => 'building']];
        $this->archive = [self::entry('one', ['tags' => $tags]), self::entry('due', ['tags' => $tags, 'language' => 'it'])];

        cdcf_import_substack();

        [$english, $italian] = array_values($this->postTerms);
        $this->assertSame(501, $english[0]);
        $this->assertSame(['slug' => 'building', 'name' => 'Building', 'lang' => 'en', 'in' => []], $this->terms[$english[1]]);
        $this->assertSame(502, $italian[0]);
        // "building" exists, in English only: the Italian one is another tag.
        $this->assertSame('building-it', $this->terms[$italian[1]]['slug']);
        $this->assertSame('it', $this->terms[$italian[1]]['lang']);
    }

    public function test_a_cover_from_another_host_is_not_fetched(): void
    {
        $this->archive = [self::entry('one', ['cover' => 'https://substackcdn.com.example.org/a.jpeg'])];

        $result = cdcf_import_substack();

        $this->assertSame(0, $this->downloads);
        $this->assertCount(1, $result['errors']);
        $this->assertSame('publish', $this->posts[100]['post_status']);
    }

    public function test_a_post_is_published_even_if_its_cover_fails(): void
    {
        $this->archive = [self::entry()];
        $this->download = new WP_Error('http_404', 'Not Found');

        $result = cdcf_import_substack();

        $this->assertStringContainsString('Not Found', $result['errors'][0]);
        $this->assertSame([self::URL], $result['imported']);
    }

    public function test_a_text_that_cannot_be_read_stores_nothing(): void
    {
        $this->archive = [self::entry('one'), self::entry('two')];
        $this->bodies['one'] = new WP_Error('substack_unreadable', 'Substack answered 500.');

        $result = cdcf_import_substack();

        $this->assertSame(1, $this->inserts);
        $this->assertStringContainsString('500', $result['errors'][0]);
        $this->assertCount(1, $result['imported']);
    }

    public function test_at_most_ten_posts_are_stored_at_a_time(): void
    {
        $this->archive = array_map(static fn(int $i): array => self::entry("p{$i}"), range(1, 12));

        $result = cdcf_import_substack();

        $this->assertCount(10, $result['imported']);
        $this->assertSame(2, $result['remaining']);
        $this->assertCount(2, cdcf_import_substack()['imported']);
    }

    public function test_changes_are_looked_for_in_the_25_newest_posts(): void
    {
        $this->archive = array_map(static fn(int $i): array => self::entry("p{$i}"), range(1, 27));
        cdcf_import_substack();
        cdcf_import_substack();
        cdcf_import_substack();
        $this->bodiesRead = [];

        cdcf_import_substack();

        $this->assertSame(array_map(static fn(int $i): string => "p{$i}", range(1, 25)), $this->bodiesRead);
    }

    public function test_nothing_is_written_when_substack_cannot_be_read(): void
    {
        $this->archive = new WP_Error('substack_unreadable', 'Substack answered 500.');

        $this->assertInstanceOf(WP_Error::class, cdcf_import_substack());
        $this->assertSame(0, $this->inserts);
        $this->assertSame(1, $GLOBALS['wpdb']->released);
    }

    public function test_two_runs_at_once_are_refused(): void
    {
        $GLOBALS['wpdb']->free = 0;
        $this->archive = [self::entry()];

        $result = cdcf_import_substack();

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('import_running', $result->get_error_code());
        $this->assertSame(0, $this->inserts);
    }

    /** Cleaning up after a failure is not a withdrawal by an editor. */
    public function test_an_unfinished_translation_is_deleted_without_being_remembered(): void
    {
        $hook = 'cdcf_remember_deleted_substack_article';
        add_action('before_delete_post', $hook);
        $during = null;
        Functions\when('wp_delete_post')->alias(function (int $id, bool $force) use (&$during, $hook): bool {
            $during = [$id, $force, has_action('before_delete_post', $hook)];
            return true;
        });

        cdcf_discard_unfinished_translation(55);

        $this->assertSame([55, true, false], $during);
        $this->assertNotFalse(has_action('before_delete_post', $hook));
    }
}
