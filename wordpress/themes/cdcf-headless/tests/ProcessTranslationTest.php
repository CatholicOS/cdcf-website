<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for cdcf_process_translation() — the WP-Cron orchestrator that
 * pulls translatable strings from a source post, chunks oversized fields,
 * calls the OpenAI client, and writes the translated values back into the
 * target post (title / content / excerpt + ACF fields + featured image +
 * auto-publish gate).
 *
 * Each test stubs the WP + ACF + Polylang functions it actually consults,
 * plus cdcf_openai_translate() itself so the real HTTP path never fires.
 *
 * Brain Monkey ordering trap: declare every stub BEFORE the wholesale
 * function_exists override (otherwise FunctionStub short-circuits and the
 * eval-declared stub function is never created). See allowAllFunctionsToExist().
 */
final class ProcessTranslationTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        // error_log is noisy in the orchestrator (every branch logs).
        // Silence so PHPUnit output stays clean.
        Patchwork\redefine('error_log', static fn(string $msg): bool => true);

        // The orchestrator now writes _cdcf_translation_status post-meta
        // at every exit (entry → processing, returns → completed/failed)
        // so the meta-box UI can poll for completion. Stub at setUp
        // level rather than in stubCommonFunctions() because some tests
        // exercise pre-source-load branches without calling that helper.
        Functions\when('update_post_meta')->justReturn(true);
        Functions\when('delete_post_meta')->justReturn(true);
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        Mockery::close();
        parent::tearDown();
    }

    /**
     * Build a stdClass mimicking the shape of WP_Post that get_post()
     * would return. The orchestrator reads post_title, post_content,
     * post_excerpt, post_type, post_status.
     */
    private function fakePost(array $overrides = []): stdClass
    {
        $post = new stdClass();
        $post->post_title   = 'Sample Title';
        $post->post_content = '<p>Sample content.</p>';
        $post->post_excerpt = 'Sample excerpt.';
        $post->post_type    = 'post';
        $post->post_status  = 'publish';
        foreach ($overrides as $k => $v) {
            $post->$k = $v;
        }
        return $post;
    }

    /**
     * Stub the side-effect-free WP helpers in the happy-path config.
     * Individual tests override what they need to drive specific branches.
     */
    private function stubCommonFunctions(): void
    {
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('get_post_type')->justReturn('post');
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('sanitize_textarea_field')->returnArg(1);
        Functions\when('wp_kses_post')->returnArg(1);
        Functions\when('wp_slash')->returnArg(1);
        Functions\when('wp_json_encode')->alias(static fn($v) => json_encode($v));
        Functions\when('get_option')->alias(
            static fn(string $opt) => $opt === 'cdcf_openai_api_key' ? 'sk-test' : null
        );
        Functions\when('pll_default_language')->justReturn('en');
        // Default to empty so tests that don't care about source language
        // fall through to pll_default_language. Tests exercising a
        // non-default source lang override this per-test.
        Functions\when('pll_get_post_language')->justReturn('');
        Functions\when('get_post_meta')->justReturn('');
        Functions\when('clean_post_cache')->justReturn(null);
        Functions\when('absint')->alias(static fn($v): int => abs((int) $v));
        Functions\when('get_field_objects')->justReturn([]);
        // Stores the fields that say where a translation came from.
        $stored = [];
        Functions\when('update_field')->alias(static function (string $key, $value, int $id) use (&$stored): bool {
            $stored[$id][str_replace(['field_page_', 'field_'], '', $key)] = $value;
            return true;
        });
        Functions\when('get_field')->alias(static function (string $name, $id = 0) use (&$stored) {
            return $stored[(int) $id][$name] ?? '';
        });
        Functions\when('update_post_meta')->justReturn(true);
        Functions\when('wp_update_post')->justReturn(123);
        Functions\when('get_post_thumbnail_id')->justReturn(0);
        Functions\when('set_post_thumbnail')->justReturn(true);
        Functions\when('get_post_status')->justReturn('draft');
        Functions\when('pll_get_post')->justReturn(0);
        Functions\when('wp_get_object_terms')->justReturn([]);
    }

    private function allowAllFunctionsToExist(): void
    {
        Functions\when('function_exists')->alias(static fn(string $name): bool => true);
    }

    // ─── Bail-out branches ────────────────────────────────────────────

    public function test_returns_wp_error_when_source_post_does_not_exist(): void
    {
        Functions\when('get_post')->justReturn(null);
        Functions\expect('cdcf_openai_translate')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('source_missing', $result->get_error_code());
    }

    public function test_returns_true_when_source_has_no_translatable_content(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost([
            'post_title'   => '',
            'post_content' => '',
            'post_excerpt' => '',
        ]));
        Functions\expect('cdcf_openai_translate')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertTrue($result);
    }

    public function test_returns_wp_error_when_openai_api_key_not_configured(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_option')->justReturn(false);
        Functions\when('get_post')->justReturn($this->fakePost());
        Functions\expect('cdcf_openai_translate')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('no_api_key', $result->get_error_code());
    }

    // ─── Happy path (small single-batch post) ─────────────────────────

    public function test_happy_path_writes_translated_title_content_and_excerpt(): void
    {
        $this->stubCommonFunctions();
        // Draft source → auto-publish branch is skipped so there's only
        // one wp_update_post call to capture.
        Functions\when('get_post')->justReturn($this->fakePost(['post_status' => 'draft']));
        Functions\when('cdcf_openai_translate')->justReturn([
            'post_title'   => 'Titolo Tradotto',
            'post_content' => '<p>Contenuto tradotto.</p>',
            'post_excerpt' => 'Estratto tradotto.',
        ]);

        $updateArgs = null;
        Functions\when('wp_update_post')->alias(
            function (array $args) use (&$updateArgs): int {
                $updateArgs = $args;
                return 99;
            }
        );
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertTrue($result);
        $this->assertSame(99, $updateArgs['ID']);
        $this->assertSame('Titolo Tradotto', $updateArgs['post_title']);
        $this->assertSame('<p>Contenuto tradotto.</p>', $updateArgs['post_content']);
        $this->assertSame('Estratto tradotto.', $updateArgs['post_excerpt']);
    }

    // ─── Code blocks ──────────────────────────────────────────────────

    private const CODE = "<pre><code>echo \"a\\n\"  # C:\\dir</code></pre>";

    public function test_code_blocks_are_held_and_restored(): void
    {
        $html = '<p>a</p>' . self::CODE . '<p>b</p><pre class="x"><code>two</code></pre>';

        [$held, $blocks] = cdcf_hold_code_blocks($html);

        $this->assertSame('<p>a</p><pre>CDCF_CODE_0</pre><p>b</p><pre>CDCF_CODE_1</pre>', $held);
        $this->assertSame($html, cdcf_restore_code_blocks($held, $blocks));
    }

    /** Poems and prayers are `<pre>` too, in Substack and in WordPress. */
    public function test_preformatted_text_without_code_is_translated(): void
    {
        $verse = '<pre class="wp-block-verse">Our Father</pre>';
        $this->assertSame([$verse, []], cdcf_hold_code_blocks($verse));

        $code = '<pre class="wp-block-code"><code>ls</code></pre>';
        $this->assertSame([$verse . '<pre>CDCF_CODE_0</pre>', [$code]], cdcf_hold_code_blocks($verse . $code));
    }

    /** PCRE gives up on a long block; the code must be set aside all the same. */
    public function test_a_code_block_over_a_megabyte_is_held(): void
    {
        $code = '<pre><code>' . str_repeat("x = 1\n", 400000) . '</code></pre>';

        [$held, $blocks] = cdcf_hold_code_blocks('<p>a</p>' . $code . '<p>b</p>');

        $this->assertSame('<p>a</p><pre>CDCF_CODE_0</pre><p>b</p>', $held);
        $this->assertSame([$code], $blocks);
    }

    public function test_code_blocks_are_found_whatever_their_case(): void
    {
        $code = '<PRE class="x"><CODE>ls</CODE></PRE>';
        $this->assertSame(['<pre>CDCF_CODE_0</pre>', [$code]], cdcf_hold_code_blocks($code));
        // `<preface>` is not a `<pre>`.
        $this->assertSame(['<preface><code>x</code></preface>', []], cdcf_hold_code_blocks('<preface><code>x</code></preface>'));
    }

    public function test_an_unclosed_code_block_cannot_be_held(): void
    {
        $this->assertNull(cdcf_hold_code_blocks('<p>a</p><pre><code>x'));
    }

    public function test_an_unclosed_pre_without_code_is_text(): void
    {
        $this->assertSame(['<p>a</p><pre>Our Father', []], cdcf_hold_code_blocks('<p>a</p><pre>Our Father'));
    }

    public function test_a_job_whose_code_cannot_be_held_sends_nothing(): void
    {
        $asked = false;
        [$result, $seen] = $this->translateCode(
            static function (string $s) use (&$asked): string {
                $asked = true;
                return $s;
            },
            '<p>Run it.</p><pre><code>echo'
        );

        $this->assertFalse($asked);
        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('code_not_held', $result->get_error_code());
        $this->assertNull($seen->saved);
        $this->assertSame('failed', $seen->meta['_cdcf_translation_status']);
    }

    public function test_a_lost_or_repeated_code_placeholder_is_noticed(): void
    {
        $this->assertNull(cdcf_restore_code_blocks('<p>a</p>', [self::CODE]));
        $this->assertNull(cdcf_restore_code_blocks('<pre>CDCF_CODE_0</pre><pre>CDCF_CODE_0</pre>', [self::CODE]));
    }

    /** Translate an article with a code block; `$answer` maps the text sent to the text returned. */
    private function translateCode(callable $answer, ?string $content = null): array
    {
        $this->stubCommonFunctions();
        Functions\when('wp_slash')->alias(
            static fn(array $v): array => array_map(static fn($x) => is_string($x) ? addslashes($x) : $x, $v)
        );
        Functions\when('get_post')->justReturn($this->fakePost([
            'post_content' => $content ?? '<p>Run it.</p>' . self::CODE,
            'post_status'  => 'draft',
        ]));
        $seen = (object) ['sent' => null, 'saved' => null, 'meta' => []];
        Functions\when('cdcf_openai_translate')->alias(function (array $strings) use ($seen, $answer): array {
            $seen->sent = $strings['post_content'];
            return ['post_title' => 'T', 'post_excerpt' => 'E', 'post_content' => $answer($strings['post_content'])];
        });
        Functions\when('wp_update_post')->alias(function (array $args) use ($seen): int {
            $seen->saved = $args;
            return 99;
        });
        Functions\when('update_post_meta')->alias(function (int $id, string $key, $value) use ($seen): bool {
            $seen->meta[$key] = $value;
            return true;
        });
        $this->allowAllFunctionsToExist();

        return [cdcf_process_translation(99, 100, 'it'), $seen];
    }

    public function test_code_is_not_sent_and_keeps_its_backslashes(): void
    {
        [$result, $seen] = $this->translateCode(static fn(string $s): string => str_replace('Run it.', 'Eseguilo.', $s));

        $this->assertTrue($result);
        $this->assertStringNotContainsString('echo', $seen->sent);
        // WordPress removes one level of slashes when it saves.
        $this->assertSame('<p>Eseguilo.</p>' . self::CODE, stripslashes($seen->saved['post_content']));
    }

    public function test_an_article_is_not_saved_without_its_code(): void
    {
        [$result, $seen] = $this->translateCode(static fn(string $s): string => '<p>Eseguilo.</p>');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('code_block_lost', $result->get_error_code());
        $this->assertNull($seen->saved);
        $this->assertSame('failed', $seen->meta['_cdcf_translation_status']);
    }

    public function test_openai_wp_error_surfaces_unchanged(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost());
        $apiError = new WP_Error('openai_error', 'upstream 500', ['status' => 500]);
        Functions\when('cdcf_openai_translate')->justReturn($apiError);
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertSame($apiError, $result);
    }

    // ─── Chunked-field branch (large post_content) ────────────────────

    public function test_oversized_content_is_chunked_and_reassembled(): void
    {
        $this->stubCommonFunctions();

        // post_content over CDCF_TRANSLATION_CHUNK_CHARS with paragraph
        // boundaries — exactly what triggers the chunking branch.
        // Each paragraph alone (≥3000 chars) exceeds the cap when combined
        // with another, forcing one chunk per paragraph.
        $p1 = '<p>' . str_repeat('a', 3000) . '</p>';
        $p2 = '<p>' . str_repeat('b', 3000) . '</p>';
        $p3 = '<p>' . str_repeat('c', 3000) . '</p>';
        $longContent = $p1 . $p2 . $p3;

        Functions\when('get_post')->justReturn($this->fakePost([
            'post_title'   => '',
            'post_excerpt' => '',
            'post_content' => $longContent,
            'post_status'  => 'draft', // skip auto-publish branch
        ]));

        // First call (empty batch path is bypassed because chunked_fields
        // pulls post_content out; remaining strings empty → batch skipped).
        // Each chunked call returns a translated chunk with the same key.
        $chunkCalls = 0;
        Functions\when('cdcf_openai_translate')->alias(
            function (array $strings) use (&$chunkCalls): array {
                $chunkCalls++;
                $key = array_key_first($strings);
                return [$key => "[chunk-{$chunkCalls}]"];
            }
        );

        $updateArgs = null;
        Functions\when('wp_update_post')->alias(
            function (array $args) use (&$updateArgs): int {
                if (isset($args['post_content'])) {
                    $updateArgs = $args; // capture the translation-write call
                }
                return 99;
            }
        );
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertTrue($result);
        // Three paragraphs at 3000 chars each → 3 chunks → 3 OpenAI calls.
        $this->assertSame(3, $chunkCalls);
        // Translated parts concatenated in order.
        $this->assertSame('[chunk-1][chunk-2][chunk-3]', $updateArgs['post_content']);
    }

    /**
     * @param array<string,string> $source
     * @param list<array<string,string>> $answers One for each call.
     */
    private function assertIncompleteAnswerSavesNothing(array $source, array $answers): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost($source));
        Functions\when('cdcf_openai_translate')->alias(
            static function () use (&$answers): array {
                return array_shift($answers);
            }
        );
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('incomplete_translation', $result->get_error_code());
        $this->assertStringContainsString('post_content', $result->get_error_message());
    }

    public function test_an_answer_without_the_text_is_not_published(): void
    {
        $this->assertIncompleteAnswerSavesNothing([], [['post_title' => 'Titolo', 'post_excerpt' => 'Estratto']]);
    }

    public function test_an_answer_with_an_empty_text_is_not_published(): void
    {
        $this->assertIncompleteAnswerSavesNothing(
            [],
            [['post_title' => 'Titolo', 'post_excerpt' => 'Estratto', 'post_content' => ' ']]
        );
    }

    /** @return array<string,array{string}> */
    public static function failingSteps(): array
    {
        return ['the text' => ['post_content'], 'publishing' => ['post_status']];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('failingSteps')]
    public function test_a_translation_that_cannot_be_saved_has_failed(string $field): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost());
        Functions\when('cdcf_openai_translate')->justReturn(
            ['post_title' => 'X', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X']
        );
        $error   = new WP_Error('db_update_error', 'Could not update post.');
        $updates = [];
        Functions\when('wp_update_post')->alias(
            static function (array $args) use (&$updates, $field, $error): int|WP_Error {
                $updates[] = $args;
                return isset($args[$field]) ? $error : 99;
            }
        );
        $status = '';
        Functions\when('update_post_meta')->alias(
            static function (int $id, string $key, $value) use (&$status): bool {
                $status = $key === '_cdcf_translation_status' ? $value : $status;
                return true;
            }
        );
        $this->allowAllFunctionsToExist();

        $this->assertSame($error, cdcf_process_translation(99, 100, 'it'));
        $this->assertSame('failed', $status);
        $this->assertCount($field === 'post_content' ? 1 : 2, $updates);
    }

    public function test_a_long_text_missing_a_part_is_not_published(): void
    {
        $this->assertIncompleteAnswerSavesNothing(
            [
                'post_title'   => '',
                'post_excerpt' => '',
                'post_content' => '<p>' . str_repeat('a', 2600) . '</p><p>' . str_repeat('b', 2600) . '</p>',
            ],
            [['post_content' => '<p>ok</p>'], ['wrong_key' => 'x']]
        );
    }

    public function test_chunked_call_wp_error_surfaces_immediately(): void
    {
        $this->stubCommonFunctions();

        $p1 = '<p>' . str_repeat('a', 2600) . '</p>';
        $p2 = '<p>' . str_repeat('b', 2600) . '</p>';

        Functions\when('get_post')->justReturn($this->fakePost([
            'post_title'   => '',
            'post_excerpt' => '',
            'post_content' => $p1 . $p2,
        ]));

        $chunkErr = new WP_Error('openai_error', 'still down', ['status' => 503]);
        Functions\when('cdcf_openai_translate')->justReturn($chunkErr);
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertSame($chunkErr, $result);
    }

    // ─── Attachment + ACF + featured-image branches ───────────────────

    public function test_attachment_alt_text_is_translated_into_post_meta(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost([
            'post_type'    => 'attachment',
            'post_title'   => '',
            'post_content' => '',
            'post_excerpt' => '',
        ]));
        Functions\when('get_post_meta')->justReturn('Original alt');
        Functions\when('cdcf_openai_translate')->justReturn([
            'alt_text' => 'Testo alternativo',
        ]);

        $metaWrites = [];
        Functions\when('update_post_meta')->alias(
            function (int $post_id, string $key, $value) use (&$metaWrites): bool {
                $metaWrites[$key] = $value;
                return true;
            }
        );
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertTrue($result);
        $this->assertSame('Testo alternativo', $metaWrites['_wp_attachment_image_alt']);
    }

    public function test_translatable_acf_fields_are_collected_and_written(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost([
            'post_title'   => '',
            'post_content' => '',
            'post_excerpt' => '',
        ]));
        Functions\when('get_field_objects')->justReturn([
            'description' => [
                'name'  => 'description',
                'type'  => 'wysiwyg',
                'value' => '<p>Source description.</p>',
            ],
            'sidebar_image_id' => [
                'name'  => 'sidebar_image_id',
                'type'  => 'image', // NOT in CDCF_TRANSLATABLE_ACF_TYPES
                'value' => 42,
            ],
        ]);
        Functions\when('cdcf_openai_translate')->justReturn([
            'acf_description' => '<p>Descrizione \\ tradotta.</p>',
        ]);

        $fieldWrites = [];
        Functions\when('update_field')->alias(
            function (string $field, $value, int $post_id) use (&$fieldWrites): bool {
                // As ACF stores it, which removes one level of slashes.
                $fieldWrites[$field] = is_string($value) ? stripslashes($value) : $value;
                return true;
            }
        );
        Functions\when('wp_slash')->alias('addslashes');
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertTrue($result);
        $this->assertSame(
            '<p>Descrizione \\ tradotta.</p>',
            $fieldWrites['description']
        );
        // Non-translatable image field copies over from source (since
        // get_field returns '' on the target — see stubCommonFunctions).
        $this->assertSame(42, $fieldWrites['sidebar_image_id']);
    }

    public function test_shared_event_address_fields_are_copied_not_translated(): void
    {
        // Street address, postal code and region are text fields shared
        // across languages: they must never reach OpenAI. The job's last step
        // copies them from the version that counts by then.
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost([
            'post_title'   => '',
            'post_content' => '',
            'post_excerpt' => '',
            'post_type'    => 'event',
        ]));
        Functions\when('get_field_objects')->justReturn([
            'event_city' => [
                'name' => 'event_city', 'type' => 'text', 'value' => 'Roma',
            ],
            'event_street_address' => [
                'name' => 'event_street_address', 'type' => 'text',
                'value' => "Piazza di Sant'Apollinare 49",
            ],
            'event_postal_code' => [
                'name' => 'event_postal_code', 'type' => 'text', 'value' => '00186',
            ],
            'event_region' => [
                'name' => 'event_region', 'type' => 'text', 'value' => 'RM',
            ],
        ]);

        $sent = null;
        Functions\when('cdcf_openai_translate')->alias(
            function (array $strings) use (&$sent): array {
                $sent = $strings;
                // A misbehaving model echoing a shared field must not win.
                return [
                    'acf_event_city'           => 'Rome',
                    'acf_event_street_address' => 'Saint Apollinaris Square 49',
                ];
            }
        );

        $fieldWrites = [];
        Functions\when('update_field')->alias(
            function (string $field, $value, int $post_id) use (&$fieldWrites): bool {
                $fieldWrites[$field] = $value;
                return true;
            }
        );
        $finished = [];
        Patchwork\redefine('cdcf_finish_event_translation', static function (int $original, int $translation) use (&$finished): bool {
            $finished = [$original, $translation];
            return true;
        });
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'en');

        $this->assertTrue($result);
        $this->assertSame(['acf_event_city' => 'Roma'], $sent);
        $this->assertSame('Rome', $fieldWrites['event_city']);
        $this->assertArrayNotHasKey('event_street_address', $fieldWrites);
        $this->assertSame([100, 99], $finished);
    }

    /** With them missing it could be the version that counts. */
    public function test_an_event_translation_without_its_details_is_not_published(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost(['post_type' => 'event']));
        Functions\when('cdcf_openai_translate')->justReturn(['post_title' => 'T', 'post_content' => 'C', 'post_excerpt' => 'E']);
        Patchwork\redefine('cdcf_finish_event_translation', static fn(): bool => false);
        $published = false;
        Functions\when('wp_update_post')->alias(static function (array $data) use (&$published): int {
            $published = $published || isset($data['post_status']);
            return $data['ID'];
        });
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'en');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('event_copies_failed', $result->get_error_code());
        $this->assertFalse($published);
    }

    /** An older job may have put the removed text back. */
    public function test_what_an_event_no_longer_says_is_removed_from_its_translation(): void
    {
        $this->stubCommonFunctions();
        $GLOBALS['wpdb'] = new FakeWpdb();
        $GLOBALS['wpdb']->grantLocks = true;
        Functions\when('get_field_objects')->justReturn([]);
        $removed = [];
        $run = function (string $type) use (&$removed): void {
            $removed = [];
            $posts = [
                100 => $this->fakePost(['post_type' => $type, 'post_excerpt' => '']),
                99  => $this->fakePost(['post_type' => $type, 'post_excerpt' => 'Old']),
            ];
            Functions\when('get_post')->alias(static fn(int $id) => $posts[$id]);
            Functions\when('get_field')->alias(static fn(string $name, $id = 0) => match (true) {
                $name === 'event_venue_name' => $id === 100 ? '' : 'Old hall',
                $name === 'event_city'       => $id === 100 ? 'Roma' : 'Rome',
                $name === 'event_writeup'    => $id === 100 ? '' : '<p>Old</p>',
                $name === 'translated_from'  => $id === 99 ? 'en' : '',
                default                      => '',
            });
            Functions\when('update_field')->alias(static function (string $key, $value, int $id) use (&$removed): bool {
                if ($value === '') {
                    $removed[] = [$key, $id];
                }
                return true;
            });
            Functions\when('wp_update_post')->alias(static function (array $data) use (&$removed): int {
                if (($data['post_excerpt'] ?? null) === '') {
                    $removed[] = ['excerpt', $data['ID']];
                }
                return $data['ID'];
            });
            Functions\when('cdcf_openai_translate')->justReturn(['post_title' => 'T', 'post_content' => 'C']);
        };

        $run('event');
        cdcf_remove_emptied_event_texts(100, 99);
        $this->assertSame([['excerpt', 99], ['field_event_event_venue_name', 99], ['field_event_event_writeup', 99]], $removed);

        foreach (['event' => 3, 'post' => 0] as $type => $times) {
            $run($type);
            cdcf_process_translation(99, 100, 'it');
            $this->assertCount($times, array_filter($removed, static fn(array $r): bool => $r[1] === 99 && !str_contains($r[0], 'translat')), $type);
        }
    }

    public function test_featured_image_copied_using_translated_media_id(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost());
        Functions\when('cdcf_openai_translate')->justReturn(['post_title' => 'X', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X']);
        // Source has a thumbnail (id 500), target doesn't (returns 0).
        $thumbnailCallCount = 0;
        Functions\when('get_post_thumbnail_id')->alias(
            function (int $post_id) use (&$thumbnailCallCount): int {
                $thumbnailCallCount++;
                return $thumbnailCallCount === 1 ? 500 : 0;
            }
        );
        // Polylang translates media 500 → 501 for the 'it' locale.
        Functions\when('pll_get_post')->justReturn(501);

        $thumbnailSet = null;
        Functions\when('set_post_thumbnail')->alias(
            function (int $post_id, int $thumb_id) use (&$thumbnailSet): bool {
                $thumbnailSet = [$post_id, $thumb_id];
                return true;
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_process_translation(99, 100, 'it');

        $this->assertSame([99, 501], $thumbnailSet);
    }

    public function test_published_source_triggers_auto_publish_when_target_is_draft(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost([
            'post_status' => 'publish',
            'post_type'   => 'post',
        ]));
        Functions\when('cdcf_openai_translate')->justReturn(['post_title' => 'X', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X']);
        Functions\when('get_post_status')->justReturn('draft');

        $updates = [];
        Functions\when('wp_update_post')->alias(
            function (array $args) use (&$updates): int {
                $updates[] = $args;
                return 99;
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_process_translation(99, 100, 'it');

        // The final wp_update_post call promotes the target to publish.
        $publishCall = end($updates);
        $this->assertSame(99, $publishCall['ID']);
        $this->assertSame('publish', $publishCall['post_status']);
    }

    // ─── Source-language detection ────────────────────────────────────

    /**
     * Run a translation from an Italian source into English.
     *
     * @return array<int, array{string, mixed, int}> Writes to the origin field.
     */
    private function originWrites(array $source, array|WP_Error $openai, bool $succeeds = true): array
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost($source));
        Functions\when('pll_get_post_language')->justReturn('it');
        Functions\when('cdcf_openai_translate')->justReturn($openai);
        Functions\when('get_post_type')->justReturn($source['post_type'] ?? 'post');

        $writes = [];
        $stored = [];
        Functions\when('get_field')->alias(function (string $name) use (&$stored) {
            return $stored[$name] ?? '';
        });
        Functions\when('update_field')->alias(
            function (string $field, $value, int $post_id) use (&$writes, &$stored): bool {
                $stored[str_replace(['field_page_', 'field_'], '', $field)] = $value;
                if (str_ends_with($field, 'translated_from')) {
                    $writes[] = [$field, $value, $post_id];
                }
                return true;
            }
        );
        $this->allowAllFunctionsToExist();

        $this->assertSame($succeeds, cdcf_process_translation(99, 100, 'en') === true);

        return $writes;
    }

    /** Readers of the English version are told that the original is Italian. */
    public function test_records_the_original_language_on_a_translated_article(): void
    {
        $this->assertSame(
            [['field_translated_from', 'it', 99]],
            $this->originWrites([], ['post_title' => 'Translated title', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X'])
        );
    }

    /** Text pages, such as the privacy policy, show the note too. */
    public function test_records_the_original_language_on_a_translated_page(): void
    {
        $this->assertSame(
            [['field_page_translated_from', 'it', 99]],
            $this->originWrites(['post_type' => 'page'], ['post_title' => 'Translated title', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X'])
        );
    }

    /** Without the mark, readers would take the text for the author's own. */
    public function test_a_translation_whose_origin_is_not_stored_fails_unpublished(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost(['post_type' => 'page']));
        Functions\when('get_post_type')->justReturn('page');
        Functions\when('pll_get_post_language')->justReturn('it');
        Functions\when('cdcf_openai_translate')->justReturn(['post_title' => 'T', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X']);
        Functions\when('update_field')->justReturn(false);
        Functions\when('get_field')->justReturn('');
        Functions\when('get_post_status')->justReturn('publish');
        // The text readers see is not replaced either.
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'en');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('origin_failed', $result->get_error_code());
    }

    /** @return array<string, array{0: bool}> */
    public static function savedOrNot(): array
    {
        return ['the new text is saved' => [true], 'saving fails' => [false]];
    }

    /** New text is never public under the review of the old one. */
    #[\PHPUnit\Framework\Attributes\DataProvider('savedOrNot')]
    public function test_the_review_is_cleared_before_the_text_and_restored_when_saving_fails(bool $saves): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost(['post_type' => 'page']));
        Functions\when('get_post_type')->justReturn('page');
        Functions\when('get_post_status')->justReturn('publish');
        Functions\when('pll_get_post_language')->justReturn('it');
        Functions\when('cdcf_openai_translate')->justReturn(['post_title' => 'T', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X']);
        // A reviewed source: its own marks are not the translation's.
        Functions\when('get_field_objects')->justReturn([
            ['name' => 'translation_reviewed', 'type' => 'true_false', 'value' => true],
        ]);
        update_field('field_page_translated_from', 'de', 99);
        update_field('field_page_translation_reviewed', 1, 99);
        $during = null;
        Functions\when('wp_update_post')->alias(function () use (&$during, $saves) {
            $during = [get_field('translated_from', 99), (bool) get_field('translation_reviewed', 99)];
            return $saves ? 99 : new WP_Error('db', 'Down');
        });
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'en');

        $this->assertSame($saves, $result === true);
        $this->assertSame(['it', false], $during);
        $this->assertSame(
            $saves ? ['it', false] : ['de', true],
            [get_field('translated_from', 99), (bool) get_field('translation_reviewed', 99)]
        );
    }

    /** The field belongs to articles and pages only. */
    public function test_does_not_record_an_origin_for_other_post_types(): void
    {
        $this->assertSame(
            [],
            $this->originWrites(['post_type' => 'project'], ['post_title' => 'Translated title', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X'])
        );
    }

    /** A failed translation leaves the article as it was. */
    public function test_does_not_record_an_origin_when_the_translation_fails(): void
    {
        $this->assertSame(
            [],
            $this->originWrites([], new WP_Error('openai_error', 'Down'), false)
        );
    }

    /** An answer with no text in it leaves the article's text, and so its mark. */
    public function test_does_not_record_an_origin_when_no_text_was_translated(): void
    {
        $this->assertSame([], $this->originWrites([], [], false));
    }

    /** A job queued from a translation is refused before anything is sent. */
    /**
     * @return array<int, array<int, mixed>> Arguments of each wp_set_object_terms() call.
     */
    private function tagWrites(array $source): array
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost($source));
        Functions\when('cdcf_openai_translate')->justReturn(['post_title' => 'Titel', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X']);
        $tag = new stdClass();
        $tag->term_id = 169;
        $tag->name    = 'open source';
        Functions\when('wp_get_object_terms')->justReturn([$tag]);
        Functions\when('pll_get_term')->justReturn(269);
        Functions\when('pll_set_term_language')->justReturn(true);
        Functions\when('pll_save_term_translations')->justReturn(true);
        Functions\when('pll_get_term_translations')->justReturn([]);
        $writes = [];
        Functions\when('wp_set_object_terms')->alias(
            function (...$args) use (&$writes): array {
                $writes[] = $args;
                return [];
            }
        );
        $this->allowAllFunctionsToExist();

        $this->assertTrue(cdcf_process_translation(99, 100, 'de'));

        return $writes;
    }

    public function test_copies_the_tags_to_a_translated_article(): void
    {
        $this->assertSame([[99, [269], 'post_tag', true]], $this->tagWrites([]));
    }

    public function test_does_not_copy_tags_for_other_post_types(): void
    {
        $this->assertSame([], $this->tagWrites(['post_type' => 'page']));
    }

    public function test_refuses_to_translate_a_translation(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('get_field')->alias(
            static fn(string $name, int $id): string => $name === 'translated_from' && $id === 100 ? 'it' : ''
        );
        Functions\expect('cdcf_openai_translate')->never();
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_process_translation(99, 100, 'it');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('not_the_original', $result->get_error_code());
    }

    public function test_source_language_read_from_source_post_not_site_default(): void
    {
        // An author drafted a bio in German. The OpenAI prompt must say
        // "translate from German to Italian", not "from English to Italian"
        // (which it did before the pll_get_post_language($source_id) fix).
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost(['post_status' => 'draft']));
        Functions\when('pll_get_post_language')->justReturn('de');

        $capturedSourceName = null;
        Functions\when('cdcf_openai_translate')->alias(
            function (array $strings, string $source_name, string $target_name) use (&$capturedSourceName): array {
                $capturedSourceName = $source_name;
                return array_map(static fn(): string => 'X', $strings);
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_process_translation(99, 100, 'it');

        $this->assertSame('German', $capturedSourceName);
    }

    public function test_source_language_falls_back_to_site_default_when_unset(): void
    {
        // Source post not yet linked into a Polylang group
        // (pll_get_post_language → ''); fall back to the site default so
        // legacy callers (everything that seeds in EN) keep working.
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost(['post_status' => 'draft']));
        Functions\when('pll_get_post_language')->justReturn('');
        Functions\when('pll_default_language')->justReturn('en');

        $capturedSourceName = null;
        Functions\when('cdcf_openai_translate')->alias(
            function (array $strings, string $source_name, string $target_name) use (&$capturedSourceName): array {
                $capturedSourceName = $source_name;
                return array_map(static fn(): string => 'X', $strings);
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_process_translation(99, 100, 'it');

        $this->assertSame('English', $capturedSourceName);
    }

    public function test_does_not_auto_publish_when_target_already_published(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->fakePost([
            'post_status' => 'publish',
        ]));
        Functions\when('cdcf_openai_translate')->justReturn(['post_title' => 'X', 'post_content' => '<p>X</p>', 'post_excerpt' => 'X']);
        Functions\when('get_post_status')->justReturn('publish');

        $updates = [];
        Functions\when('wp_update_post')->alias(
            function (array $args) use (&$updates): int {
                $updates[] = $args;
                return 99;
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_process_translation(99, 100, 'it');

        // Only one wp_update_post call — the translation write. No
        // status-promotion call should follow.
        foreach ($updates as $args) {
            $this->assertArrayNotHasKey('post_status', $args);
        }
    }
}
