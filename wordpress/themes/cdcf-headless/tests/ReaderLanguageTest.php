<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/notices/reader-language.php.
 */
final class ReaderLanguageTest extends TestCase
{
    /** @var array<string, string> user meta, keyed "user:key" */
    private array $meta = [];
    private FakeWpdb $wpdb;
    /** @var list<string> */
    private array $events = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->meta = [];
        $this->events = [];
        $this->wpdb = new FakeWpdb();
        $this->wpdb->grantLocks = true;
        $GLOBALS['wpdb'] = $this->wpdb;
        Functions\when('wp_cache_delete')->alias(function ($id, $group) {
            $this->events[] = "cache:$id:$group";
            return true;
        });
        Functions\when('get_user_meta')->alias(function ($u, $k) {
            $this->events[] = "read:$k";
            return $this->meta["$u:$k"] ?? '';
        });
        Functions\when('update_user_meta')->alias(function ($u, $k, $v) {
            $this->meta["$u:$k"] = $v;
            return true;
        });
        Functions\when('delete_user_meta')->alias(function ($u, $k) {
            unset($this->meta["$u:$k"]);
            return true;
        });
        Functions\when('rest_ensure_response')->returnArg(1);
        Functions\when('get_current_user_id')->justReturn(5);
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    private function request(array $params): WP_REST_Request
    {
        $r = new WP_REST_Request();
        foreach ($params as $k => $v) {
            $r->set_param($k, $v);
        }
        return $r;
    }

    public function test_an_unset_language_is_english(): void
    {
        $this->assertSame('en', cdcf_reader_language(5));
    }

    public function test_browsing_records_the_language(): void
    {
        $this->assertSame(['lang' => 'it', 'chosen' => false], cdcf_set_reader_language(5, 'it', false));
        $this->assertSame('it', $this->meta['5:' . CDCF_READER_LANGUAGE_META]);
    }

    public function test_browsing_does_not_overwrite_a_choice(): void
    {
        $this->meta['5:' . CDCF_READER_LANGUAGE_META] = 'de';
        $this->meta['5:' . CDCF_READER_LANGUAGE_CHOSEN_META] = '1';

        $this->assertSame(['lang' => 'de', 'chosen' => true], cdcf_set_reader_language(5, 'it', false));
        $this->assertSame('de', $this->meta['5:' . CDCF_READER_LANGUAGE_META]);
    }

    public function test_choosing_sets_and_marks_it(): void
    {
        $this->assertSame(['lang' => 'fr', 'chosen' => true], cdcf_set_reader_language(5, 'fr', true));
        $this->assertSame('fr', $this->meta['5:' . CDCF_READER_LANGUAGE_META]);
        $this->assertSame('1', $this->meta['5:' . CDCF_READER_LANGUAGE_CHOSEN_META]);
    }

    public function test_follow_clears_the_choice(): void
    {
        $this->meta['5:' . CDCF_READER_LANGUAGE_META] = 'de';
        $this->meta['5:' . CDCF_READER_LANGUAGE_CHOSEN_META] = '1';

        $this->assertSame(['lang' => 'it', 'chosen' => false], cdcf_set_reader_language(5, 'it', false, true));
        $this->assertArrayNotHasKey('5:' . CDCF_READER_LANGUAGE_CHOSEN_META, $this->meta);
    }

    public function test_put_rejects_an_unknown_language(): void
    {
        $out = cdcf_rest_reader_language_put($this->request(['lang' => 'xx', 'chosen' => false, 'follow' => false]));

        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame('invalid_language', $out->get_error_code());
        $this->assertSame(400, $out->get_error_data()['status']);
    }

    public function test_get_answers_lang_and_chosen(): void
    {
        $this->meta['5:' . CDCF_READER_LANGUAGE_META] = 'pt';

        $this->assertSame(['lang' => 'pt', 'chosen' => false], cdcf_rest_reader_language_get($this->request([])));
    }

    public function test_the_check_and_the_write_hold_the_readers_lock(): void
    {
        $this->meta['5:' . CDCF_READER_LANGUAGE_CHOSEN_META] = '1';
        $this->meta['5:' . CDCF_READER_LANGUAGE_META] = 'de';

        cdcf_set_reader_language(5, 'it', false);

        $this->assertSame(['get:cdcf_reader_lang_5', 'release:cdcf_reader_lang_5'], $this->wpdb->locks);
        // The meta cache is dropped under the lock, so the check reads what
        // another request may just have saved.
        $this->assertSame(
            ['cache:5:user_meta', 'read:' . CDCF_READER_LANGUAGE_META, 'read:' . CDCF_READER_LANGUAGE_CHOSEN_META],
            array_slice($this->events, 0, 3)
        );
        $this->assertSame('de', $this->meta['5:' . CDCF_READER_LANGUAGE_META]);
    }

    public function test_without_the_lock_nothing_is_written(): void
    {
        $this->wpdb->grantLocks = false;
        $this->wpdb->results = ['0'];
        Functions\when('error_log')->justReturn(true);

        $this->assertNull(cdcf_set_reader_language(5, 'fr', true));
        $this->assertArrayNotHasKey('5:' . CDCF_READER_LANGUAGE_META, $this->meta);
    }

