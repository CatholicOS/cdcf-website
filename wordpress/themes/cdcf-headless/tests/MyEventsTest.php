<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\TestWith;
use PHPUnit\Framework\TestCase;

/** Tests for includes/handlers/my-events.php and what it shares with my-articles.php. */
final class MyEventsTest extends TestCase
{
    private FakeWpdb $wpdb;
    /** @var array<int, WP_Post> */
    private array $posts = [];
    /** @var array<string, mixed> */
    private array $meta = [];
    /** @var array<int, array<string, mixed>> */
    private array $fields = [];
    /** @var array<int, int> */
    private array $covers = [];
    /** @var array<string, int> The translation group. */
    private array $group = [];
    /** @var list<string> Capabilities the caller lacks, `edit_post:10` for one post. */
    private array $denied = [];
    /** @var list<int> */
    private array $translated = [];
    /** Versions whose fields cannot be written. @var list<int> */
    private array $broken = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $GLOBALS['wpdb'] = $this->wpdb = new FakeWpdb();
        $this->wpdb->grantLocks = true;
        $this->posts = $this->meta = $this->fields = $this->covers = $this->translated = $this->broken = [];
        $this->denied = ['edit_others_posts'];
        $this->group  = ['it' => 5];
        Functions\when('__')->returnArg(1);
        Functions\when('absint')->alias(static fn($v): int => abs((int) $v));
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('get_current_user_id')->justReturn(7);
        Functions\when('current_user_can')->alias(
            fn(string $cap, ...$args) => !in_array($cap, $this->denied, true) && !in_array($cap . ':' . ($args[0] ?? ''), $this->denied, true)
        );
        Functions\when('get_post')->alias(fn(int $id) => $this->posts[$id] ?? null);
        Functions\when('get_post_type')->alias(fn(int $id) => $this->posts[$id]->post_type ?? false);
        Functions\when('get_post_status')->alias(fn(int $id) => $this->posts[$id]->post_status ?? false);
        Functions\when('get_post_meta')->alias(fn($id, $key) => $this->meta["$id:$key"] ?? '');
        Functions\when('add_post_meta')->alias(function ($id, $key, $value): bool {
            $this->meta["$id:$key"] ??= $value;
            return true;
        });
        Functions\when('update_post_meta')->alias(function ($id, $key, $value): bool {
            $this->meta["$id:$key"] = $value;
            return true;
        });
        Functions\when('delete_post_meta')->alias(function ($id, $key): bool {
            unset($this->meta["$id:$key"]);
            return true;
        });
        Functions\when('get_field')->alias(fn(string $name, int $id) => $this->fields[$id][$name] ?? null);
        Functions\when('update_field')->alias(function (string $key, $value, int $id): bool {
            if (!in_array($id, $this->broken, true)) {
                $this->fields[$id][(string) preg_replace('/^field_event_/', '', $key)] = $value;
            }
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
        Functions\when('wp_attachment_is_image')->justReturn(true);
        Functions\when('wp_get_attachment_image_url')->alias(static fn(int $id) => "https://cms.example.org/$id.jpg");
        Functions\when('wp_json_encode')->alias('json_encode');
        foreach (['wp_strip_all_tags', 'sanitize_text_field', 'sanitize_textarea_field'] as $strip) {
            Functions\when($strip)->alias('strip_tags');
        }
        Functions\when('wp_slash')->returnArg(1);
        Functions\when('wpautop')->returnArg(1);
        Functions\when('metadata_exists')->justReturn(true);
        Functions\when('clean_post_cache')->justReturn(null);
        Functions\when('get_post_modified_time')->justReturn('2026-12-25T00:00:00+00:00');
        Functions\when('get_edit_post_link')->justReturn('https://cms.example.org/edit');
        Functions\when('get_permalink')->justReturn('https://www.example.org/events/x');
        Functions\when('get_the_title')->alias(fn(int $id) => $this->posts[$id]->post_title ?? '');
        Functions\when('get_the_author_meta')->alias(static fn(string $f, int $id) => "User $id");
        Functions\when('rest_ensure_response')->returnArg(1);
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
        Functions\when('pll_set_post_language')->justReturn(true);
        Functions\when('pll_get_post_translations')->alias(fn(int $id) => in_array($id, $this->group, true) ? $this->group : []);
        Functions\when('pll_get_post_language')->alias(fn(int $id) => array_search($id, $this->group, true) ?: 'en');
        Functions\when('pll_get_post')->alias(fn(int $id, string $lang) => match (true) {
            in_array($id, $this->group, true) => $this->group[$lang] ?? 0,
            // Image 90 has an English version, 91.
            $id === 90 && $lang === 'en' => 91,
            default => 0,
        });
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

    private const COMPLETE = [
        'event_start' => '2027-05-03 18:30:00', 'event_timezone' => 'Europe/Rome', 'event_attendance' => 'in_person',
        'event_country' => 'IT', 'event_price' => '0', 'event_price_currency' => 'EUR',
        'event_venue_name' => 'Sala', 'event_city' => 'Roma',
    ];

    private function event(array $over = [], array $fields = self::COMPLETE): WP_Post
    {
        $post = new WP_Post();
        $all  = $over + [
            'ID' => 5, 'post_type' => 'event', 'post_title' => 'T', 'post_content' => '<p>x</p>', 'post_excerpt' => 'e',
            'post_status' => 'draft', 'post_author' => 7,
        ];
        foreach ($all as $key => $value) {
            $post->$key = $value;
        }
        $this->posts[$post->ID]  = $post;
        $this->fields[$post->ID] = $fields;
        $this->meta["{$post->ID}:" . CDCF_WEB_EDITOR_META] = cdcf_article_hash($post->post_content);
        return $post;
    }

    /** The Italian event 5, public, with its English (10) and German (60) versions. */
    private function translatedEvent(): void
    {
        $this->group = ['it' => 5, 'en' => 10, 'de' => 60];
        $this->event(['post_status' => 'publish']);
        foreach ([10 => 'Rome', 60 => 'Rom'] as $id => $city) {
            $this->event(
                ['ID' => $id, 'post_status' => 'publish'],
                ['event_city' => $city, 'translated_from' => 'it'] + self::COMPLETE
            );
        }
    }

    private function request(array $params): WP_REST_Request
    {
        $r = new WP_REST_Request();
        foreach ($params as $key => $value) {
            $r->set_param($key, $value);
        }
        return $r;
    }

    private function read(int $id = 5): mixed
    {
        return cdcf_rest_my_events_get($this->request(['id' => $id]));
    }

    private function save(array $over = [], array $details = []): mixed
    {
        return cdcf_rest_my_events_update($this->request($over + [
            'id' => 5, 'version' => cdcf_article_version($this->posts[5]), 'title' => 'T', 'content' => '<p>x</p>',
            'excerpt' => 'e', 'cover_id' => $this->covers[5] ?? 0, 'action' => 'save', 'publish_at' => '',
            'translate' => false, 'lossless' => true, 'change' => '', 'details' => $details,
        ]));
    }

    private function refusal(mixed $answer): array
    {
        $this->assertInstanceOf(WP_Error::class, $answer);
        return [$answer->get_error_code(), $answer->get_error_data()['status']];
    }

    // ─── Who ───────────────────────────────────────────────────────────

    public function test_an_author_opens_their_own_event_and_an_editor_every_one(): void
    {
        $this->event(['post_author' => 8]);
        $this->assertSame(['article_not_found', 404], $this->refusal($this->read()));
        $this->assertSame(['article_not_found', 404], $this->refusal($this->save()));

        $this->denied = [];
        $event = $this->read();
        $this->assertSame(['User 8', 7, false], [$event['author_name'], $event['author'], $event['locked']]);
        $this->assertSame('T', $this->save()['title']);
        $this->assertSame(8, $this->posts[5]->post_author);
    }

    public function test_events_and_articles_are_not_mixed_up(): void
    {
        $this->event();
        $this->assertSame(['article_not_found', 404], $this->refusal(cdcf_rest_my_articles_get($this->request(['id' => 5]))));
        $this->event(['post_type' => 'post']);
        $this->assertSame(['article_not_found', 404], $this->refusal($this->read()));
    }

    public function test_only_the_original_opens(): void
    {
        $this->translatedEvent();
        $this->assertSame(['not_the_original', 409], $this->refusal($this->read(10)));
        $this->assertSame('it', $this->read()['lang']);
    }

    public function test_an_event_with_a_version_of_someone_else_is_locked(): void
    {
        $this->translatedEvent();
        $this->denied[] = 'edit_post:60';
        $before = $this->fields;

        $this->assertTrue($this->read()['locked']);
        $this->assertSame(['event_locked', 403], $this->refusal($this->save([], ['start' => '2027-06-01 10:00:00'])));
        $this->assertSame($before, $this->fields);
    }

    // ─── Saving ────────────────────────────────────────────────────────

    public function test_a_draft_may_be_incomplete_and_a_public_event_not(): void
    {
        $this->event([], []);
        $this->assertSame('', $this->save()['details']['start']);

        $refused = $this->save(['action' => 'publish'], ['city' => 'Roma']);
        $this->assertSame(['event_incomplete', 400], $this->refusal($refused));
        $this->assertSame('start', $refused->get_error_data()['field']);
        $this->assertSame('', $this->fields[5]['event_city']);
        $this->assertSame('draft', $this->posts[5]->post_status);
    }

    public function test_details_reach_every_version_before_the_event_changes(): void
    {
        $this->translatedEvent();
        $seen = null;
        Functions\when('wp_update_post')->alias(function (array $data) use (&$seen): int {
            $seen ??= array_column($this->fields, 'event_start');
            return $data['ID'];
        });

        $saved = $this->save(['change' => 'correction'], ['start' => '2027-06-01 10:00:00', 'price' => 12.5]);

        $this->assertSame(array_fill(0, 3, '2027-06-01 10:00:00'), $seen);
        $this->assertSame(['2027-06-01 10:00:00', 12.5], [$saved['details']['start'], $saved['details']['price']]);
        $this->assertSame(['Rome', 'Rom'], [$this->fields[10]['event_city'], $this->fields[60]['event_city']]);
        $this->assertSame([], $this->translated);
    }

    public function test_a_failed_save_puts_everything_back(): void
    {
        $this->translatedEvent();
        $this->covers = [5 => 90, 10 => 91, 60 => 90];
        $before = cdcf_event_details(5);
        Functions\when('wp_update_post')->justReturn(new WP_Error('db', 'Down'));

        $refused = $this->save(['cover_id' => 95, 'change' => 'rescheduled'], ['start' => '2027-06-01 10:00:00', 'city' => 'Milano']);

        $this->assertSame(['article_not_saved', 500], $this->refusal($refused));
        $this->assertSame($before, cdcf_event_details(5));
        $this->assertSame([5 => 90, 10 => 91, 60 => 90], $this->covers);
        $this->assertSame([5 => 'Roma', 10 => 'Rome', 60 => 'Rom'], array_map(static fn(array $f) => $f['event_city'], $this->fields));
    }

    public function test_says_when_a_version_could_not_be_written(): void
    {
        $this->translatedEvent();
        $this->broken = [60];

        $this->assertSame(['event_copies_failed', 500], $this->refusal($this->save(['title' => 'New'], ['price' => 5.0, 'city' => 'Milano'])));
        $this->assertSame(['Roma', 'Rome'], [$this->fields[5]['event_city'], $this->fields[10]['event_city']]);
        $this->assertSame('T', $this->posts[5]->post_title);
        // As before in the others, so that the same save can be tried again.
        $this->assertSame(0.0, cdcf_event_details(5)['price']);
    }

    public function test_a_change_made_on_the_english_event_is_not_overwritten(): void
    {
        $this->translatedEvent();
        $version = $this->read()['version'];
        $this->fields[10]['event_start'] = '2027-07-01 10:00:00';

        $this->assertSame(['article_changed', 409], $this->refusal($this->save(['version' => $version])));
        $this->assertSame('2027-07-01 10:00:00', $this->read()['details']['start']);
    }

    public function test_a_cover_is_the_same_in_every_version(): void
    {
        $this->translatedEvent();
        $this->covers = [5 => 80, 10 => 81, 60 => 80];

        $this->save(['cover_id' => 90]);
        $this->assertSame([5 => 90, 10 => 91, 60 => 90], $this->covers);

        $this->covers[10] = 99;
        $this->save();
        $this->assertSame(99, $this->covers[10], 'an unchanged cover is not copied again');

        $this->save(['cover_id' => 0]);
        $this->assertSame([], $this->covers);
    }

    public function test_an_emptied_summary_is_emptied_in_every_version(): void
    {
        $this->translatedEvent();

        $this->save(['title' => 'New']);
        $this->assertSame('e', $this->posts[10]->post_excerpt);
        $this->save(['title' => 'New', 'excerpt' => '']);
        $this->assertSame(['', ''], [$this->posts[10]->post_excerpt, $this->posts[60]->post_excerpt]);
    }

    /** @return array<string, array{array<string, mixed>, array<string, mixed>, string, bool}> */
    public static function textChanges(): array
    {
        return [
            'the text, while translating' => [['content' => '<p>new</p>'], [], 'processing', true],
            'the text, while waiting'     => [['title' => 'New'], [], 'enqueued', true],
            'the write-up'                => [[], ['writeup' => '<p>new</p>'], 'processing', true],
            'the highlights'              => [[], ['highlights' => '60+'], 'processing', true],
            'the status'                  => [[], ['status' => 'cancelled'], 'processing', false],
            'the city'                    => [[], ['city' => 'Milano'], 'processing', true],
            'only the date'               => [['change' => 'correction'], ['start' => '2027-06-01 10:00:00'], 'processing', false],
            'the text, all translated'    => [['content' => '<p>new</p>'], [], 'completed', false],
        ];
    }

    #[DataProvider('textChanges')]
    public function test_text_changed_during_a_translation_is_translated_again(array $text, array $details, string $status, bool $again): void
    {
        $this->translatedEvent();
        $this->meta['60:' . CDCF_TRANSLATION_STATUS_META_KEY] = $status;
        $this->meta['60:_cdcf_translation_since'] = (string) time();

        $saved = $this->save($text, $details);

        $this->assertSame($again, $saved['requeued']);
        $this->assertSame($again ? [5] : [], $this->translated);
    }

    /** It is translated when it is published again. */
    public function test_a_draft_whose_text_changes_is_not_said_to_be_translated_again(): void
    {
        $this->translatedEvent();
        $this->posts[5]->post_status = 'draft';
        $this->meta['60:' . CDCF_TRANSLATION_STATUS_META_KEY] = 'processing';
        $this->meta['60:_cdcf_translation_since'] = (string) time();
        $saved = $this->save(['title' => 'New']);
        $this->assertSame([[], false], [$saved['queued'], $saved['requeued']]);
    }

    // ─── Changing a published event ────────────────────────────────────

    public function test_a_new_date_of_a_public_event_needs_a_reason(): void
    {
        $this->translatedEvent();
        $before = $this->fields;

        $refused = $this->save(['title' => 'New'], ['start' => '2027-06-01 10:00:00']);

        $this->assertSame(['event_change_needed', 400], $this->refusal($refused));
        $this->assertSame('start', $refused->get_error_data()['field']);
        $this->assertSame([$before, 'T'], [$this->fields, $this->posts[5]->post_title]);
    }

    /** Its original may be a draft again while the others are still public. */
    #[TestWith([10])]
    #[TestWith([60])]
    public function test_an_event_is_public_when_any_version_is(int $public): void
    {
        $this->translatedEvent();
        foreach ($this->posts as $id => $post) {
            $post->post_status = $id === $public ? 'publish' : 'draft';
        }
        $this->assertTrue($this->read()['public']);

        $refused = $this->save([], ['start' => '2027-06-01 10:00:00']);
        $this->assertSame(['event_change_needed', 400], $this->refusal($refused));
        $this->save(['change' => 'rescheduled'], ['start' => '2027-06-01 10:00:00']);
        $this->assertSame(['rescheduled', '2027-06-01 10:00:00', '2027-05-03 18:30:00'], $this->shown());

        $this->posts[$public]->post_status = 'draft';
        $this->assertFalse($this->read()['public']);
    }

    /** @return array{string, string, string} Status, start and previous start, the same in every version. */
    private function shown(): array
    {
        $shown = array_map(static fn(array $f): array => [
            $f['event_status'] ?? 'scheduled', $f['event_start'], $f['event_previous_start'] ?? '',
        ], $this->fields);
        $this->assertCount(1, array_unique($shown, SORT_REGULAR));
        return $shown[5];
    }

    public function test_a_moved_event_shows_the_date_it_had_last(): void
    {
        $this->translatedEvent();
        $move = fn(string $start) => $this->save(['change' => 'rescheduled'], ['start' => $start]);

        $move('2027-06-01 10:00:00');
        $this->assertSame(['rescheduled', '2027-06-01 10:00:00', '2027-05-03 18:30:00'], $this->shown());

        $move('2027-07-01 10:00:00');
        $this->assertSame(['rescheduled', '2027-07-01 10:00:00', '2027-06-01 10:00:00'], $this->shown());

        $this->save(['change' => 'correction'], ['start' => '2027-07-01 11:00:00']);
        $this->assertSame(['rescheduled', '2027-07-01 11:00:00', '2027-06-01 10:00:00'], $this->shown());
    }

    public function test_a_corrected_date_announces_nothing(): void
    {
        $this->translatedEvent();
        $this->save(['change' => 'correction'], ['start' => '2027-06-01 10:00:00']);
        $this->assertSame(['scheduled', '2027-06-01 10:00:00', ''], $this->shown());
    }

    public function test_a_postponed_event_with_a_new_date_is_moved_and_one_cancelled_meanwhile_is_not(): void
    {
        $this->translatedEvent();
        $this->save([], ['status' => 'postponed']);
        $this->save(['change' => 'rescheduled'], ['start' => '2027-06-01 10:00:00', 'status' => 'postponed']);
        $this->assertSame('rescheduled', $this->shown()[0]);

        $this->save(['change' => 'rescheduled'], ['start' => '2027-07-01 10:00:00', 'status' => 'cancelled']);
        $this->assertSame(['cancelled', '2027-07-01 10:00:00', '2027-06-01 10:00:00'], $this->shown());
    }

    #[TestWith(['draft'])]
    #[TestWith(['future'])]
    public function test_the_date_of_an_event_not_yet_public_changes_without_a_question(string $status): void
    {
        $this->event(['post_status' => $status, 'post_date_gmt' => '2027-01-01 10:00:00']);
        $saved = $this->save(['action' => 'draft'], ['start' => '2027-06-01 10:00:00']);
        $this->assertSame(['2027-06-01 10:00:00', 'scheduled'], [$saved['details']['start'], $saved['details']['status']]);
    }

    public function test_an_event_is_cancelled_postponed_and_scheduled_again_everywhere(): void
    {
        $this->translatedEvent();
        $this->save(['change' => 'rescheduled'], ['start' => '2027-06-01 10:00:00']);
        foreach (['cancelled', 'postponed'] as $status) {
            $this->save([], ['status' => $status]);
            $this->assertSame([$status, '2027-06-01 10:00:00', '2027-05-03 18:30:00'], $this->shown());
        }

        $this->save([], ['status' => 'scheduled']);
        $this->assertSame(['scheduled', '2027-06-01 10:00:00', ''], $this->shown());
        $this->assertSame([], $this->translated);
    }

    /** The editor must hold a write-up made in wp-admin whole, as it must the text. */
    public function test_a_write_up_of_wp_admin_is_kept_whole(): void
    {
        $this->translatedEvent();
        $this->assertTrue($this->read()['writeup_web_edited']);
        $this->fields[5]['event_writeup'] = '<table></table>';

        $this->assertFalse($this->read()['writeup_web_edited']);
        $this->assertSame(['edit_in_wordpress', 409], $this->refusal($this->save(['lossless' => false])));

        $this->save();
        $this->assertFalse($this->read()['writeup_web_edited'], 'saved without a write-up');

        $this->save([], ['writeup' => '<p>new</p>']);
        $this->assertTrue($this->read()['writeup_web_edited']);
        $this->assertSame('<p>new</p>', $this->save(['lossless' => false])['details']['writeup']);
    }

    /** wp-admin stores it without the paragraphs, which the page then adds. */
    public function test_a_write_up_of_wp_admin_is_shown_in_paragraphs(): void
    {
        Functions\when('wpautop')->alias(static fn(string $text): string => "<p>$text</p>");
        $this->event([], ['event_writeup' => 'Plain.'] + self::COMPLETE);
        $this->assertSame('<p>Plain.</p>', $this->read()['details']['writeup']);
        $this->save();
        $this->assertSame('<p>Plain.</p>', $this->read()['details']['writeup'], 'saved without a write-up');
        $this->save([], ['writeup' => '<p>Plain.</p>']);
        $this->assertSame('<p>Plain.</p>', $this->read()['details']['writeup']);
    }

    /** The browser's time zone is only for an event nobody has saved. */
    public function test_says_whether_an_event_was_ever_saved(): void
    {
        Functions\when('metadata_exists')->alias(fn(string $type, int $id, string $key): bool => isset($this->fields[$id][$key]));
        $this->event([], []);
        $this->assertFalse($this->read()['begun']);
        $this->fields[5]['event_timezone'] = 'Asia/Tokyo';
        $this->assertTrue($this->read()['begun']);
        unset($this->fields[5]['event_timezone']);
        $this->save();
        $this->assertTrue($this->read()['begun']);
    }

    // ─── Saved while something else runs ────────────────────────────────

    /** The job read the event before the save, and ACF remembers what it read. */
    public function test_a_translation_job_does_not_undo_a_save_made_meanwhile(): void
    {
        $this->translatedEvent();
        $this->wpdb->locks = [];
        $read = $this->fields;
        $store = new class ($read) {
            public function __construct(public ?array $read)
            {
            }
            public function reset(): void
            {
                $this->read = null;
            }
        };
        Functions\when('acf_get_store')->justReturn($store);
        Functions\when('get_field')->alias(fn(string $name, int $id) => ($store->read ?? $this->fields)[$id][$name] ?? null);
        // Saved during the job, which then wrote the old texts and link.
        $this->fields[5]  = ['event_registration_url' => '', 'event_venue_name' => ''] + $this->fields[5];
        $this->fields[10] = ['event_registration_url' => '', 'event_venue_name' => 'Old hall'] + $this->fields[10];
        $this->fields[60] = ['event_registration_url' => 'https://old.example.org', 'event_venue_name' => 'Alter Saal'] + $this->fields[60];

        $this->assertTrue(cdcf_finish_event_translation(5, 60));

        $this->assertSame(['', ''], [$this->fields[60]['event_registration_url'], $this->fields[60]['event_venue_name']]);
        $this->assertSame(['get:cdcf_my_article_5', 'release:cdcf_my_article_5'], $this->wpdb->locks);
    }

    public function test_a_translation_is_not_finished_without_the_lock(): void
    {
        $this->translatedEvent();
        $this->wpdb->grantLocks = false;
        $this->assertFalse(cdcf_finish_event_translation(5, 60));
    }

    /** Otherwise the removed text would be published. */
    public function test_a_translation_is_not_finished_with_a_text_that_was_removed(): void
    {
        $this->translatedEvent();
        $this->fields[5]['event_venue_name']  = '';
        $this->fields[10]['event_venue_name'] = '';
        $this->fields[60]['event_venue_name'] = 'Alter Saal';
        $this->broken = [60];
        $this->assertFalse(cdcf_finish_event_translation(5, 60));

        $this->broken = [];
        $this->assertTrue(cdcf_finish_event_translation(5, 60));

        $this->posts[5]->post_excerpt  = '';
        $this->posts[60]->post_excerpt = 'Alt';
        $this->assertTrue(cdcf_finish_event_translation(5, 60));
        $this->assertSame('', $this->posts[60]->post_excerpt);
        $this->posts[60]->post_excerpt = 'Alt';
        Functions\when('wp_update_post')->justReturn(0);
        $this->assertFalse(cdcf_finish_event_translation(5, 60));
    }

    /** A save writes to it as well. */
    public function test_a_version_of_someone_else_in_the_trash_locks_the_event_too(): void
    {
        $this->translatedEvent();
        $this->posts[10]->post_status = 'trash';
        $this->denied[] = 'edit_post:10';
        $this->assertSame('event_locked', $this->refusal($this->save())[0]);
    }

    /** It may be taken out again, and then be the one that counts. */
    public function test_a_version_in_the_trash_is_kept_right_too(): void
    {
        $this->translatedEvent();
        $this->posts[10]->post_status = 'trash';
        $this->save([], ['price' => 7.0]);
        $this->assertSame('7', $this->fields[10]['event_price']);
    }

    // ─── From first draft to the trash ─────────────────────────────────

    public function test_an_event_begins_as_a_draft_never_public(): void
    {
        Functions\when('wp_insert_post')->alias(function (array $data): int {
            $this->event(['ID' => 5, 'post_type' => $data['post_type'], 'post_content' => '']);
            return 5;
        });

        $this->assertSame(['id' => 5], cdcf_rest_my_events_create($this->request(['lang' => 'it']))->get_data());

        $this->assertSame('event', $this->posts[5]->post_type);
        $this->assertTrue($this->read()['deletable']);
        cdcf_remember_public_article('publish', 'draft', $this->posts[5]);
        $this->assertFalse($this->read()['deletable']);
    }

    public function test_a_draft_goes_to_the_trash_and_a_public_event_does_not(): void
    {
        $trashed = [];
        Functions\when('wp_trash_post')->alias(function (int $id) use (&$trashed): bool {
            $trashed[] = $id;
            return true;
        });
        $delete = function (): mixed {
            $this->wpdb->results = [1, '5'];
            return cdcf_rest_my_events_delete($this->request(['id' => 5, 'version' => cdcf_article_version($this->posts[5])]));
        };
        $this->event();
        $this->meta['5:' . CDCF_ARTICLE_WAS_PUBLIC_META] = '1';
        $this->assertSame(['article_not_deletable', 409], $this->refusal($delete()));

        $this->meta['5:' . CDCF_ARTICLE_WAS_PUBLIC_META] = '0';
        $this->assertSame(['deleted' => true], $delete());
        $this->assertSame([5], $trashed);
    }

    #[TestWith(['series', 'event', 'series-event'])]
    #[TestWith(['series', 'post', 'series'])]
    #[TestWith(['serie', 'event', 'serie'])]
    public function test_no_event_takes_the_address_of_the_series_pages(string $slug, string $type, string $expected): void
    {
        Functions\when('wp_unique_post_slug')->returnArg(1);

        $this->assertSame($expected, cdcf_event_slug($slug, 5, 'publish', $type, 0));
    }

    // ─── The list, and what can be chosen ──────────────────────────────

    /** @param array<string, mixed> $query Receives what was asked. */
    private function stubQuery(array $posts, array &$query): void
    {
        WP_Query::$next = static function (array $args) use ($posts, &$query): array {
            $query = $args;
            return $posts;
        };
    }

    public function test_lists_the_caller_s_events_and_everyone_s_for_editors(): void
    {
        $this->event();
        $query = [];
        $this->stubQuery([$this->posts[5]], $query);
        $list = fn(string $scope) => cdcf_rest_my_events_list($this->request(['page' => 1, 'scope' => $scope]));

        $mine = $list('mine');
        $this->assertSame(['event', 7, ''], [$query['post_type'], $query['author'], $query['lang']]);
        $this->assertFalse($mine['can']['all']);
        $this->assertSame(['2027-05-03 18:30:00', 'Europe/Rome', 'User 7'], [
            $mine['events'][0]['start'], $mine['events'][0]['timezone'], $mine['events'][0]['author_name'],
        ]);
        $this->assertSame(['event_forbidden', 403], $this->refusal($list('all')));

        $this->denied = [];
        $this->assertTrue($list('all')['can']['all']);
        $this->assertArrayNotHasKey('author', $query);
    }

    public function test_an_unmarked_translation_is_not_listed(): void
    {
        $this->translatedEvent();
        foreach ([10, 60] as $id) {
            unset($this->fields[$id]['translated_from']);
        }
        $query = [];
        $this->stubQuery([$this->posts[5], $this->posts[10], $this->posts[60]], $query);

        $list = cdcf_rest_my_events_list($this->request(['page' => 1, 'scope' => 'mine']));

        $this->assertSame([10], array_column($list['events'], 'id'));
    }

    public function test_offers_each_series_and_organizer_once_in_the_reader_s_language(): void
    {
        $titles = [70 => 'Hackathons', 71 => 'Hackathon (it)', 72 => 'Partner', 73 => 'Solo italiano', 74 => 'In the news'];
        foreach ($titles as $id => $title) {
            $this->event(['ID' => $id, 'post_title' => $title, 'post_status' => 'publish']);
        }
        Functions\when('pll_get_post_translations')->alias(static fn(int $id) => match ($id) {
            70, 71 => ['en' => 70, 'it' => 71],
            72 => ['en' => 72],
            73 => ['it' => 73],
            default => [],
        });
        Functions\when('get_posts')->alias(static fn(array $args) => match ($args['post_type']) {
            ['event_series'] => [70, 71],
            ['press_article'] => [74],
            default => [72, 73],
        });

        $options = cdcf_rest_my_events_options($this->request(['lang' => 'it']));

        $this->assertSame([['id' => 70, 'title' => 'Hackathon (it)']], $options['series']);
        $this->assertSame([['id' => 72, 'title' => 'Partner'], ['id' => 73, 'title' => 'Solo italiano']], $options['organizers']);
        $this->assertSame([['id' => 74, 'title' => 'In the news']], $options['press']);
        $this->assertContains(['id' => 'Europe/Rome', 'title' => 'Europe/Rome (Italy)'], $options['timezones']);
        $this->assertContains('IT', $options['countries']);
        $this->assertContains('EUR', $options['currencies']);
    }

    /** One no longer published is not offered, so the event names it itself. */
    public function test_an_event_names_what_it_is_linked_to(): void
    {
        $this->event([], ['event_series' => ['70'], 'event_organizers' => ['72'], 'event_press' => ['74']] + self::COMPLETE);
        $this->event(['ID' => 74, 'post_title' => 'Old news', 'post_status' => 'draft', 'post_type' => 'press_article']);
        $this->event(['ID' => 70, 'post_title' => 'Old series', 'post_status' => 'draft', 'post_type' => 'event_series']);
        $this->event(['ID' => 72, 'post_title' => 'Partner &amp; Co', 'post_status' => 'publish', 'post_type' => 'partner']);

        $this->assertSame(
            [['id' => 70, 'title' => 'Old series'], ['id' => 72, 'title' => 'Partner & Co'], ['id' => 74, 'title' => 'Old news']],
            $this->read()['linked']
        );
        $this->assertSame([70, [72]], [$this->save()['details']['series'], $this->save()['details']['organizers']]);
    }
}
