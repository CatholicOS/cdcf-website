<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Only the original of an article may be translated, and what a translation
 * was translated from is kept on it.
 */
final class TranslationOriginTest extends TestCase
{
    /** One article: 10 English, 20 Italian, 30 Spanish. */
    private const GROUP = ['en' => 10, 'it' => 20, 'es' => 30];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('pll_default_language')->justReturn('en');
    }

    /** Tear Brain Monkey down after each test. */
    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    /**
     * Set up one translation group.
     *
     * @param array<int, string> $marks Post id => language it came from.
     * @param array<string, int> $group Language => post id.
     */
    private function stubGroup(array $marks, array $group = self::GROUP, string $post_type = 'post'): void
    {
        Functions\when('get_post_type')->justReturn($post_type);
        Functions\when('get_field')->alias(
            static fn(string $name, int $id): string => $name === 'translated_from' ? ($marks[$id] ?? '') : ''
        );
        Functions\when('pll_get_post_translations')->alias(
            static fn(int $id): array => in_array($id, $group, true) ? $group : []
        );
        Functions\when('pll_get_post_language')->alias(
            static fn(int $id) => array_search($id, $group, true)
        );
        Functions\when('pll_get_post')->alias(
            static fn(int $id, string $lang): int => in_array($id, $group, true) ? ($group[$lang] ?? 0) : 0
        );
    }

    /** The original's language is kept, and an earlier review no longer holds. */
    public function test_records_the_original_and_asks_for_a_new_review(): void
    {
        $writes = [];
        Functions\when('update_field')->alias(
            function (string $field, $value, int $id) use (&$writes): bool {
                $writes[] = [$field, $value, $id];
                return true;
            }
        );

        Functions\when('get_post_type')->alias(static fn(int $id): string => $id === 11 ? 'page' : 'post');
        cdcf_record_translation_origin(10, 'it');
        cdcf_record_translation_origin(11, 'en');

        $this->assertSame([
            ['field_translated_from', 'it', 10],
            ['field_translation_reviewed', 0, 10],
            // Pages have fields of their own.
            ['field_page_translated_from', 'en', 11],
            ['field_page_translation_reviewed', 0, 11],
        ], $writes);
    }

    public function test_the_original_may_be_translated(): void
    {
        $this->stubGroup([10 => 'it', 30 => 'it']);

        $this->assertNull(cdcf_refuse_unless_original(20));
    }

    public function test_a_translation_may_not_be_translated(): void
    {
        $this->stubGroup([10 => 'it', 30 => 'it']);

        $refusal = cdcf_refuse_unless_original(10);

        $this->assertInstanceOf(WP_Error::class, $refusal);
        $this->assertSame('not_the_original', $refusal->get_error_code());
        $this->assertSame(409, $refusal->get_error_data()['status']);
        $this->assertStringContainsString('Italian', $refusal->get_error_message());
    }

    /** Spanish was written by a person, but English says Italian came first. */
    public function test_an_unmarked_version_is_refused_when_another_is_the_original(): void
    {
        $this->stubGroup([10 => 'it']);

        $this->assertInstanceOf(WP_Error::class, cdcf_refuse_unless_original(30));
    }

    public function test_an_article_with_no_known_original_may_be_translated(): void
    {
        $this->stubGroup([]);

        $this->assertNull(cdcf_refuse_unless_original(30));
    }

    /** With the original deleted, clearing the mark makes a version the original. */
    public function test_marks_naming_a_deleted_original_do_not_bind_the_others(): void
    {
        $this->stubGroup([10 => 'it'], ['en' => 10, 'es' => 30]);

        $this->assertNull(cdcf_refuse_unless_original(30));
        $this->assertInstanceOf(WP_Error::class, cdcf_refuse_unless_original(10));
    }

    public function test_event_translations_keep_their_origin(): void
    {
        $writes = [];
        Functions\when('get_post_type')->justReturn('event');
        Functions\when('update_field')->alias(
            function (string $field, $value, int $id) use (&$writes): bool {
                $writes[] = [$field, $value, $id];
                return true;
            }
        );

        $this->assertTrue(cdcf_records_translation_origin('event'));
        cdcf_record_translation_origin(9, 'it');

        $this->assertSame([
            ['field_event_translated_from', 'it', 9],
            ['field_event_translation_reviewed', 0, 9],
        ], $writes);
    }

    /** Events were always written in English before they were marked. */
    public function test_unmarked_event_group_has_english_as_original(): void
    {
        $this->stubGroup([], ['en' => 1, 'it' => 2], 'event');

        $this->assertSame('en', cdcf_original_language(2));
        $this->assertSame('not_the_original', cdcf_refuse_unless_original(2)?->get_error_code());
        $this->assertNull(cdcf_refuse_unless_original(1));
    }

    public function test_unmarked_event_without_english_is_its_own_original(): void
    {
        $this->stubGroup([], ['it' => 2], 'event');

        $this->assertNull(cdcf_refuse_unless_original(2));
        $this->assertSame(2, cdcf_translation_source_id(2, 'it'));
    }

    public function test_marked_italian_event_is_the_source(): void
    {
        $this->stubGroup([1 => 'it'], ['en' => 1, 'it' => 2], 'event');

        $this->assertInstanceOf(WP_Error::class, cdcf_refuse_unless_original(1));
        $this->assertNull(cdcf_refuse_unless_original(2));
        $this->assertSame(2, cdcf_translation_source_id(1, 'en'));
    }

    /** Bios, projects and pages are outside this rule. */
    public function test_other_content_is_not_restricted(): void
    {
        $this->stubGroup([10 => 'it'], self::GROUP, 'team_member');

        $this->assertNull(cdcf_refuse_unless_original(10));
    }

    /**
     * Which version the editor's translation box offers to translate from.
     *
     * @param array<int, string> $marks
     * @param array<string, int> $group
     */
    #[DataProvider('sources')]
    public function test_the_box_translates_from_the_original(
        array $marks,
        array $group,
        string $post_type,
        int $post_id,
        string $lang,
        int $from_post,
        int $expected
    ): void {
        $this->stubGroup($marks, $group, $post_type);

        $this->assertSame($expected, cdcf_translation_source_id($post_id, $lang, $from_post));
    }

    /** @return array<string, array{array<int, string>, array<string, int>, string, int, string, int, int}> */
    public static function sources(): array
    {
        $italian = [10 => 'it', 30 => 'it'];
        return [
            'the Italian original itself'         => [$italian, self::GROUP, 'post', 20, 'it', 0, 20],
            'its English translation'             => [$italian, self::GROUP, 'post', 10, 'en', 0, 20],
            'its Spanish translation'             => [$italian, self::GROUP, 'post', 30, 'es', 0, 20],
            'a new Italian article'               => [[], ['it' => 20], 'post', 20, 'it', 0, 20],
            'unmarked, with an English version'   => [[], self::GROUP, 'post', 20, 'it', 0, 10],
            'a new translation of the Italian'    => [[], ['it' => 20], 'post', 99, 'en', 20, 20],
            'a new translation, from the English' => [$italian, self::GROUP, 'post', 99, 'de', 10, 20],
            'the original was deleted'            => [[10 => 'it'], ['en' => 10], 'post', 10, 'en', 0, 0],
            'an English bio'                      => [[], self::GROUP, 'team_member', 10, 'en', 0, 10],
            'an Italian bio'                      => [[], self::GROUP, 'team_member', 20, 'it', 0, 10],
            'a new Italian bio'                   => [[], ['en' => 10], 'team_member', 99, 'it', 10, 10],
            'an Italian bio with no English'      => [[], ['it' => 20], 'team_member', 20, 'it', 0, 0],
        ];
    }

    // ─── "Reviewed" while a translation is in progress ─────────────────

    private const REVIEW_FIELD = ['key' => 'field_translation_reviewed', 'instructions' => 'Tick once reviewed.'];

    /** Post 20 has a translation in this state, started this long ago; it is ticked or not. */
    private function stubJob(string $status, int $age = 60, string $ticked = ''): void
    {
        $meta = [
            '_cdcf_translation_status' => $status,
            '_cdcf_translation_since'  => (string) (time() - $age),
            'translation_reviewed'     => $ticked,
        ];
        Functions\when('get_post_meta')->alias(static fn(int $id, string $key) => $id === 20 ? ($meta[$key] ?? '') : '');
        $_POST['_acf_post_id'] = '20';
    }

    protected function assertPostConditions(): void
    {
        unset($_POST['_acf_post_id']);
    }

    /** @return array<string,array{string}> */
    public static function inProgress(): array
    {
        return ['queued' => ['enqueued'], 'running' => ['processing']];
    }

    #[DataProvider('inProgress')]
    public function test_review_is_disabled_while_a_translation_is_in_progress(string $status): void
    {
        $this->stubJob($status);

        $field = cdcf_lock_review_while_translating(self::REVIEW_FIELD);

        // ACF ignores `disabled` on a true/false field: it is shown as a
        // message instead, which submits nothing.
        $this->assertSame('message', $field['type']);
        $this->assertSame('Translation in progress.', $field['message']);
    }

    public function test_a_review_already_ticked_stays_editable_while_translating(): void
    {
        $this->stubJob('enqueued', 60, '1');

        $this->assertSame(self::REVIEW_FIELD, cdcf_lock_review_while_translating(self::REVIEW_FIELD));
    }

    /** @return array<string,array{string,int}> */
    public static function notInProgress(): array
    {
        return [
            'finished' => ['completed', 60],
            'failed'   => ['failed', 60],
            'never'    => ['', 60],
            'lost'     => ['processing', 7 * 3600],
        ];
    }

    #[DataProvider('notInProgress')]
    public function test_review_is_enabled_when_no_translation_is_in_progress(string $status, int $age): void
    {
        $this->stubJob($status, $age);

        $this->assertSame(self::REVIEW_FIELD, cdcf_lock_review_while_translating(self::REVIEW_FIELD));
        $this->assertNull(cdcf_refuse_review_while_translating(null, 20, 'translation_reviewed', '1'));
        $this->assertTrue(cdcf_validate_review_while_translating(true, 1));
    }

    public function test_a_tick_while_translating_is_refused_on_save(): void
    {
        $this->stubJob('enqueued');

        // Refused wherever the tick comes from: ACF, the REST API's meta, code.
        $this->assertFalse(cdcf_refuse_review_while_translating(null, 20, 'translation_reviewed', '1'));
        $this->assertNull(cdcf_refuse_review_while_translating(null, 20, 'translated_from', 'en'));
        $this->assertSame('Translation in progress', cdcf_validate_review_while_translating(true, 1));
    }

    /** A REST write to post 20 with these fields under `$param`. */
    private static function restWrite(array $fields, string $param = 'meta'): WP_REST_Request
    {
        $request = new WP_REST_Request();
        $request->set_param('id', 20);
        $request->set_param($param, $fields);
        return $request;
    }

    public function test_a_rest_tick_while_translating_says_why_it_is_refused(): void
    {
        $this->stubJob('enqueued');
        $post = new stdClass();

        foreach (['meta', 'acf'] as $param) {
            $error = cdcf_rest_refuse_review_while_translating($post, self::restWrite(['translation_reviewed' => true], $param));

            $this->assertInstanceOf(WP_Error::class, $error);
            $this->assertSame('translation_in_progress', $error->get_error_code());
            $this->assertSame('Translation in progress.', $error->get_error_message());
            $this->assertSame(['status' => 409], $error->get_error_data());
        }
    }

    public function test_other_rest_writes_while_translating_go_through(): void
    {
        $this->stubJob('processing', 60, '1');
        $post = new stdClass();

        $this->assertSame($post, cdcf_rest_refuse_review_while_translating($post, self::restWrite(['translation_reviewed' => true])));
        $this->assertSame($post, cdcf_rest_refuse_review_while_translating($post, self::restWrite(['translation_reviewed' => false])));
        $this->assertSame($post, cdcf_rest_refuse_review_while_translating($post, self::restWrite(['translated_from' => 'en'])));
    }

    public function test_unticking_and_keeping_a_tick_are_allowed(): void
    {
        $this->stubJob('processing', 60, '1');

        $this->assertNull(cdcf_refuse_review_while_translating(null, 20, 'translation_reviewed', '0'));
        $this->assertNull(cdcf_refuse_review_while_translating(null, 20, 'translation_reviewed', '1'));
        $this->assertTrue(cdcf_validate_review_while_translating(true, 1));
    }
}
