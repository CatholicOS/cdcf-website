<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * An event's details (includes/event-details.php): read from the version that
 * counts, checked, and written to every language version.
 */
final class EventDetailsTest extends TestCase
{
    /** The Italian original, and its translations. */
    private const GROUP = ['it' => 20, 'en' => 10, 'es' => 30, 'fr' => 40, 'pt' => 50, 'de' => 60];

    private const DETAILS = [
        'start'            => '2027-05-03 18:30:00',
        'end'              => '2027-05-03 20:00:00',
        'timezone'         => 'Europe/Rome',
        'attendance'       => 'in_person',
        'street_address'   => 'Via Roma 1',
        'postal_code'      => '00100',
        'region'           => 'RM',
        'country'          => 'IT',
        'registration_url' => 'https://lu.ma/x',
        'price'            => 12.5,
        'currency'         => 'EUR',
        'series'           => 7,
        'organizers'       => [8, 9],
        'venue_name'       => 'Sala Grande',
        'city'             => 'Roma',
        'status'           => 'scheduled',
        'previous_start'   => '',
        'press'            => [6],
        'highlights'       => '60+ participants',
        'writeup'          => '<p>What happened.</p>',
    ];

    /** @var array<int, array<string, mixed>> Post id => field name => value. */
    private array $fields = [];
    /** @var array<int, string> */
    private array $status = [];
    /** Versions whose fields cannot be written. @var list<int> */
    private array $broken = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('__')->returnArg(1);
        Functions\when('is_wp_error')->alias(static fn ($v): bool => $v instanceof WP_Error);
        Functions\when('sanitize_text_field')->alias(static fn ($v): string => trim(strip_tags((string) $v)));
        Functions\when('wp_slash')->alias(static fn ($v) => is_string($v) ? addslashes($v) : $v);
        Functions\when('absint')->alias(static fn ($v): int => abs((int) $v));
        Functions\when('esc_url_raw')->alias(
            static fn (string $url): string => preg_match('#^https?://#', $url) ? $url : ''
        );
        $this->status = array_fill_keys(self::GROUP, 'publish');
        // Series 7 has an Italian version, 17.
        Functions\when('pll_get_post_translations')->alias(static fn (int $id): array => match (true) {
            in_array($id, [7, 17], true) => ['en' => 7, 'it' => 17],
            in_array($id, self::GROUP, true) => self::GROUP,
            default => [],
        });
        Functions\when('pll_get_post_language')->alias(static fn (int $id) => array_search($id, self::GROUP, true));
        Functions\when('get_post_status')->alias(fn (int $id) => $this->status[$id] ?? false);
        Functions\when('get_post_type')->alias(static fn (int $id) => match ($id) {
            7, 17, 77 => 'event_series',
            8 => 'partner',
            9 => 'acad_collab',
            5 => 'page',
            6 => 'press_article',
            default => 'event',
        });
        foreach ([5, 6, 7, 8, 9] as $id) {
            $this->status[$id] = 'publish';
        }
        $this->status[77] = 'draft';
        Functions\when('get_field')->alias(fn (string $name, int $id) => $this->fields[$id][$name] ?? null);
        Functions\when('update_field')->alias(function (string $key, $value, int $id): bool {
            $name = (string) preg_replace('/^field_event_/', '', $key);
            // As ACF stores it, which removes one level of slashes.
            $value = is_string($value) ? stripslashes($value) : $value;
            if (in_array($id, $this->broken, true)) {
                return false;
            }
            $changed = ($this->fields[$id][$name] ?? null) !== $value;
            $this->fields[$id][$name] = $value;
            return $changed;
        });
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    /** What a field holds in every version. */
    private function everywhere(string $name): array
    {
        return array_map(fn (int $id) => $this->fields[$id][$name] ?? null, self::GROUP);
    }

    private function write(array $change = [], array $before = self::DETAILS): bool
    {
        return cdcf_write_event_details(20, array_replace(self::DETAILS, $change), $before);
    }

    // ─── Reading ───────────────────────────────────────────────────────

