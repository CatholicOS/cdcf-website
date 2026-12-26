<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for the atomic /cdcf/v1/translate-all path
 * (includes/handlers/translate-all.php).
 *
 * The key invariant under test: pll_save_post_translations() is called
 * EXACTLY ONCE per cdcf_enqueue_all_translations() call, with the FULL
 * {source_lang→source_id, …, target_lang→post_id} map populated. This is
 * the structural fix for the read-modify-write race that orphaned 2-3 of
 * 5 translations on the prior per-language fan-out path (media 1385, 1409).
 */
final class TranslateAllHandlerTest extends TestCase
{
    /** @var array<int, array<string,int>> */
    private array $saveCalls = [];

    /** @var array<string, mixed> */
    private array $metaStore = [];

    /** @var list<int> Targets handed to cdcf_enqueue_translation(). */
    private array $enqueued = [];

    /** @var list<int> Targets the handler itself marked queued. */
    private array $statusSet = [];

    /** @var list<array{0:string, 1:int|null}> capability checks */
    private array $capChecks = [];
    /** @var list<array{0:string, 1:int|null}> capabilities the caller lacks */
    private array $lacks = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->saveCalls = [];
        $this->metaStore = [];
        $this->enqueued  = [];
        $this->statusSet = [];

        // Capture every pll_save_post_translations call so we can assert the
        // single-call invariant and inspect the payload it was given.
        Functions\when('pll_save_post_translations')->alias(
            function (array $translations): bool {
                $this->saveCalls[] = $translations;
                return true;
            }
        );

