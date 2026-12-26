<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for the /cdcf/v1/deploy-translation handler.
 *
 * Sibling of /cdcf/v1/translate (covered in TranslateHandlerTest).
 * Where /translate enqueues background work, /deploy-translation
 * writes pre-translated title/content directly to the target-language
 * post, creating it if absent (with parent propagation + Polylang
 * linking).
 */
final class DeployTranslationHandlerTest extends TestCase
{
    /** @var array<int, string> post id => stored translated_from */
    private array $origin = [];
    /** @var array<int, bool> post id => stored translation_reviewed */
    private array $reviewed = [];
    /** @var list<array{0:string, 1:int|null}> capability checks */
    private array $capChecks = [];
    /** @var array<string, int> The source's Polylang group, as stored. */
    private array $group = [];

    /** Keep the stored origin in step with an update_field write. */
    private function storeField($key, $value, $id): void
    {
        if (in_array($key, ['field_translated_from', 'field_page_translated_from', 'field_event_translated_from'], true)) {
            $this->origin[(int) $id] = (string) $value;
        }
        if (in_array($key, ['field_translation_reviewed', 'field_page_translation_reviewed', 'field_event_translation_reviewed'], true)) {
            $this->reviewed[(int) $id] = (bool) $value;
        }
    }
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        Mockery::close();
        parent::tearDown();
    }

    private function stubCommonFunctions(): void
    {
        Functions\when('get_post_type')->justReturn('post');
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('wp_kses_post')->returnArg(1);
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('rest_ensure_response')->returnArg(1);
        Functions\when('pll_set_post_language')->justReturn(true);
        $this->group = [];
        Functions\when('pll_save_post_translations')->alias(function (array $map): bool {
            $this->group = $map;
            return true;
        });
        Functions\when('pll_get_post_language')->justReturn('en');
        Functions\when('pll_get_post_translations')->alias(fn () => $this->group);
        Functions\when('wp_update_post')->justReturn(1);
        $this->origin = [];
        $this->reviewed = [];
        Functions\when('update_field')->alias(function ($key, $value, $id): bool {
            $this->storeField($key, $value, $id);
            return true;
        });
        Functions\when('get_field')->alias(fn($name, $id) => $name === 'translated_from' ? ($this->origin[(int) $id] ?? '') : ($this->reviewed[(int) $id] ?? null));
        $this->capChecks = [];
        Functions\when('current_user_can')->alias(function (string $cap, $id = null): bool {
            $this->capChecks[] = [$cap, $id];
            return true;
        });
        Functions\when('get_post_type_object')->alias(
            static fn(string $type) => (object) ['cap' => (object) ['publish_posts' => $type === 'page' ? 'publish_pages' : 'publish_posts']]
        );
        Functions\when('cdcf_refuse_unless_original')->justReturn(null);
        // The reparent backfill sweep only runs for hierarchical types; these
        // tests exercise flat posts, so it must no-op.
        Functions\when('is_post_type_hierarchical')->justReturn(false);
    }

    private function allowAllFunctionsToExist(): void
    {
        Functions\when('function_exists')->alias(static fn(string $name): bool => true);
    }

    private function makeRequest(array $params = []): WP_REST_Request
    {
        $req = new WP_REST_Request();
        $defaults = [
            'source_id'   => 100,
            'target_lang' => 'it',
            'title'       => 'Titolo',
            'content'     => '<p>contenuto</p>',
        ];
        foreach (array_merge($defaults, $params) as $k => $v) {
            $req->set_param($k, $v);
        }
        return $req;
    }

    private function makeSourcePost(array $overrides = []): object
    {
        return (object) array_merge([
            'ID'          => 100,
            'post_type'   => 'post',
            'post_status' => 'publish',
            'post_title'  => 'Source Title',
            'post_parent' => 0,
            'post_author' => 7,
        ], $overrides);
    }

    // ─── Guards ───────────────────────────────────────────────────

    public function test_returns_400_when_source_id_missing(): void
    {
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('wp_kses_post')->returnArg(1);

        $response = cdcf_rest_deploy_translation($this->makeRequest(['source_id' => 0]));

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('missing_params', $response->get_error_code());
        $this->assertSame(400, $response->get_error_data()['status']);
    }

    public function test_returns_400_when_content_missing(): void
    {
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('wp_kses_post')->returnArg(1);

        $response = cdcf_rest_deploy_translation($this->makeRequest(['content' => '']));

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('missing_params', $response->get_error_code());
    }

    public function test_returns_500_when_polylang_inactive(): void
    {
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('wp_kses_post')->returnArg(1);
        Functions\when('function_exists')->alias(
            static fn(string $name): bool => $name !== 'pll_set_post_language'
        );

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('polylang_missing', $response->get_error_code());
        $this->assertSame(500, $response->get_error_data()['status']);
    }

    public function test_returns_404_when_source_post_not_found(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn(null);
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('not_found', $response->get_error_code());
        $this->assertSame(404, $response->get_error_data()['status']);
    }

    // ─── Update-existing-translation path ─────────────────────────

    public function test_updates_existing_translation_post_when_one_already_exists(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        // Existing translation already at id 500 for target 'it'.
        $this->group = ['en' => 100, 'it' => 500];

        $updateArgs = null;
        Functions\when('wp_update_post')->alias(
            function (array $args) use (&$updateArgs): int {
                $updateArgs = $args;
                return $args['ID'];
            }
        );
        Functions\expect('wp_insert_post')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest([
            'title'   => 'Titolo Aggiornato',
            'content' => '<p>nuovo contenuto</p>',
        ]));

        $this->assertSame(
            [
                'ID'           => 500,
                'post_title'   => 'Titolo Aggiornato',
                'post_content' => '<p>nuovo contenuto</p>',
                'post_status'  => 'publish',
            ],
            $updateArgs
        );
        $this->assertSame(500, $response['post_id']);
        $this->assertSame('Translation deployed.', $response['message']);
    }

    public function test_returns_500_when_wp_update_post_returns_zero(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost());
        $this->group = ['en' => 100, 'it' => 500];
        Functions\when('wp_update_post')->justReturn(0);
        Functions\expect('wp_insert_post')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('update_failed', $response->get_error_code());
        $this->assertSame(500, $response->get_error_data()['status']);
    }

    public function test_returns_500_when_wp_update_post_returns_wp_error(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost());
        $this->group = ['en' => 100, 'it' => 500];
        Functions\when('wp_update_post')->justReturn(new WP_Error('db_update', 'DB down'));
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('update_failed', $response->get_error_code());
    }

    public function test_existing_update_falls_back_to_source_title_when_title_blank(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_title' => 'Source Title']));
        $this->group = ['en' => 100, 'it' => 500];

        $updateArgs = null;
        Functions\when('wp_update_post')->alias(
            function (array $args) use (&$updateArgs): int {
                $updateArgs = $args;
                return $args['ID'];
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_rest_deploy_translation($this->makeRequest(['title' => '']));

        $this->assertSame('Source Title', $updateArgs['post_title']);
    }

    // ─── Create-new-translation path ──────────────────────────────

    public function test_creates_new_translation_when_none_exists_and_links_languages(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost([
            'post_type'   => 'post',
            'post_status' => 'publish',
        ]));
        // No existing translation for the target.
        $this->group = ['en' => 100];

        $insertArgs = null;
        Functions\when('wp_insert_post')->alias(
            function (array $args) use (&$insertArgs): int {
                $insertArgs = $args;
                return 999;
            }
        );

        $linkedGroup = null;
        Functions\when('pll_save_post_translations')->alias(
            function (array $map) use (&$linkedGroup): bool {
                $linkedGroup = $map;
                $this->group = $map;
                return true;
            }
        );
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertSame(
            [
                'post_type'    => 'post',
                // A draft first: published only once its language and links are set.
                'post_status'  => 'draft',
                'post_title'   => 'Titolo',
                'post_content' => '<p>contenuto</p>',
                'post_author'  => 7, // inherited from the source, not the caller
            ],
            $insertArgs
        );
        $this->assertSame(['en' => 100, 'it' => 999], $linkedGroup);
        $this->assertSame(999, $response['post_id']);
    }

    public function test_a_new_translation_is_published_only_after_its_language_origin_and_links(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100];
        $calls = [];
        Functions\when('wp_insert_post')->alias(function (array $args) use (&$calls): int {
            $calls[] = 'insert:' . $args['post_status'];
            return 999;
        });
        Functions\when('pll_set_post_language')->alias(function (int $id, string $lang) use (&$calls): bool {
            $calls[] = "language:$id:$lang";
            return true;
        });
        Functions\when('pll_save_post_translations')->alias(function (array $map) use (&$calls): bool {
            $calls[] = 'link';
            $this->group = $map;
            return true;
        });
        Functions\when('update_field')->alias(function ($key, $value, $id) use (&$calls): bool {
            $calls[] = "field:$key:$value:$id";
            $this->storeField($key, $value, $id);
            return true;
        });
        Functions\when('wp_update_post')->alias(function (array $args) use (&$calls): int {
            $calls[] = 'status:' . $args['post_status'];
            $this->assertSame(['ID' => 999, 'post_status' => 'publish'], $args);
            return 999;
        });
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertSame(999, $response['post_id']);
        $this->assertSame([
            'insert:draft',
            'language:999:it',
            'link',
            'field:field_translated_from:en:999',
            'field:field_translation_reviewed:0:999',
            'status:publish',
        ], $calls);
    }

    /** Without them an English version would take the event off the website. */
    #[\PHPUnit\Framework\Attributes\TestWith([false, true])]
    #[\PHPUnit\Framework\Attributes\TestWith([true, true])]
    #[\PHPUnit\Framework\Attributes\TestWith([false, false])]
    #[\PHPUnit\Framework\Attributes\TestWith([true, false])]
    public function test_a_version_of_an_event_is_published_only_with_its_details(bool $exists, bool $finishes): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post_type')->justReturn('event');
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_type' => 'event']));
        $this->group = ['en' => 100] + ($exists ? ['it' => 999] : []);
        Functions\when('wp_insert_post')->justReturn(999);
        $calls = [];
        Patchwork\redefine('cdcf_finish_event_translation', static function (int $original, int $translation) use (&$calls, $finishes): bool {
            $calls[] = "details:$original:$translation";
            return $finishes;
        });
        Functions\when('wp_update_post')->alias(static function (array $args) use (&$calls): int {
            $calls[] = 'status:' . $args['post_status'];
            return 999;
        });
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertSame(['details:100:999', ...($finishes ? ['status:publish'] : [])], $calls);
        $this->assertSame(!$finishes, $response instanceof WP_Error && $response->get_error_code() === 'event_copies_failed');
    }

    public function test_a_draft_source_gives_a_draft_translation_without_a_second_update(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'draft']));
        $this->group = ['en' => 100];
        Functions\when('wp_insert_post')->justReturn(999);
        $updates = 0;
        Functions\when('wp_update_post')->alias(function () use (&$updates): int {
            $updates++;
            return 999;
        });
        $this->allowAllFunctionsToExist();

        $this->assertSame(999, cdcf_rest_deploy_translation($this->makeRequest())['post_id']);
        $this->assertSame(0, $updates);
    }

    /** @return array<string, array{0: string, 1: list<string>}> */
    public static function originByType(): array
    {
        return [
            'a page'    => ['page', ['field_page_translated_from', 'field_page_translation_reviewed']],
            'a project' => ['project', []],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('originByType')]
    public function test_a_page_records_its_origin_and_other_content_does_not(string $type, array $expected): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_type' => $type]));
        Functions\when('get_post_type')->justReturn($type);
        $this->group = ['en' => 100];
        Functions\when('wp_insert_post')->justReturn(999);
        $fields = [];
        Functions\when('update_field')->alias(function ($key, $value, $id) use (&$fields): bool {
            $fields[] = $key;
            $this->storeField($key, $value, $id);
            return true;
        });
        $this->allowAllFunctionsToExist();

        cdcf_rest_deploy_translation($this->makeRequest());
        $this->assertSame($expected, $fields);
    }

    public function test_returns_500_when_publishing_the_new_translation_fails(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100];
        Functions\when('wp_insert_post')->justReturn(999);
        Functions\when('wp_update_post')->justReturn(0);
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('status_failed', $response->get_error_code());
        $this->assertSame(500, $response->get_error_data()['status']);
    }

    public function test_returns_500_when_wp_insert_post_returns_zero(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost());
        $this->group = ['en' => 100];
        Functions\when('wp_insert_post')->justReturn(0);
        Functions\expect('pll_set_post_language')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('insert_failed', $response->get_error_code());
        $this->assertSame(500, $response->get_error_data()['status']);
    }

    public function test_returns_500_when_wp_insert_post_returns_wp_error(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost());
        $this->group = ['en' => 100];
        Functions\when('wp_insert_post')->justReturn(new WP_Error('db_insert', 'DB down'));
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('insert_failed', $response->get_error_code());
    }

    public function test_propagates_post_parent_via_parent_translation(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_parent' => 50]));
        $this->group = ['en' => 100];
        Functions\when('pll_get_post')->justReturn(250);  // parent translation

        $insertArgs = null;
        Functions\when('wp_insert_post')->alias(
            function (array $args) use (&$insertArgs): int {
                $insertArgs = $args;
                return 999;
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertSame(250, $insertArgs['post_parent']);
    }

    public function test_omits_post_parent_when_parent_translation_missing(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_parent' => 50]));
        $this->group = ['en' => 100];
        Functions\when('pll_get_post')->justReturn(0);

        $insertArgs = null;
        Functions\when('wp_insert_post')->alias(
            function (array $args) use (&$insertArgs): int {
                $insertArgs = $args;
                return 999;
            }
        );
        $this->allowAllFunctionsToExist();

        cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertArrayNotHasKey('post_parent', $insertArgs);
    }

    // ─── Source, permissions and origin ───────────────────────────

    public function test_a_translated_source_is_refused_before_anything_is_written(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost());
        $this->group = ['en' => 100];
        Functions\when('cdcf_refuse_unless_original')->justReturn(
            new WP_Error('not_the_original', 'Only the original…', ['status' => 409])
        );
        Functions\expect('wp_insert_post')->never();
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('not_the_original', $response->get_error_code());
    }

    /** @return array<string, array{0:string, 1:array<string, mixed>}> */
    public static function deniedCapabilities(): array
    {
        return [
            'source not editable'       => ['edit_post:100', []],
            'existing target not editable' => ['edit_post:500', ['it' => 500]],
            'no right to publish'       => ['publish_posts:', []],
        ];
    }

    /** @dataProvider deniedCapabilities */
    public function test_a_caller_without_the_rights_is_refused_and_nothing_changes(string $denied, array $existing): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100] + $existing;
        Functions\when('current_user_can')->alias(
            static fn(string $cap, $id = null): bool => "$cap:" . ($id ?? '') !== $denied
        );
        Functions\expect('wp_insert_post')->never();
        Functions\expect('wp_update_post')->never();
        Functions\expect('update_field')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('rest_forbidden', $response->get_error_code());
        $this->assertSame(403, $response->get_error_data()['status']);
    }

    public function test_a_scheduled_source_also_needs_the_right_to_publish(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'future']));
        $this->group = ['en' => 100];
        Functions\when('current_user_can')->alias(static fn(string $cap): bool => $cap !== 'publish_posts');
        Functions\expect('wp_insert_post')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertSame('rest_forbidden', $response->get_error_code());
    }

    public function test_a_draft_source_needs_no_right_to_publish(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'draft']));
        $this->group = ['en' => 100];
        Functions\when('current_user_can')->alias(static fn(string $cap): bool => $cap === 'edit_post');
        Functions\when('wp_insert_post')->justReturn(999);
        $this->allowAllFunctionsToExist();

        $this->assertSame(999, cdcf_rest_deploy_translation($this->makeRequest())['post_id']);
    }

    public function test_the_publish_right_is_the_post_types_own(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post_type')->justReturn('page');
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_type' => 'page']));
        $this->group = ['en' => 100];
        Functions\when('wp_insert_post')->justReturn(999);
        $this->allowAllFunctionsToExist();

        cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertContains(['edit_post', 100], $this->capChecks);
        $this->assertContains(['publish_pages', null], $this->capChecks);
    }

    public function test_a_failed_origin_write_leaves_the_new_translation_a_draft(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100];
        Functions\when('wp_insert_post')->justReturn(999);
        // The write is lost: nothing is stored.
        Functions\when('update_field')->justReturn(false);
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('origin_failed', $response->get_error_code());
        $this->assertSame(500, $response->get_error_data()['status']);
    }

    /** @return array<string, array{0: array<string, int>}> what the group reads back as after the write */
    public static function unlinkedGroups(): array
    {
        return [
            'the write was refused' => [['en' => 100]],
            'another post took the language meanwhile' => [['en' => 100, 'it' => 777]],
        ];
    }

    /** @dataProvider unlinkedGroups */
    public function test_a_new_translation_left_out_of_the_group_stays_a_draft(array $readBack): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100];
        Functions\when('wp_insert_post')->justReturn(999);
        Functions\when('pll_save_post_translations')->alias(function () use ($readBack): bool {
            $this->group = $readBack;
            return true;
        });
        Functions\expect('wp_update_post')->never();
        Functions\expect('update_field')->never();
        $deleted = [];
        Functions\when('wp_delete_post')->alias(function ($id, $force) use (&$deleted) {
            $deleted[] = [$id, $force];
            return (object) ['ID' => $id];
        });
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        // The draft is not reachable through the group, so it is removed
        // rather than left behind for a later deploy to duplicate.
        $this->assertSame([[999, true]], $deleted);
        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('link_failed', $response->get_error_code());
        $this->assertSame(500, $response->get_error_data()['status']);
    }

    public function test_an_existing_translation_without_its_origin_is_repaired_before_the_update(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100, 'it' => 500];
        $calls = [];
        Functions\when('update_field')->alias(function ($key, $value, $id) use (&$calls): bool {
            $calls[] = "field:$key:$value:$id";
            $this->storeField($key, $value, $id);
            return true;
        });
        Functions\when('wp_update_post')->alias(function (array $args) use (&$calls): int {
            $calls[] = 'update:' . $args['post_status'];
            return 500;
        });
        $this->allowAllFunctionsToExist();

        $this->assertSame(500, cdcf_rest_deploy_translation($this->makeRequest())['post_id']);
        $this->assertSame([
            'field:field_translated_from:en:500',
            'field:field_translation_reviewed:0:500',
            'update:publish',
        ], $calls);
    }

    public function test_an_existing_translation_keeps_an_intact_origin(): void
    {
        $this->stubCommonFunctions();
        $this->origin[500] = 'en';
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100, 'it' => 500];
        Functions\expect('update_field')->never();
        $this->allowAllFunctionsToExist();

        $this->assertSame(500, cdcf_rest_deploy_translation($this->makeRequest())['post_id']);
    }

    /** @return array<string, array{0: bool}> */
    public static function reviewedOrNot(): array
    {
        return ['nobody checked the new text' => [false], 'a person did' => [true]];
    }

    /** @dataProvider reviewedOrNot */
    public function test_new_text_is_not_covered_by_the_review_of_the_old(bool $reviewed): void
    {
        $this->stubCommonFunctions();
        $this->origin[500] = 'en';
        $this->reviewed[500] = true;
        Functions\when('get_post')->justReturn($this->makeSourcePost());
        $this->group = ['en' => 100, 'it' => 500];
        $during = null;
        Functions\when('wp_update_post')->alias(function () use (&$during): int {
            $during = $this->reviewed[500];
            return 500;
        });
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest(['reviewed' => $reviewed]));

        $this->assertSame([], $response['errors']);
        $this->assertFalse($during);
        $this->assertSame($reviewed, $this->reviewed[500]);
    }

    public function test_text_is_not_replaced_while_the_old_review_cannot_be_cleared(): void
    {
        $this->stubCommonFunctions();
        $this->origin[500] = 'en';
        $this->reviewed[500] = true;
        Functions\when('get_post')->justReturn($this->makeSourcePost());
        $this->group = ['en' => 100, 'it' => 500];
        Functions\when('update_field')->justReturn(false);
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $this->assertSame('review_failed', cdcf_rest_deploy_translation($this->makeRequest())->get_error_code());
    }

    /** The old text is still there, and so is the review of it. */
    public function test_the_review_is_restored_when_the_text_is_not_replaced(): void
    {
        $this->stubCommonFunctions();
        $this->origin[500] = 'en';
        $this->reviewed[500] = true;
        Functions\when('get_post')->justReturn($this->makeSourcePost());
        $this->group = ['en' => 100, 'it' => 500];
        Functions\when('wp_update_post')->justReturn(0);
        $this->allowAllFunctionsToExist();

        $this->assertSame('update_failed', cdcf_rest_deploy_translation($this->makeRequest())->get_error_code());
        $this->assertTrue($this->reviewed[500]);
    }

    /** A first deploy that stopped before adopting them is made good. */
    public function test_updating_a_page_adopts_child_translations_without_a_parent(): void
    {
        $this->stubCommonFunctions();
        $this->origin[500] = 'en';
        Functions\when('get_post_type')->justReturn('page');
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_type' => 'page']));
        $this->group = ['en' => 100, 'it' => 500];
        Functions\when('is_post_type_hierarchical')->justReturn(true);
        Functions\when('get_posts')->justReturn([101]);
        Functions\when('pll_get_post')->justReturn(501);
        Functions\when('get_post_field')->justReturn(0);
        $updates = [];
        Functions\when('wp_update_post')->alias(function (array $args) use (&$updates): int {
            $updates[] = $args;
            return $args['ID'];
        });
        $this->allowAllFunctionsToExist();

        cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertSame(['ID' => 501, 'post_parent' => 500], $updates[1]);

        // A child the caller may not edit stays where it is.
        $updates = [];
        Functions\when('current_user_can')->alias(static fn (string $cap, $id = null): bool => $id !== 501);
        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertCount(1, $updates);
        $this->assertStringContainsString('No permission', $response['errors'][0]);
    }

    public function test_an_existing_translation_whose_origin_cannot_be_repaired_is_not_updated(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100, 'it' => 500];
        Functions\when('update_field')->justReturn(false);
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest());

        $this->assertSame('origin_failed', $response->get_error_code());
    }

    public function test_a_target_in_the_sources_own_language_is_refused_before_anything_is_written(): void
    {
        $this->stubCommonFunctions();
        Functions\when('get_post')->justReturn($this->makeSourcePost(['post_status' => 'publish']));
        $this->group = ['en' => 100, 'it' => 500];
        Functions\expect('update_field')->never();
        Functions\expect('wp_insert_post')->never();
        Functions\expect('wp_update_post')->never();
        $this->allowAllFunctionsToExist();

        $response = cdcf_rest_deploy_translation($this->makeRequest(['target_lang' => 'en']));

        $this->assertInstanceOf(WP_Error::class, $response);
        $this->assertSame('same_language', $response->get_error_code());
        $this->assertSame(400, $response->get_error_data()['status']);
        $this->assertArrayNotHasKey(100, $this->origin);
    }
}