    public function test_shared_details_come_from_published_english_and_texts_from_the_original(): void
    {
        $this->fields[10] = ['event_start' => '2027-06-01 10:00:00', 'event_status' => 'x', 'event_city' => 'Rome'];
        $this->fields[20] = ['event_start' => '2027-05-03 18:30:00', 'event_city' => 'Roma'];

        $details = cdcf_event_details(20);

        $this->assertSame('2027-06-01 10:00:00', $details['start']);
        $this->assertSame('Roma', $details['city']);
    }

    public function test_the_original_counts_until_english_is_published(): void
    {
        $this->fields[10] = ['event_start' => '2027-06-01 10:00:00'];
        $this->fields[20] = ['event_start' => '2027-05-03 18:30:00'];
        foreach (['draft', 'trash', false] as $status) {
            $this->status[10] = $status;
            $this->assertSame('2027-05-03 18:30:00', cdcf_event_details(20)['start']);
        }
    }

    public function test_details_never_filled_in_have_the_defaults(): void
    {
        $details = cdcf_event_details(20);

        $this->assertSame('Europe/Rome', $details['timezone']);
        $this->assertSame('in_person', $details['attendance']);
        $this->assertSame('USD', $details['currency']);
        $this->assertSame(0.0, $details['price']);
        $this->assertSame(0, $details['series']);
        $this->assertSame([], $details['organizers']);
        $this->assertSame('', $details['end']);
        $this->assertSame(['scheduled', '', [], ''], [
            $details['status'], $details['previous_start'], $details['press'], $details['writeup'],
        ]);
    }

    public function test_a_link_to_any_version_is_named_by_the_english_one(): void
    {
        $this->fields[10] = ['event_series' => ['17']];

        $this->assertSame(7, cdcf_event_details(20)['series']);
    }

    /** As it is offered in the form. */
    public function test_a_link_whose_english_version_is_a_draft_is_the_published_one(): void
    {
        $this->status[7]  = 'draft';
        $this->status[17] = 'publish';

        $this->assertSame(['series' => 17], cdcf_sanitize_event_details(['series' => 17]));
        $this->assertNull($this->refusedField(['series' => 17]));
    }

    public function test_reads_back_what_was_written(): void
    {
        $this->assertTrue($this->write());

        $this->assertEquals(self::DETAILS, cdcf_event_details(20));
    }

    public function test_keeps_a_backslash_and_quotes(): void
    {
        $this->assertTrue($this->write(['venue_name' => 'Sala "A" \\ B']));

        $this->assertSame('Sala "A" \\ B', cdcf_event_details(20)['venue_name']);
    }

    // ─── What visitors read ────────────────────────────────────────────

    /** Its details would be errors, and the website would show no event. */
    public function test_a_translation_not_public_is_none_to_visitors(): void
    {
        $nil = new stdClass();
        $may = false;
        Functions\when('current_user_can')->alias(static function () use (&$may): bool {
            return $may;
        });
        $read = static fn (string $type = 'Event', string $field = 'translation') => cdcf_hide_unpublished_event_version(
            $nil,
            (object) ['ID' => 20],
            ['language' => 'en'],
            null,
            null,
            $type,
            $field
        );
        $this->assertSame($nil, $read());

        $this->status[10] = 'draft';
        $this->assertNull($read());
        $this->assertNull($read('EventSeries'));
        $this->assertSame($nil, $read('Post'));
        $this->assertSame($nil, $read('Event', 'title'));
        $may = true;
        $this->assertSame($nil, $read(), 'a preview may read it');
    }

    // ─── Cleaning a request ────────────────────────────────────────────

    public function test_cleans_a_request(): void
    {
        $clean = cdcf_sanitize_event_details([
            'city'             => ' <b>Roma</b> ',
            'price'            => '12.5',
            'series'           => '7',
            'organizers'       => ['8', 0, '9', '8'],
            'registration_url' => ' https://lu.ma/a%20b ',
            'unknown'          => 'x',
        ]);

        $this->assertSame([
            'registration_url' => 'https://lu.ma/a%20b',
            'price'            => 12.5,
            'series'           => 7,
            'organizers'       => [8, 9],
            'city'             => 'Roma',
        ], $clean);
    }

