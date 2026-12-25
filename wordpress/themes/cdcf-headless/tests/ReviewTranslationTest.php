<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/** Tests for includes/review/translation.php: what leaves the site, and what is stored. */
final class ReviewTranslationTest extends TestCase
{
    /** @var array<string, mixed> */
    private array $meta = [];
    /** @var list<string> Bodies of the requests sent out. */
    private array $sent = [];
    private WP_Post $post;
    /** @var callable(array<string, string>): array<string, string> */
    private $translator;

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->sent = [];
        $this->meta = [
            CDCF_REVIEW_STAGE_META        => 'in_review',
            '_submission_submitter_name'  => 'Maria Rossi',
            '_submission_submitter_email' => 'maria.private@example.org',
        ];
        $this->post = new WP_Post();
        $this->post->ID = 40;
        $this->post->post_status = 'pending';
        $this->post->post_title = 'Messale aperto';
        $this->post->post_content = "Di Maria Rossi.\nScrivere a info@messale.example o +39 06 1234 5678.";
        $this->translator = static fn(array $strings): array => array_map(static fn(string $s): string => "EN $s", $strings);

        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('get_post')->alias(fn() => $this->post);
        Functions\when('get_post_meta')->alias(fn($id, string $key) => $this->meta[$key] ?? '');
        Functions\when('update_post_meta')->alias(function ($id, string $key, $value): bool {
            $this->meta[$key] = $value;
            return true;
        });
        Functions\when('clean_post_cache')->justReturn(null);
        Functions\when('wp_slash')->returnArg(1);
        Functions\when('sanitize_text_field')->returnArg(1);
        Functions\when('sanitize_textarea_field')->returnArg(1);
        Functions\when('pll_get_post_language')->justReturn('it');
        Functions\when('get_option')->alias(static fn(string $key, $default = '') => $key === 'cdcf_openai_api_key' ? 'k' : $default);
        Functions\when('wp_json_encode')->alias(static fn($v, int $flags = 0) => json_encode($v, $flags));
        Functions\when('wp_remote_retrieve_response_code')->justReturn(200);
        Functions\when('wp_remote_retrieve_body')->returnArg(1);
        Functions\when('error_log')->justReturn(true);
        Functions\when('wp_remote_post')->alias(function (string $url, array $args): string {
            $this->sent[] = $args['body'];
            $messages = json_decode($args['body'], true)['messages'];
            $answer   = ($this->translator)(json_decode(end($messages)['content'], true));
            return json_encode(['choices' => [['message' => ['content' => json_encode($answer)]]]]);
        });
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    private function translate(string $lang = 'en'): bool
    {
        return cdcf_review_translate_submission(40, $lang, cdcf_review_translation_source($this->post));
    }

    public function test_contact_details_never_leave_the_site_and_come_back(): void
    {
        $this->assertTrue($this->translate());

        $sent = implode('', $this->sent);
        $this->assertStringContainsString('Messale aperto', $sent);
        foreach (['Maria', 'Rossi', 'maria.private', 'info@messale', '1234', '5678', 'example.org'] as $private) {
            $this->assertStringNotContainsString($private, $sent);
        }
        $this->assertSame(
            ['en' => ['title' => 'EN Messale aperto', 'content' => 'EN ' . $this->post->post_content]],
            cdcf_review_translations($this->post)
        );
    }

    public function test_short_names_and_any_spacing_of_a_number_are_held(): void
    {
        $held = [];
        $text = "Li leads. LI too, li no.\n+33\u{202F}6\u{202F}12\u{202F}34\u{202F}56\u{202F}78, 06\t1234\t5678, +39\u{2011}06\u{2011}1234567";
        $sent = (string) cdcf_review_hold_personal($text, 'Li Wang', $held);
        $this->assertSame("{{P1}} leads. {{P2}} too, li no.\n{{P3}}, {{P4}}, {{P5}}", $sent);
        $this->assertSame($text, cdcf_review_restore_personal($sent, $sent, $held));
    }

    public function test_a_number_over_two_lines_is_held_even_where_the_text_is_cut(): void
    {
        $line = str_repeat('a', CDCF_TRANSLATION_CHUNK_CHARS - 10);
        $this->post->post_content = "$line +39 06\n1234 567";
        $this->assertTrue($this->translate());
        $this->assertStringNotContainsString('+39', implode('', $this->sent));
        $this->assertStringNotContainsString('1234', implode('', $this->sent));
        $this->assertStringEndsWith("+39 06\n1234 567", cdcf_review_translations($this->post)['en']['content']);
    }

    public function test_a_decision_or_an_edit_during_the_work_stops_it(): void
    {
        $line = str_repeat('a', 3000);
        $this->post->post_content = "$line\n$line";
        $source = cdcf_review_translation_source($this->post);
        $this->translator = function (array $strings): array {
            $this->meta[CDCF_REVIEW_STAGE_META] = 'decided';
            return $strings;
        };
        $this->assertTrue(cdcf_review_translate_submission(40, 'en', $source));
        $this->assertCount(1, $this->sent);

        $this->meta[CDCF_REVIEW_STAGE_META] = 'in_review';
        $this->post->post_content = 'Edited.';
        $this->assertTrue(cdcf_review_translate_submission(40, 'en', $source));
        $this->assertCount(1, $this->sent);
        $this->assertSame([], cdcf_review_translations($this->post));
    }

