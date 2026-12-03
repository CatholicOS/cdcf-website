<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * Tests for includes/events.php: the event, event_series and press_article
 * registration arguments, the choice lists and the shared-fields notice.
 */
final class EventsRegistrationTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('__')->returnArg(1);
        Functions\when('esc_html__')->returnArg(1);
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    public function test_event_type_is_graphql_exposed_without_archive(): void
    {
        $args = cdcf_event_post_type_args();
        $this->assertFalse($args['has_archive']);
        $this->assertSame('events', $args['rewrite']['slug']);
        $this->assertSame('event', $args['graphql_single_name']);
        $this->assertSame('events', $args['graphql_plural_name']);
        $this->assertEqualsCanonicalizing(
            ['title', 'editor', 'excerpt', 'thumbnail', 'custom-fields'],
            $args['supports']
        );
    }

    public function test_series_rewrites_under_events(): void
    {
        $args = cdcf_event_series_post_type_args();
        $this->assertSame('events/series', $args['rewrite']['slug']);
        $this->assertSame('eventSeries', $args['graphql_single_name']);
        $this->assertSame('eventSeriesItems', $args['graphql_plural_name']);
        $this->assertFalse($args['has_archive']);
    }

    public function test_press_article_is_not_public(): void
    {
        $args = cdcf_press_article_post_type_args();
        $this->assertFalse($args['public']);
        $this->assertTrue($args['show_in_graphql']);
        $this->assertTrue($args['show_ui']);
        // Needed for WPGraphQL to serve published articles to anonymous requests.
        $this->assertTrue($args['publicly_queryable']);
        $this->assertFalse($args['rewrite']);
        $this->assertSame(['title', 'custom-fields'], $args['supports']);
        $this->assertSame('pressArticle', $args['graphql_single_name']);
        $this->assertSame('pressArticles', $args['graphql_plural_name']);
        $this->assertSame('edit.php?post_type=event', $args['show_in_menu']);
    }

    public function test_timezone_choices_include_rome_and_us_zones(): void
    {
        $tz = cdcf_event_timezone_choices();
        foreach (['Europe/Rome', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'UTC'] as $z) {
            $this->assertArrayHasKey($z, $tz);
            $this->assertNotFalse(timezone_open($z));
        }
    }

    public function test_country_choices_are_iso_alpha2(): void
    {
        $c = cdcf_event_country_choices();
        $this->assertArrayHasKey('IT', $c);
        $this->assertArrayHasKey('US', $c);
        $this->assertArrayHasKey('VA', $c);
        foreach (array_keys($c) as $code) {
            $this->assertMatchesRegularExpression('/^[A-Z]{2}$/', $code);
        }
    }

    public function test_field_groups_use_the_documented_graphql_names_and_defaults(): void
    {
        $groups = cdcf_event_field_groups();
        $this->assertSame(
            ['eventFields', 'eventSeriesFields', 'pressArticleFields'],
            array_column($groups, 'graphql_field_name')
        );
        $fields = [];
        foreach ($groups[0]['fields'] as $f) {
            $fields[$f['name']] = $f;
        }
        $this->assertSame('Y-m-d H:i:s', $fields['event_start']['return_format']);
        $this->assertSame('in_person', $fields['event_attendance']['default_value']);
        $this->assertSame('scheduled', $fields['event_status']['default_value']);
        $this->assertSame('USD', $fields['event_price_currency']['default_value']);
        $this->assertSame(0, $fields['event_price']['default_value']);
        $this->assertSame(1, $fields['event_series']['max']);
        $this->assertSame(['partner', 'acad_collab'], $fields['event_organizers']['post_type']);
        $this->assertSame(['press_article'], $fields['event_press']['post_type']);
    }

    public function test_field_groups_keep_the_editor_field_order(): void
    {
        $names = static fn (array $group): array => array_column($group['fields'], 'name');
        $groups = cdcf_event_field_groups();
        $this->assertSame([
            'event_start', 'event_end', 'event_timezone', 'event_attendance', 'event_has_writeup',
            'event_venue_name', 'event_street_address', 'event_postal_code', 'event_city',
            'event_region', 'event_country', 'event_status', 'event_previous_start',
            'event_registration_url', 'event_price', 'event_price_currency', 'event_highlights',
            'event_series', 'event_organizers', 'event_press',
        ], $names($groups[0]));
        $this->assertSame(['series_organizers'], $names($groups[1]));
        $this->assertSame(['press_outlet', 'press_url', 'press_language', 'press_date'], $names($groups[2]));
        $this->assertSame(['partner', 'acad_collab'], $groups[1]['fields'][0]['post_type']);
    }

    public function test_notice_shows_on_non_english_event_only(): void
    {
        Functions\when('get_current_screen')->justReturn((object) ['post_type' => 'event', 'base' => 'post']);
        Functions\when('get_the_ID')->justReturn(5);
        Functions\when('pll_get_post_language')->justReturn('it');
        ob_start();
        cdcf_event_shared_fields_notice();
        $this->assertStringContainsString('edited on the English event', (string) ob_get_clean());

        Functions\when('pll_get_post_language')->justReturn('en');
        ob_start();
        cdcf_event_shared_fields_notice();
        $this->assertSame('', ob_get_clean());
    }

    public function test_notice_ignores_other_post_types(): void
    {
        Functions\when('get_current_screen')->justReturn((object) ['post_type' => 'post', 'base' => 'post']);
        Functions\when('pll_get_post_language')->justReturn('it');
        ob_start();
        cdcf_event_shared_fields_notice();
        $this->assertSame('', ob_get_clean());
    }
}
