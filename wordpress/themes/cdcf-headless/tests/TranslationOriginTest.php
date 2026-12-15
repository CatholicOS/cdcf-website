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
        Functions\when('get_field')->alias(
            static fn(string $name, int $post_id): ?string =>
                $name === 'translated_from' && $post_id === 100 && $mark !== '' ? $mark : null
        );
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
}