    /** The start shown before is for WordPress to say. */
    public function test_cleans_the_follow_up(): void
    {
        Functions\when('wp_kses_post')->alias(static fn (string $html): string => strip_tags($html, '<p>'));

        $this->assertSame(
            ['status' => 'cancelled', 'press' => [6], 'highlights' => '60+', 'writeup' => '<p>x</p>'],
            cdcf_sanitize_event_details([
                'status'         => 'cancelled',
                'previous_start' => '2020-01-01 10:00:00',
                'press'          => ['6', '6'],
                'highlights'     => '<b>60+</b>',
                'writeup'        => '<p>x</p><script></script>',
            ])
        );
    }

    public function test_an_unreadable_price_or_link_is_left_to_be_refused(): void
    {
        $clean = cdcf_sanitize_event_details(['price' => 'abc', 'registration_url' => 'javascript:alert(1)']);

        $this->assertSame('price', $this->refusedField(['price' => $clean['price']]));
        $this->assertSame('registration_url', $this->refusedField(['registration_url' => $clean['registration_url']]));
    }

    // ─── Checking ──────────────────────────────────────────────────────

    private function refusedField(array $change, bool $complete = false, array $stored = self::DETAILS): ?string
    {
        $error = cdcf_event_details_error(array_replace(self::DETAILS, $change), $stored, $complete);
        return $error?->get_error_data()['field'];
    }

    /** @return array<string, array{array<string, mixed>, string}> */
    public static function invalid(): array
    {
        return [
            'end before start'   => [['end' => '2027-05-03 18:00:00'], 'end'],
            'no such day'        => [['start' => '2026-02-30 10:00:00'], 'start'],
            'malformed end'      => [['end' => 'tomorrow'], 'end'],
            'a script as link'   => [['registration_url' => 'javascript:alert(1)'], 'registration_url'],
            'a relative link'    => [['registration_url' => '/x'], 'registration_url'],
            'a negative price'   => [['price' => -1.0], 'price'],
            'unknown zone'       => [['timezone' => 'Mars/Base'], 'timezone'],
            'unknown attendance' => [['attendance' => 'maybe'], 'attendance'],
            'unknown country'    => [['country' => 'XX'], 'country'],
            'unknown currency'   => [['currency' => 'XXX'], 'currency'],
            'a page as series'   => [['series' => 5], 'series'],
            'a draft series'     => [['series' => 77], 'series'],
            'a page organizing'  => [['organizers' => [8, 5]], 'organizers'],
            'unknown status'     => [['status' => 'maybe'], 'status'],
            'moved from nowhere' => [['status' => 'rescheduled'], 'status'],
            'a page as press'    => [['press' => [5]], 'press'],
        ];
    }

    #[DataProvider('invalid')]
    public function test_refuses(array $change, string $field): void
    {
        $error = cdcf_event_details_error(array_replace(self::DETAILS, $change), self::DETAILS, false);

        $this->assertSame('invalid_event', $error?->get_error_code());
        $this->assertSame(['status' => 400, 'field' => $field], $error->get_error_data());
    }

    public function test_accepts_a_complete_event(): void
    {
        $this->assertNull(cdcf_event_details_error(self::DETAILS, self::DETAILS, true));
    }

    public function test_a_public_event_needs_a_start_and_a_place(): void
    {
        $code = static fn (array $change): ?string => cdcf_event_details_error(
            array_replace(self::DETAILS, $change),
            self::DETAILS,
            true
        )?->get_error_code();

        $this->assertSame('event_incomplete', $code(['start' => '', 'end' => '']));
        $this->assertSame('event_incomplete', $code(['country' => '']));
        $this->assertNull($code(['country' => '', 'attendance' => 'online']));
        // A draft can miss anything.
        $this->assertNull($this->refusedField(['start' => '', 'end' => '', 'country' => '']));
    }