    public function test_a_decision_between_two_attempts_stops_the_second(): void
    {
        Patchwork\redefine('sleep', function (int $seconds): int {
            $this->meta[CDCF_REVIEW_STAGE_META] = 'decided';
            return 0;
        });
        $logged = [];
        Functions\when('error_log')->alias(static function (string $line) use (&$logged): bool {
            $logged[] = $line;
            return true;
        });
        Functions\when('wp_remote_retrieve_response_code')->justReturn(500);
        Functions\when('wp_remote_retrieve_body')->justReturn('{"error":{"message":"about Messale aperto"}}');

        $this->assertTrue($this->translate());
        $this->assertCount(1, $this->sent);
        $this->assertStringContainsString('HTTP 500', implode('', $logged));
        $this->assertStringNotContainsString('Messale', implode('', $logged));
    }

    public function test_a_translation_that_cannot_be_stored_is_tried_again(): void
    {
        $this->assertTrue($this->translate());
        Functions\when('update_post_meta')->justReturn(false);
        $this->assertTrue($this->translate(), 'already stored');
        unset($this->meta[CDCF_REVIEW_TRANSLATION_META . 'en']);
        $this->assertFalse($this->translate());
    }

    /** A referral keeps its submitter in other fields. */
    public function test_a_referrers_details_stay_out_too(): void
    {
        $this->meta = [
            CDCF_REVIEW_STAGE_META      => 'awaiting_submitter',
            '_referral_submitter_name'  => 'Jörg Weiß',
            '_referral_submitter_email' => 'joerg@example.org',
        ];
        $this->post->post_content = 'Von jörg weiß, Weiß’ Projekt. Weißbuch bleibt.';
        $this->translate();

        $sent = json_decode($this->sent[0], true)['messages'][1]['content'];
        $this->assertStringNotContainsString('joerg', $sent);
        $this->assertStringContainsString('Von {{P1}}, {{P2}}’ Projekt. Weißbuch bleibt.', $sent);
        $this->assertStringContainsString('Von jörg weiß, Weiß’ Projekt.', cdcf_review_translations($this->post)['en']['content']);
    }

    public function test_a_translation_that_lost_a_placeholder_is_not_stored(): void
    {
        foreach (['', '{{P1}}{{P1}}', '{{P9}}'] as $instead) {
            $this->translator = static fn(array $strings): array => str_replace('{{P1}}', $instead, $strings);
            $this->assertFalse($this->translate());
        }
        $this->translator = static fn(array $strings): array => ['title' => 'T'];
        $this->assertFalse($this->translate());
        $this->assertSame([], cdcf_review_translations($this->post));
    }

    public function test_nothing_is_sent_once_the_review_is_over(): void
    {
        $this->meta[CDCF_REVIEW_STAGE_META] = 'decided';
        $this->assertTrue($this->translate());
        $this->meta[CDCF_REVIEW_STAGE_META] = 'in_review';
        $this->post->post_status = 'trash';
        $this->assertTrue($this->translate());
        $this->post->post_status = 'pending';
        $this->assertTrue($this->translate('it'), 'its own language');
        $this->assertSame([], $this->sent);
    }

    public function test_text_that_cannot_be_searched_is_not_sent(): void
    {
        $this->post->post_content = "broken \xB1 text";
        $this->assertTrue($this->translate());
        $this->assertSame([], $this->sent);
    }

    public function test_a_long_description_is_sent_in_parts_and_joined(): void
    {
        $line = str_repeat('a', 3000);
        $this->post->post_content = "$line\n$line\n\n$line";
        $this->translator = static fn(array $strings): array => $strings;
        $this->translate();
        $this->assertCount(3, $this->sent);
        $this->assertSame($this->post->post_content, cdcf_review_translations($this->post)['en']['content']);
    }

    public function test_a_translation_of_an_older_text_is_not_shown(): void
    {
        $this->translate();
        $this->post->post_content .= ' Modificato.';
        $this->assertSame([], cdcf_review_translations($this->post));
    }

    public function test_one_job_per_other_language_holding_no_text(): void
    {
        $manager = new class {
            public array $jobs = [];
            public mixed $answer = 'id';
            public function enqueue($job): mixed
            {
                $this->jobs[] = [$job->get_job_type(), $job->get_payload()];
                return $this->answer;
            }
        };
        Functions\when('redis_queue')->justReturn((object) ['queue_manager' => $manager]);
        cdcf_review_queue_translations(40);

        $this->assertSame(['en', 'es', 'fr', 'pt', 'de'], array_column(array_column($manager->jobs, 1), 'lang'));
        $this->assertSame([CDCF_REVIEW_TRANSLATION_JOB, ['project_id' => 40, 'lang' => 'en', 'source' => cdcf_review_translation_source($this->post)]], $manager->jobs[0]);

        $manager->answer = false;
        cdcf_review_queue_translations(40);
        $this->assertCount(6, $manager->jobs, 'an outage costs one attempt');

        $this->post->post_content = str_repeat('a', CDCF_REVIEW_TRANSLATION_MAX + 1);
        cdcf_review_queue_translations(40);
        $this->assertCount(6, $manager->jobs, 'too long');
    }

    public function test_the_job_translates_and_asks_again_after_a_failure(): void
    {
        $job = cdcf_review_create_translation_job(null, CDCF_REVIEW_TRANSLATION_JOB, [
            'project_id' => 40, 'lang' => 'en', 'source' => cdcf_review_translation_source($this->post),
        ]);
        $job->execute();
        $this->assertArrayHasKey('en', cdcf_review_translations($this->post));
        $this->assertSame('x', cdcf_review_create_translation_job('x', 'other', []));

        $this->translator = static fn(array $strings): array => ['title' => ''];
        $this->expectException(RuntimeException::class);
        $job->execute();
    }
}