    public function test_put_answers_503_when_the_lock_is_busy(): void
    {
        $this->wpdb->grantLocks = false;
        $this->wpdb->results = ['0'];
        Functions\when('error_log')->justReturn(true);

        $out = cdcf_rest_reader_language_put($this->request(['lang' => 'fr', 'chosen' => true, 'follow' => false]));

        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame('reader_language_busy', $out->get_error_code());
        $this->assertSame(503, $out->get_error_data()['status']);
    }

    /** A write that WordPress reports as failed and that stores nothing. */
    private function loseWritesOf(string $key): void
    {
        Functions\when('error_log')->justReturn(true);
        Functions\when('update_user_meta')->alias(function ($u, $k, $v) use ($key) {
            if ($k === $key) {
                return false;
            }
            $this->meta["$u:$k"] = $v;
            return true;
        });
    }

    public function test_a_choice_whose_flag_is_not_stored_is_not_acknowledged(): void
    {
        $this->loseWritesOf(CDCF_READER_LANGUAGE_CHOSEN_META);

        $this->assertFalse(cdcf_set_reader_language(5, 'fr', true));
    }

    public function test_a_choice_whose_language_is_not_stored_is_not_acknowledged(): void
    {
        $this->meta['5:' . CDCF_READER_LANGUAGE_META] = 'de';
        $this->loseWritesOf(CDCF_READER_LANGUAGE_META);

        $this->assertFalse(cdcf_set_reader_language(5, 'fr', true));
    }

    public function test_a_browse_whose_language_is_not_stored_is_not_acknowledged(): void
    {
        $this->loseWritesOf(CDCF_READER_LANGUAGE_META);

        $this->assertFalse(cdcf_set_reader_language(5, 'it', false));
    }

    public function test_a_follow_whose_choice_is_not_cleared_is_not_acknowledged(): void
    {
        $this->meta['5:' . CDCF_READER_LANGUAGE_META] = 'de';
        $this->meta['5:' . CDCF_READER_LANGUAGE_CHOSEN_META] = '1';
        Functions\when('delete_user_meta')->justReturn(false);
        Functions\when('error_log')->justReturn(true);

        $this->assertFalse(cdcf_set_reader_language(5, 'it', false, true));
    }

    public function test_a_follow_whose_language_is_not_stored_keeps_the_earlier_choice(): void
    {
        $this->meta['5:' . CDCF_READER_LANGUAGE_META] = 'de';
        $this->meta['5:' . CDCF_READER_LANGUAGE_CHOSEN_META] = '1';
        $this->loseWritesOf(CDCF_READER_LANGUAGE_META);

        $this->assertFalse(cdcf_set_reader_language(5, 'it', false, true));
        // The browser restores the earlier choice, so the server keeps it too.
        $this->assertSame('1', $this->meta['5:' . CDCF_READER_LANGUAGE_CHOSEN_META] ?? null);
        $this->assertSame('de', $this->meta['5:' . CDCF_READER_LANGUAGE_META] ?? null);
    }

    public function test_a_choice_that_does_not_hold_leaves_no_language_when_there_was_none(): void
    {
        $this->loseWritesOf(CDCF_READER_LANGUAGE_CHOSEN_META);

        $this->assertFalse(cdcf_set_reader_language(5, 'fr', true));
        // Nothing was stored before, so the reader reads as English again.
        $this->assertArrayNotHasKey('5:' . CDCF_READER_LANGUAGE_META, $this->meta);
        $this->assertArrayNotHasKey('5:' . CDCF_READER_LANGUAGE_CHOSEN_META, $this->meta);
    }

    public function test_an_unchanged_choice_is_acknowledged_from_what_is_read_back(): void
    {
        // update_user_meta answers false for a value it already holds.
        $this->meta['5:' . CDCF_READER_LANGUAGE_META] = 'fr';
        $this->meta['5:' . CDCF_READER_LANGUAGE_CHOSEN_META] = '1';
        Functions\when('update_user_meta')->justReturn(false);

        $this->assertSame(['lang' => 'fr', 'chosen' => true], cdcf_set_reader_language(5, 'fr', true));
    }

    public function test_the_read_back_skips_the_meta_cache(): void
    {
        cdcf_set_reader_language(5, 'fr', true);

        $this->assertSame(['cache:5:user_meta', 'cache:5:user_meta'], array_values(array_filter(
            $this->events,
            static fn (string $e): bool => str_starts_with($e, 'cache:')
        )));
    }

    public function test_put_answers_500_when_the_choice_did_not_persist(): void
    {
        $this->loseWritesOf(CDCF_READER_LANGUAGE_CHOSEN_META);

        $out = cdcf_rest_reader_language_put($this->request(['lang' => 'fr', 'chosen' => true, 'follow' => false]));

        $this->assertInstanceOf(WP_Error::class, $out);
        $this->assertSame('reader_language_not_saved', $out->get_error_code());
        $this->assertSame(500, $out->get_error_data()['status']);
    }
}