        // No-op stubs for everything the helper touches but the test doesn't
        // need to assert against directly.
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('pll_set_post_language')->justReturn(true);
        Functions\when('pll_default_language')->justReturn('en');
        Functions\when('pll_languages_list')->justReturn(['en', 'it', 'es', 'fr', 'pt', 'de']);
        Functions\when('cdcf_enqueue_translation')->alias(function (int $pid): string {
            $this->enqueued[] = $pid;
            return 'redis';
        });
        Functions\when('wp_schedule_single_event')->justReturn(true);
        Functions\when('spawn_cron')->justReturn(null);
        Functions\when('cdcf_translation_status_set_enqueued')->alias(function (int $pid): void {
            $this->statusSet[] = $pid;
        });
        Functions\when('get_post_meta')->justReturn('');
        Functions\when('update_post_meta')->alias(
            function (int $post_id, string $key, $value): bool {
                $this->metaStore[(string) $post_id][$key] = $value;
                return true;
            }
        );
        Functions\when('delete_post_meta')->justReturn(true);
        Functions\when('get_post_type')->justReturn('attachment');
        Functions\when('get_field')->justReturn('');
        // The reparent backfill sweep only runs for hierarchical types; these
        // tests exercise flat posts, so it must no-op.
        Functions\when('is_post_type_hierarchical')->justReturn(false);
        $this->capChecks = [];
        $this->lacks     = [];
        Functions\when('current_user_can')->alias(function (string $cap, $id = null): bool {
            $this->capChecks[] = [$cap, $id];
            return !in_array([$cap, $id], $this->lacks, true);
        });
        Functions\when('get_post_type_object')->alias(
            static fn(string $type) => (object) ['cap' => (object) ['publish_posts' => $type === 'page' ? 'publish_pages' : 'publish_posts']]
        );
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        Mockery::close();
        parent::tearDown();
    }

    private function allowAllFunctionsToExist(): void
    {
        Functions\when('function_exists')->alias(static fn(string $name): bool => true);
    }

    private function makeSource(array $overrides = []): stdClass
    {
        $source = new stdClass();
        $source->ID          = 1409;
        $source->post_title  = 'Stephanie Quesnelle';
        $source->post_type   = 'attachment';
        $source->post_status = 'inherit';
        $source->post_author = 7;
        $source->post_parent = 0;
        $source->post_mime_type = 'image/jpeg';
        foreach ($overrides as $k => $v) {
            $source->$k = $v;
        }
        return $source;
    }

    // ─── The core invariant ──────────────────────────────────────────

    public function test_pll_save_post_translations_is_called_exactly_once_with_full_map(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        // No prior translations for any lang — every call creates a new draft.
        Functions\when('pll_get_post')->justReturn(0);

        // Sequential insert IDs so we can verify the map.
        $nextId = 1410;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertIsArray($result);
        // The single-call structural fix:
        $this->assertCount(
            1,
            $this->saveCalls,
            'pll_save_post_translations must be called EXACTLY once — this is the structural fix for the orphan-translations race.'
        );
        // The full map:
        $this->assertSame(
            ['en' => 1409, 'it' => 1410, 'es' => 1411, 'fr' => 1412, 'pt' => 1413, 'de' => 1414],
            $this->saveCalls[0]
        );
        // And the return payload reflects the queued targets:
        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], array_keys($result['post_ids']));
        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], $result['queued']);
    }

    public function test_preserves_prior_links_when_some_languages_already_exist(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        // Source already has IT linked from an earlier session — that
        // link must survive (not get overwritten with a fresh draft).
        Functions\when('pll_get_post_translations')->justReturn(['en' => 1409, 'it' => 9999]);
        Functions\when('pll_get_post')->alias(
            static fn(int $source_id, string $lang): int => $lang === 'it' ? 9999 : 0
        );

        $nextId = 1500;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertCount(1, $this->saveCalls);
        $saved = $this->saveCalls[0];
        // IT keeps its pre-existing post id; the other four get fresh drafts.
        $this->assertSame(9999, $saved['it']);
        $this->assertSame(1409, $saved['en']);
        $this->assertContains($saved['es'], [1500, 1501, 1502, 1503]);
        $this->assertSame(9999, $result['post_ids']['it']);
    }

    // ─── Error paths ─────────────────────────────────────────────────

    public function test_missing_source_id_returns_400(): void
    {
        $this->allowAllFunctionsToExist();
        $result = cdcf_enqueue_all_translations(0);
        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('missing_source', $result->get_error_code());
        $this->assertSame(400, $result->get_error_data()['status']);
        $this->assertSame([], $this->saveCalls, 'Must not touch the Polylang group when input is invalid.');
    }

    public function test_unknown_source_post_returns_404(): void
    {
        Functions\when('get_post')->justReturn(null);
        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(99999);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('not_found', $result->get_error_code());
        $this->assertSame(404, $result->get_error_data()['status']);
        $this->assertSame([], $this->saveCalls);
    }

    public function test_polylang_missing_returns_500_without_touching_anything(): void
    {
        Functions\when('function_exists')->alias(
            static fn(string $name): bool => !in_array($name, ['pll_set_post_language', 'pll_languages_list'], true)
        );

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('polylang_missing', $result->get_error_code());
        $this->assertSame([], $this->saveCalls);
    }

    public function test_save_failure_rolls_back_newly_created_posts(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);

        $nextId = 2000;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });

        // Capture every wp_delete_post call so we can assert the rollback.
        $deleted = [];
        Functions\when('wp_delete_post')->alias(
            function (int $id, bool $force = false) use (&$deleted): bool {
                $deleted[] = [$id, $force];
                return true;
            }
        );

        // Override the save stub to fail.
        Functions\when('pll_save_post_translations')->alias(
            function (array $translations): bool {
                $this->saveCalls[] = $translations;
                return false;
            }
        );

        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('link_failed', $result->get_error_code());
        // Five drafts created (2000..2004), all five must be force-deleted.
        $this->assertCount(5, $deleted);
        foreach ($deleted as [$id, $force]) {
            $this->assertGreaterThanOrEqual(2000, $id);
            $this->assertLessThanOrEqual(2004, $id);
            $this->assertTrue($force, 'Rollback must force-delete (skip trash).');
        }
    }

    public function test_single_language_create_failure_does_not_block_the_others(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);

        // Make the FR insert fail; others succeed.
        $calls = 0;
        Functions\when('wp_insert_post')->alias(function () use (&$calls) {
            $calls++;
            // 1=it, 2=es, 3=fr (fails), 4=pt, 5=de — matches pll_languages_list order
            if ($calls === 3) {
                return new WP_Error('insert_failed', 'simulated');
            }
            return 3000 + $calls;
        });

        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertIsArray($result);
        $this->assertCount(1, $this->saveCalls, 'Still one atomic save — the survivors are linked.');
        // FR absent from the saved group + errors array carries the reason.
        $this->assertArrayNotHasKey('fr', $this->saveCalls[0]);
        $this->assertNotEmpty($result['errors']);
        $this->assertMatchesRegularExpression('/\[fr\]/', $result['errors'][0]);
        // The four survivors are still queued.
        $this->assertSame(['it', 'es', 'pt', 'de'], $result['queued']);
    }

    // ─── cdcf_create_or_reuse_translation_draft direct branches ──────

    public function test_helper_reuses_existing_translation_without_inserting(): void
    {
        Functions\when('pll_get_post')->justReturn(7777);
        // Insert path must not run when a reuse is available — assert with
        // expect() so the test fails loudly if the function ever regresses.
        Functions\expect('wp_insert_post')->never();
        $this->allowAllFunctionsToExist();

        $source = $this->makeSource();
        $result = cdcf_create_or_reuse_translation_draft($source, 'it');

        $this->assertSame(['post_id' => 7777, 'reused' => true, 'errors' => []], $result);
    }

    public function test_helper_propagates_post_parent_via_parent_translation(): void
    {
        $source = $this->makeSource(['post_parent' => 100]);

        // Capture insert args so we can assert post_parent is the parent's
        // translation, not the source's parent id.
        $inserted = null;
        Functions\when('wp_insert_post')->alias(function (array $args) use (&$inserted): int {
            $inserted = $args;
            return 5000;
        });
        // pll_get_post: 0 for the target-lang lookup of the source (not yet
        // translated); 200 for the parent's it translation.
        Functions\when('pll_get_post')->alias(
            static fn(int $id, string $lang): int => ($id === 100 && $lang === 'it') ? 200 : 0
        );
        $this->allowAllFunctionsToExist();

        $result = cdcf_create_or_reuse_translation_draft($source, 'it');

        $this->assertSame(5000, $result['post_id']);
        $this->assertFalse($result['reused']);
        $this->assertSame(200, $inserted['post_parent']);
    }

    public function test_helper_uses_draft_status_and_no_attachment_plumbing_for_non_attachment(): void
    {
        $inserted = null;
        Functions\when('wp_insert_post')->alias(function (array $args) use (&$inserted): int {
            $inserted = $args;
            return 6000;
        });
        Functions\when('pll_get_post')->justReturn(0);
        // get_post_meta must not run for non-attachment — assert with expect.
        Functions\expect('get_post_meta')->never();
        $this->allowAllFunctionsToExist();

        $source = $this->makeSource([
            'post_type' => 'post',
            'post_status' => 'publish',
            'post_mime_type' => '',
        ]);
        $result = cdcf_create_or_reuse_translation_draft($source, 'it');

        $this->assertSame(6000, $result['post_id']);
        $this->assertSame('draft', $inserted['post_status']);
        $this->assertArrayNotHasKey('post_mime_type', $inserted);
    }

    public function test_helper_gives_the_date_of_a_published_article(): void
    {
        Functions\when('pll_get_post')->justReturn(0);
        Functions\when('pll_set_post_language')->justReturn(true);
        $inserted = null;
        Functions\when('wp_insert_post')->alias(function (array $args) use (&$inserted): int {
            $inserted = $args;
            return 800;
        });
        $this->allowAllFunctionsToExist();

        cdcf_create_or_reuse_translation_draft($this->makeSource([
            'post_type'     => 'post',
            'post_status'   => 'publish',
            'post_date'     => '2026-12-01 20:20:32',
            'post_date_gmt' => '2026-12-01 19:20:32',
        ]), 'it');

        $this->assertSame('2026-12-01 20:20:32', $inserted['post_date']);
        $this->assertSame('2026-12-01 19:20:32', $inserted['post_date_gmt']);
    }

    public function test_helper_returns_wp_error_when_insert_fails(): void
    {
        Functions\when('pll_get_post')->justReturn(0);
        Functions\when('wp_insert_post')->justReturn(new WP_Error('boom', 'simulated'));
        $this->allowAllFunctionsToExist();

        $result = cdcf_create_or_reuse_translation_draft($this->makeSource(), 'it');

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('insert_failed', $result->get_error_code());
        $this->assertSame(500, $result->get_error_data()['status']);
    }

    public function test_helper_records_attachment_plumbing_failures_but_keeps_post(): void
    {
        Functions\when('pll_get_post')->justReturn(0);
        Functions\when('wp_insert_post')->justReturn(8000);
        // Both attachment meta lookups return non-empty so the plumbing runs.
        Functions\when('get_post_meta')->alias(
            static fn(int $id, string $key): mixed => match ($key) {
                '_wp_attached_file' => '2026/06/file.jpg',
                '_wp_attachment_metadata' => ['w' => 1, 'h' => 2],
                default => '',
            }
        );
        // Force BOTH writes to "fail" (return false) so both error branches
        // run. Override the array-store stub from setUp().
        Functions\when('update_post_meta')->justReturn(false);
        $this->allowAllFunctionsToExist();

        $result = cdcf_create_or_reuse_translation_draft($this->makeSource(), 'it');

        $this->assertSame(8000, $result['post_id']);
        $this->assertFalse($result['reused']);
        $this->assertCount(2, $result['errors']);
        $this->assertStringContainsString('_wp_attached_file', $result['errors'][0]);
        $this->assertStringContainsString('_wp_attachment_metadata', $result['errors'][1]);
    }

    // ─── cdcf_enqueue_all_translations: remaining error paths ────────

    public function test_returns_no_source_lang_error_when_both_lookups_empty(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        // Both pll_get_post_language and pll_default_language fall through.
        Functions\when('pll_get_post_language')->justReturn('');
        Functions\when('pll_default_language')->justReturn('');
        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('no_source_lang', $result->get_error_code());
        $this->assertSame([], $this->saveCalls);
    }

    public function test_returns_no_targets_error_when_only_source_lang_configured(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        // Only English configured — no targets to translate to.
        Functions\when('pll_languages_list')->justReturn(['en']);
        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('no_targets', $result->get_error_code());
        $this->assertSame(400, $result->get_error_data()['status']);
        $this->assertSame([], $this->saveCalls);
    }

    public function test_returns_all_creates_failed_when_every_language_insert_fails(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);
        Functions\when('wp_insert_post')->justReturn(new WP_Error('boom', 'simulated'));
        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('all_creates_failed', $result->get_error_code());
        $this->assertSame([], $this->saveCalls, 'Never reaches the link step when no draft was created.');
    }

    public function test_falls_back_to_wp_cron_when_redis_enqueue_helper_missing(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);
        $nextId = 9100;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        // Pretend the cdcf-redis-translations plugin isn't loaded — the
        // function should fall back to wp_schedule_single_event + spawn_cron.
        Functions\when('function_exists')->alias(
            static fn(string $name): bool => $name !== 'cdcf_enqueue_translation'
        );
        $scheduled = [];
        Functions\when('wp_schedule_single_event')->alias(
            function (int $ts, string $hook, array $args) use (&$scheduled): bool {
                $scheduled[] = [$hook, $args];
                return true;
            }
        );

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertIsArray($result);
        $this->assertSame('wp-cron', $result['queue']);
        $this->assertCount(5, $scheduled, 'One wp-cron event per target lang.');
        foreach ($scheduled as [$hook, $_]) {
            $this->assertSame('cdcf_async_translate', $hook);
        }
    }

    public function test_wp_cron_fallback_records_each_queued_status_itself(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);
        $nextId = 9100;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        // Without the queue plugin nothing announces the job, so the handler
        // records what the plugin's listener would: source, queued status
        // and round.
        Functions\when('function_exists')->alias(
            static fn(string $name): bool => $name !== 'cdcf_enqueue_translation'
        );
        $recorded = [];
        Functions\when('cdcf_activity_on_enqueued')->alias(
            function (int $pid, int $source, string $lang, ...$extra) use (&$recorded): void {
                $recorded[] = [$pid, $source, $lang, ...$extra];
            }
        );

        cdcf_enqueue_all_translations(1409);

        $this->assertSame([
            [9100, 1409, 'it'],
            [9101, 1409, 'es'],
            [9102, 1409, 'fr'],
            [9103, 1409, 'pt'],
            [9104, 1409, 'de'],
        ], $recorded);
    }

    public function test_wp_cron_fallback_leaves_out_a_language_cron_refused(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);
        $nextId = 9100;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        Functions\when('function_exists')->alias(
            static fn(string $name): bool => $name !== 'cdcf_enqueue_translation'
        );
        Functions\when('cdcf_translation_queue_on_cron')->alias(
            static fn(int $pid): bool => $pid !== 9101
        );

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertSame(['it', 'fr', 'pt', 'de'], $result['queued']);
        $this->assertNotEmpty(array_filter($result['errors'], static fn(string $e): bool => str_contains($e, 'es')));
    }

    public function test_queue_plugin_that_could_not_queue_a_language_is_reported(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);
        $nextId = 9100;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        $this->allowAllFunctionsToExist();
        Functions\when('cdcf_enqueue_translation')->alias(
            static fn(int $pid): string => $pid === 9101 ? '' : 'redis'
        );

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertSame(['it', 'fr', 'pt', 'de'], $result['queued']);
    }

    public function test_queue_plugin_path_leaves_the_queued_status_to_its_listener(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);
        $nextId = 9100;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        $this->allowAllFunctionsToExist();
        // cdcf_enqueue_translation() fires cdcf_translation_enqueued, whose
        // listener writes the status; a second write after it could wipe the
        // progress of a worker that has already started.

        Functions\expect('cdcf_activity_on_enqueued')->never();

        cdcf_enqueue_all_translations(1409);

        $this->assertSame([9100, 9101, 9102, 9103, 9104], $this->enqueued);
        $this->assertSame([], $this->statusSet);
    }

    // ─── Admin-ajax wrapper ──────────────────────────────────────────

    public function test_ajax_wrapper_rejects_users_without_edit_posts(): void
    {
        Functions\when('check_ajax_referer')->justReturn(1);
        Functions\when('current_user_can')->justReturn(false);
        Functions\when('wp_send_json_success')->alias(
            static function (mixed $data = null): never {
                throw new CdcfAjaxSuccess($data);
            }
        );
        Functions\when('wp_send_json_error')->alias(
            static function (mixed $data = null): never {
                throw new CdcfAjaxError($data);
            }
        );
        // Must bail before calling the core function.
        Functions\expect('cdcf_enqueue_all_translations')->never();
        $this->allowAllFunctionsToExist();

        $_POST = ['source_id' => 1409];
        try {
            cdcf_ajax_ai_translate_all();
            $this->fail('Expected CdcfAjaxError.');
        } catch (CdcfAjaxError $e) {
            $this->assertSame('Insufficient permissions.', $e->data);
        }
    }

    public function test_ajax_wrapper_surfaces_wp_error_as_json_error(): void
    {
        Functions\when('check_ajax_referer')->justReturn(1);
        Functions\when('current_user_can')->justReturn(true);
        Functions\when('get_post')->justReturn(null); // makes the core return not_found
        Functions\when('wp_send_json_success')->alias(
            static function (mixed $data = null): never {
                throw new CdcfAjaxSuccess($data);
            }
        );
        Functions\when('wp_send_json_error')->alias(
            static function (mixed $data = null): never {
                throw new CdcfAjaxError($data);
            }
        );
        $this->allowAllFunctionsToExist();

        $_POST = ['source_id' => 99999];
        try {
            cdcf_ajax_ai_translate_all();
            $this->fail('Expected CdcfAjaxError.');
        } catch (CdcfAjaxError $e) {
            $this->assertStringContainsString('not found', $e->data);
        }
    }

    public function test_ajax_wrapper_sends_success_payload_on_happy_path(): void
    {
        Functions\when('check_ajax_referer')->justReturn(1);
        Functions\when('current_user_can')->justReturn(true);
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);
        $nextId = 7100;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        Functions\when('wp_send_json_success')->alias(
            static function (mixed $data = null): never {
                throw new CdcfAjaxSuccess($data);
            }
        );
        Functions\when('wp_send_json_error')->alias(
            static function (mixed $data = null): never {
                throw new CdcfAjaxError($data);
            }
        );
        $this->allowAllFunctionsToExist();

        $_POST = ['source_id' => 1409];
        try {
            cdcf_ajax_ai_translate_all();
            $this->fail('Expected CdcfAjaxSuccess.');
        } catch (CdcfAjaxSuccess $e) {
            $this->assertSame('Translations queued.', $e->data['message']);
            $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], array_keys($e->data['post_ids']));
        }
    }

    // ─── REST wrapper ────────────────────────────────────────────────

    public function test_rest_wrapper_returns_202_payload_on_happy_path(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource());
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn([]);
        Functions\when('pll_get_post')->justReturn(0);
        $nextId = 7200;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        $this->allowAllFunctionsToExist();

        $req = new WP_REST_Request();
        $req->set_param('source_id', 1409);

        $response = cdcf_rest_translate_all($req);

        $this->assertInstanceOf(WP_REST_Response::class, $response);
        $this->assertSame(202, $response->get_status());
        $data = $response->get_data();
        $this->assertSame('Translations queued.', $data['message']);
        $this->assertSame(['it', 'es', 'fr', 'pt', 'de'], array_keys($data['post_ids']));
    }

    public function test_rest_wrapper_propagates_wp_error_from_core(): void
    {
        Functions\when('get_post')->justReturn(null);
        $this->allowAllFunctionsToExist();

        $req = new WP_REST_Request();
        $req->set_param('source_id', 99999);

        $result = cdcf_rest_translate_all($req);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('not_found', $result->get_error_code());
        $this->assertSame(404, $result->get_error_data()['status']);
    }

    /** An article's translation is never translated in turn. */
    public function test_refuses_a_source_that_is_a_translation(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource(['post_type' => 'post']));
        Functions\when('get_post_type')->justReturn('post');
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('get_field')->justReturn('it');
        Functions\expect('wp_insert_post')->never();
        $this->allowAllFunctionsToExist();

        $result = cdcf_enqueue_all_translations(1409);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('not_the_original', $result->get_error_code());
        $this->assertSame([], $this->saveCalls);
    }

    /** Until the jobs have run, an empty draft must not pass for the original. */
    #[\PHPUnit\Framework\Attributes\TestWith(['post'])]
    #[\PHPUnit\Framework\Attributes\TestWith(['page'])]
    public function test_new_drafts_name_their_original_at_once(string $type): void
    {
        Functions\when('get_post')->justReturn($this->makeSource(['post_type' => $type]));
        Functions\when('get_post_type')->justReturn($type);
        Functions\when('pll_get_post_language')->justReturn('it');
        Functions\when('pll_get_post_translations')->justReturn(['it' => 1409, 'es' => 1500]);
        Functions\when('pll_get_post')->alias(static fn(int $id, string $lang): int => $lang === 'es' ? 1500 : 0);
        $next = 1600;
        Functions\when('wp_insert_post')->alias(function () use (&$next): int {
            return $next++;
        });
        $writes = [];
        Functions\when('update_field')->alias(
            function (string $field, $value, int $id) use (&$writes): bool {
                $writes[] = [$field, $value, $id];
                return true;
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_enqueue_all_translations(1409);

        // English, French, Portuguese and German are new; Spanish has text.
        $this->assertSame(
            [1600, 1601, 1602, 1603],
            array_column(array_filter($writes, static fn($w): bool => $w[0] === ($type === 'page' ? 'field_page_translated_from' : 'field_translated_from') && $w[1] === 'it'), 2)
        );
    }

    // ─── Events: the new versions take the details ───────────────────

    /** What happened, in order: lock, link, copied fields, queued, unlock, deleted. */
    private array $steps = [];
    /** @var array<int, array<string, mixed>> */
    private array $fields = [];

    /** An Italian event, 1409, whose Spanish version, 1500, exists already. */
    private function stubEvent(string $type = 'event', bool $lock_free = true): void
    {
        $this->steps  = [];
        $this->fields = [1409 => [
            'event_timezone'       => 'America/New_York',
            'event_attendance'     => 'online',
            'event_price_currency' => 'EUR',
        ]];
        Functions\when('get_post')->justReturn($this->makeSource(['post_type' => $type]));
        Functions\when('get_post_type')->justReturn($type);
        Functions\when('get_post_status')->justReturn('draft');
        Functions\when('clean_post_cache')->justReturn(null);
        Functions\when('absint')->alias(static fn($v): int => abs((int) $v));
        Functions\when('pll_get_post_language')->justReturn('it');
        Functions\when('pll_get_post_translations')->justReturn(['it' => 1409, 'es' => 1500]);
        Functions\when('pll_get_post')->alias(static fn(int $id, string $lang): int => $lang === 'es' ? 1500 : 0);
        Functions\when('pll_save_post_translations')->alias(function (): bool {
            $this->steps[] = 'link';
            return true;
        });
        $next = 1600;
        Functions\when('wp_insert_post')->alias(function () use (&$next): int {
            return $next++;
        });
        Functions\when('wp_delete_post')->alias(function (int $id): bool {
            $this->steps[] = "delete {$id}";
            return true;
        });
        Functions\when('get_field')->alias(fn(string $name, int $id) => $this->fields[$id][$name] ?? '');
        Functions\when('update_field')->alias(function (string $key, $value, int $id): bool {
            $this->fields[$id][(string) preg_replace('/^field_event_/', '', $key)] = $value;
            $this->steps[] = "write {$id}";
            return true;
        });
        Functions\when('cdcf_enqueue_translation')->alias(function (int $id): string {
            $this->steps[] = "queue {$id}";
            return 'redis';
        });
        $GLOBALS['wpdb'] = new class($this->steps, $lock_free) {
            public function __construct(private array &$steps, private bool $free) {}
            public function prepare(string $sql, ...$args): string
            {
                return vsprintf(str_replace('%d', '%s', $sql), $args);
            }
            public function get_var(string $sql): string
            {
                $this->steps[] = str_contains($sql, 'GET_LOCK(cdcf_my_article_1409') ? 'lock' : 'unlock';
                return $this->free ? '1' : '0';
            }
        };
        $this->allowAllFunctionsToExist();
    }

    public function test_new_versions_of_an_event_take_its_details_before_they_are_queued(): void
    {
        $this->stubEvent();

        $result = cdcf_enqueue_all_translations(1409);
        unset($GLOBALS['wpdb']);

        $this->assertIsArray($result);
        foreach ([1600, 1601, 1602, 1603] as $id) {
            $this->assertSame('America/New_York', $this->fields[$id]['event_timezone']);
            $this->assertSame('online', $this->fields[$id]['event_attendance']);
            $this->assertSame('EUR', $this->fields[$id]['event_price_currency']);
            $this->assertSame('it', $this->fields[$id]['translated_from']);
        }
        // Nothing is copied over the Spanish version, which may have been changed by hand.
        $this->assertArrayNotHasKey(1500, $this->fields);
        $order = array_values(array_unique(preg_replace('/ \d+$/', '', $this->steps)));
        $this->assertSame(['lock', 'link', 'write', 'unlock', 'queue'], $order);
    }

    public function test_an_event_being_saved_gets_no_versions_yet(): void
    {
        $this->stubEvent('event', false);

        $result = cdcf_enqueue_all_translations(1409);
        unset($GLOBALS['wpdb']);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('article_busy', $result->get_error_code());
        $this->assertSame(['lock', 'delete 1600', 'delete 1601', 'delete 1602', 'delete 1603'], $this->steps);
    }

    public function test_an_article_takes_no_lock_and_no_details(): void
    {
        $this->stubEvent('post');

        cdcf_enqueue_all_translations(1409);
        unset($GLOBALS['wpdb']);

        $this->assertNotContains('lock', $this->steps);
        $this->assertArrayNotHasKey('event_timezone', $this->fields[1600]);
    }

    // ─── The caller's rights ─────────────────────────────────────────

    /** @return array<string, array{0: list<array{0:string, 1:int|null}>}> */
    public static function missingRights(): array
    {
        return [
            'the source'               => [[['edit_post', 1409]]],
            'an existing translation'  => [[['edit_post', 9102]]],
            'publishing'               => [[['publish_posts', null]]],
        ];
    }

    /**
     * @dataProvider missingRights
     * @param list<array{0:string, 1:int|null}> $lacks
     */
    public function test_rest_wrapper_refuses_a_caller_without_the_rights_and_queues_nothing(array $lacks): void
    {
        $this->lacks = $lacks;
        Functions\when('get_post')->justReturn($this->makeSource(['post_type' => 'post', 'post_status' => 'publish']));
        Functions\when('get_post_type')->justReturn('post');
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn(['en' => 1409, 'fr' => 9102]);
        Functions\expect('wp_insert_post')->never();
        $this->allowAllFunctionsToExist();

        $req = new WP_REST_Request();
        $req->set_param('source_id', 1409);
        $result = cdcf_rest_translate_all($req);

        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame('rest_forbidden', $result->get_error_code());
        $this->assertSame(403, $result->get_error_data()['status']);
        $this->assertSame([], $this->saveCalls);
        $this->assertSame([], $this->enqueued);
    }

    public function test_rest_wrapper_lets_an_author_translate_their_own_published_article(): void
    {
        Functions\when('get_post')->justReturn($this->makeSource(['post_type' => 'post', 'post_status' => 'publish']));
        Functions\when('get_post_type')->justReturn('post');
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->justReturn(['en' => 1409, 'fr' => 9102]);
        Functions\when('pll_get_post')->alias(static fn(int $id, string $lang): int => $lang === 'fr' ? 9102 : 0);
        Functions\when('update_field')->justReturn(true);
        $nextId = 7300;
        Functions\when('wp_insert_post')->alias(function () use (&$nextId): int {
            return $nextId++;
        });
        $this->allowAllFunctionsToExist();

        $req = new WP_REST_Request();
        $req->set_param('source_id', 1409);
        $response = cdcf_rest_translate_all($req);

        $this->assertSame(202, $response->get_status());
        $this->assertContains(['edit_post', 1409], $this->capChecks);
        $this->assertContains(['edit_post', 9102], $this->capChecks);
        $this->assertContains(['publish_posts', null], $this->capChecks);
    }

    public function test_ajax_wrapper_refuses_a_caller_without_the_rights(): void
    {
        $this->lacks = [['edit_post', 1409]];
        Functions\when('check_ajax_referer')->justReturn(1);
        Functions\when('get_post')->justReturn($this->makeSource(['post_type' => 'post', 'post_status' => 'publish']));
        Functions\when('pll_get_post_translations')->justReturn(['en' => 1409]);
        Functions\when('wp_send_json_error')->alias(
            static function (mixed $data = null): never {
                throw new CdcfAjaxError($data);
            }
        );
        Functions\expect('cdcf_enqueue_all_translations')->never();
        $this->allowAllFunctionsToExist();

        $_POST = ['source_id' => 1409];
        try {
            cdcf_ajax_ai_translate_all();
            $this->fail('Expected CdcfAjaxError.');
        } catch (CdcfAjaxError $e) {
            $this->assertStringContainsString('not allowed', $e->data);
        }
    }
}