    public function test_what_is_already_stored_stays_allowed(): void
    {
        $old = ['series' => 77, 'organizers' => [5], 'timezone' => 'Asia/Old', 'currency' => 'ITL', 'country' => 'YU'];

        $this->assertNull($this->refusedField($old, true, array_replace(self::DETAILS, $old)));
    }

    // ─── Writing ───────────────────────────────────────────────────────

    public function test_shared_details_reach_every_version(): void
    {
        $this->assertTrue($this->write());
        $this->assertTrue($this->write(['end' => '', 'start' => '2027-05-04 18:30:00', 'organizers' => []]));

        $this->assertSame(['2027-05-04 18:30:00'], array_values(array_unique($this->everywhere('event_start'))));
        $this->assertSame([''], array_values(array_unique($this->everywhere('event_end'))));
        $this->assertSame([[], [], [], [], [], []], array_values($this->everywhere('event_organizers')));
    }

    public function test_the_status_and_press_reach_every_version(): void
    {
        $this->assertTrue($this->write(['status' => 'postponed']));

        $this->assertSame(['postponed'], array_values(array_unique($this->everywhere('event_status'))));
        $this->assertSame(array_fill(0, 6, [6]), array_values($this->everywhere('event_press')));
    }

    /** Pages in other languages show it once translated. */
    public function test_a_write_up_is_the_original_s_alone_until_removed(): void
    {
        $this->write();
        $this->fields[10]['event_writeup'] = '<p>Before.</p>';

        $this->assertTrue($this->write(['writeup' => '<p>New.</p>', 'highlights' => '70+']));
        $this->assertSame('<p>New.</p>', $this->fields[20]['event_writeup']);
        $this->assertSame('<p>Before.</p>', $this->fields[10]['event_writeup']);
        $this->assertArrayNotHasKey('event_highlights', $this->fields[30]);

        $this->assertTrue($this->write(['writeup' => '', 'highlights' => '']));
        $this->assertSame([''], array_values(array_unique($this->everywhere('event_writeup'))));
        $this->assertSame([''], array_values(array_unique($this->everywhere('event_highlights'))));
    }

    /** It may be taken out again; one that was deleted cannot. */
    public function test_a_trashed_version_is_written_too(): void
    {
        $this->status[60] = 'trash';

        $this->assertTrue($this->write());

        $this->assertSame($this->fields[20]['event_start'], $this->fields[60]['event_start']);
    }

    public function test_a_new_venue_is_written_everywhere_and_an_unchanged_one_is_not(): void
    {
        $this->fields[10] = ['event_venue_name' => 'Great Hall', 'event_city' => 'Rome'];

        $this->assertTrue($this->write(['venue_name' => 'Teatro']));

        $this->assertSame(['Teatro'], array_values(array_unique($this->everywhere('event_venue_name'))));
        $this->assertSame('Rome', $this->fields[10]['event_city']);
        $this->assertSame('Roma', $this->fields[20]['event_city']);
    }

    public function test_an_online_event_has_no_place_in_any_version(): void
    {
        $this->write();
        $this->fields[10]['event_city'] = 'Rome';

        $this->assertTrue($this->write(['attendance' => 'online']));

        foreach (['venue_name', 'city', 'street_address', 'postal_code', 'region', 'country'] as $name) {
            $this->assertSame([''], array_values(array_unique($this->everywhere("event_{$name}"))), $name);
        }
    }

    public function test_says_when_a_version_was_not_written(): void
    {
        $this->broken = [40];

        $this->assertFalse($this->write());
    }

    public function test_copies_the_details_that_count_to_a_new_version(): void
    {
        $this->write(['timezone' => 'America/New_York']);
        $this->fields[30] = [];

        $this->assertTrue(cdcf_copy_event_shared(20, 30));

        $this->assertSame('America/New_York', $this->fields[30]['event_timezone']);
        $this->assertSame([8, 9], $this->fields[30]['event_organizers']);
        // Texts are translated, not copied.
        $this->assertArrayNotHasKey('event_city', $this->fields[30]);
    }
}
