<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * cdcf_record_translation_origin() marks an AI-translated article with the
 * language of its original, which readers see as a note on the article.
 *
 * In each test, post 100 is the post translated from and 99 the result.
 */
final class TranslationOriginTest extends TestCase
{
    /** @var array<int, array{string, string, int}> Captured update_field() calls. */
    private array $writes = [];

    /** Capture field writes. */
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->writes = [];
        Functions\when('update_field')->alias(
            function (string $field, $value, int $post_id): bool {
                $this->writes[] = [$field, $value, $post_id];
                return true;
            }
        );
    }

    /** Tear Brain Monkey down after each test. */
    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    /** Give the source post its own mark: the language it came from. */
    private function stubSourceMark(string $mark): void
    {
        $this->stubMarks([100 => $mark]);
    }

    /**
     * Give posts their marks, and make them one translation group.
     *
     * @param array<int, string>    $marks Post id => language it came from.
     * @param array<string, int>    $group Language => post id.
     */
    private function stubMarks(array $marks, array $group = []): void
    {
        Functions\when('get_field')->alias(
            static fn(string $name, int $post_id): ?string =>
                $name === 'translated_from' ? ($marks[$post_id] ?? null) : null
        );
        Functions\when('pll_get_post_translations')->justReturn($group);
    }

    /** An article translated straight from its original. */
    public function test_records_the_source_language(): void
    {
        $this->stubSourceMark('');

        cdcf_record_translation_origin(99, 100, 'it', 'en');

        $this->assertSame([['field_translated_from', 'it', 99]], $this->writes);
    }

    /** Italian original → English → German: the German names Italian. */
    public function test_a_translation_of_a_translation_names_the_true_original(): void
    {
        $this->stubSourceMark('it');

        cdcf_record_translation_origin(99, 100, 'en', 'de');

        $this->assertSame([['field_translated_from', 'it', 99]], $this->writes);
    }

    /** The Italian original is overwritten from its English translation. */
    public function test_retranslating_the_original_makes_the_source_the_original(): void
    {
        $this->stubSourceMark('it');

        cdcf_record_translation_origin(99, 100, 'en', 'it');

        $this->assertSame([
            ['field_translated_from', 'en', 99],
            ['field_translated_from', '', 100],
        ], $this->writes);
    }

    /** Spanish must not go on naming an Italian text that is gone. */
    public function test_retranslating_the_original_corrects_the_other_translations(): void
    {
        $this->stubMarks(
            [100 => 'it', 101 => 'it', 102 => '', 103 => 'fr'],
            ['en' => 100, 'it' => 99, 'es' => 101, 'de' => 102, 'pt' => 103]
        );

        cdcf_record_translation_origin(99, 100, 'en', 'it');

        // German was reviewed by a person and Portuguese names another
        // original: both stay as they are.
        $this->assertSame([
            ['field_translated_from', 'en', 99],
            ['field_translated_from', '', 100],
            ['field_translated_from', 'en', 101],
        ], $this->writes);
    }

    /** The same holds once a person has reviewed the source and cleared its mark. */
    public function test_a_reviewed_source_also_corrects_the_other_translations(): void
    {
        $this->stubMarks(
            [100 => '', 101 => 'it', 102 => ''],
            ['en' => 100, 'it' => 99, 'es' => 101, 'de' => 102]
        );

        cdcf_record_translation_origin(99, 100, 'en', 'it');

        $this->assertSame([
            ['field_translated_from', 'en', 99],
            ['field_translated_from', 'en', 101],
        ], $this->writes);
    }
}
