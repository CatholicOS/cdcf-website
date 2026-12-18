<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** Tests for includes/substack/source.php: reading posts and cleaning their text. */
final class SubstackSourceTest extends TestCase
{
    private const POST = 'https://catholicdigitalcommons.substack.com/p/';

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        Functions\when('is_wp_error')->alias(static fn($v): bool => $v instanceof WP_Error);
        Functions\when('wp_kses_post')->returnArg(1);
        Functions\when('wp_json_encode')->alias(static fn($v) => json_encode($v));
        Functions\when('add_query_arg')->alias(
            static fn(array $args, string $url): string => $url . '?' . http_build_query($args)
        );
        Functions\when('wp_remote_retrieve_response_code')->alias(static fn(array $r): int => $r['code']);
        Functions\when('wp_remote_retrieve_body')->alias(static fn(array $r): string => $r['body']);
    }

    protected function tearDown(): void
    {
        Monkey\tearDown();
        parent::tearDown();
    }

    private static function archivePost(string $slug, array $overrides = []): array
    {
        return $overrides + [
            'title'            => "Title {$slug}",
            'subtitle'         => 'Subtitle',
            'slug'             => $slug,
            'canonical_url'    => self::POST . $slug,
            'post_date'        => '2026-12-01T19:20:32.154Z',
            'audience'         => 'everyone',
            'language'         => 'en',
            'cover_image'      => 'https://substackcdn.com/x.jpeg',
            'publishedBylines' => [['name' => 'A', 'handle' => 'Alice'], ['name' => 'B']],
            'postTags'         => [
                ['name' => 'CDCF', 'slug' => 'cdcf', 'hidden' => false],
                ['name' => 'Secret', 'slug' => 'secret', 'hidden' => true],
            ],
        ];
    }

    /** Answer requests in turn; returns the requested addresses. */
    private function answer(array ...$answers): ArrayObject
    {
        $asked = new ArrayObject();
        Functions\when('wp_remote_get')->alias(static function (string $url, array $args) use ($asked, &$answers): array {
            $asked[] = [$url, $args];
            [$code, $body] = array_shift($answers);
            return ['code' => $code, 'body' => json_encode($body)];
        });
        return $asked;
    }

    public function test_reads_every_page_of_the_archive(): void
    {
        $asked = $this->answer(
            [200, ['posts' => [self::archivePost('one')], 'nextCursor' => 'abc']],
            [200, ['posts' => [self::archivePost('two')], 'nextCursor' => null]]
        );

        $posts = cdcf_substack_archive();

        $this->assertSame(['one', 'two'], array_column($posts, 'slug'));
        $this->assertSame([
            'url'      => self::POST . 'one',
            'id'       => 0,
            'slug'     => 'one',
            'title'    => 'Title one',
            'subtitle' => 'Subtitle',
            'date'     => '2026-12-01T19:20:32.154Z',
            'language' => 'en',
            'cover'    => 'https://substackcdn.com/x.jpeg',
            'handles'  => ['alice'],
            'tags'     => [['name' => 'CDCF', 'slug' => 'cdcf']],
        ], $posts[0]);
        $this->assertStringContainsString('limit=25', $asked[0][0]);
        $this->assertStringContainsString('cursor=abc', $asked[1][0]);
        $this->assertStringContainsString('CatholicDigitalCommons-website', $asked[0][1]['user-agent']);
    }

    public function test_an_entry_carries_substacks_number_for_the_post(): void
    {
        $this->answer([200, ['posts' => [
            self::archivePost('one', ['id' => 42]),
            self::archivePost('two', ['id' => 'x']),
            self::archivePost('three', ['id' => -3]),
        ]]]);

        $this->assertSame([42, 0, 0], array_column(cdcf_substack_archive(), 'id'));
    }

    public function test_leaves_out_posts_that_are_not_public_or_not_ours(): void
    {
        $this->answer([200, ['posts' => [
            self::archivePost('paid', ['audience' => 'only_paid']),
            self::archivePost('elsewhere', ['canonical_url' => 'https://example.com/p/elsewhere']),
            self::archivePost('odd/slug'),
            'not a post',
            self::archivePost('good'),
        ]]]);

        $this->assertSame(['good'], array_column(cdcf_substack_archive(), 'slug'));
    }

    public function test_a_failed_page_gives_an_error_not_half_a_list(): void
    {
        $this->answer([200, ['posts' => [self::archivePost('one')], 'nextCursor' => 'abc']], [500, []]);

        $this->assertInstanceOf(WP_Error::class, cdcf_substack_archive());
    }

    public function test_an_answer_that_is_not_an_archive_is_an_error(): void
    {
        $this->answer([200, ['error' => 'no']]);

        $this->assertInstanceOf(WP_Error::class, cdcf_substack_archive());
    }

    public function test_reads_and_cleans_a_post(): void
    {
        $asked = $this->answer([200, ['body_html' => '<p class="x">Hello</p>']]);

        $this->assertSame('<p>Hello</p>', cdcf_substack_body('one'));
        $this->assertSame('https://catholicdigitalcommons.substack.com/api/v1/posts/one', $asked[0][0]);
    }

    public function test_a_post_without_text_is_an_error(): void
    {
        $this->answer([200, ['body_html' => null]]);

        $this->assertInstanceOf(WP_Error::class, cdcf_substack_body('one'));
    }

    public function test_an_odd_slug_is_refused_without_asking(): void
    {
        Functions\expect('wp_remote_get')->never();

        $this->assertInstanceOf(WP_Error::class, cdcf_substack_body('../subscribe'));
    }

    private static function fixture(string $name): string
    {
        return (string) file_get_contents(__DIR__ . "/fixtures/substack/{$name}.html");
    }

    /** @return array<string,array{string}> */
    public static function realPosts(): array
    {
        return ['subscribe forms' => ['subscribe'], 'code' => ['code'], 'plain' => ['plain']];
    }

    #[DataProvider('realPosts')]
    public function test_a_real_post_keeps_its_text_and_loses_the_widgets(string $name): void
    {
        $clean = cdcf_clean_substack_html(self::fixture($name));

        $this->assertDoesNotMatchRegularExpression(
            '#<(form|input|button|svg|script|style|picture|source|div)\b| class=| data-|subscription-widget|Type your email#',
            $clean
        );
        // Everything outside the widgets is there, word for word.
        $original = preg_replace(
            '#<div class="subscription-widget-wrap-editor".*?</form></div></div>#s',
            '',
            self::fixture($name)
        );
        foreach (['p', 'h2', 'li', 'pre', 'figcaption'] as $tag) {
            $this->assertSame(self::texts($original, $tag), self::texts($clean, $tag), $tag);
        }
    }

    /** @return list<string> The text of each such element, without the empty ones. */
    private static function texts(string $html, string $tag): array
    {
        preg_match_all("#<{$tag}\b[^>]*>(.*?)</{$tag}>#s", $html, $m);
        $texts = array_map(
            static fn(string $s): string => html_entity_decode(strip_tags($s), ENT_QUOTES | ENT_HTML5),
            $m[1]
        );
        return array_values(array_filter($texts, static fn(string $s): bool => trim($s) !== ''));
    }

    public function test_an_image_keeps_its_caption_and_loses_its_link(): void
    {
        $clean = cdcf_clean_substack_html(self::fixture('subscribe'));

        $this->assertMatchesRegularExpression(
            '#<figure><img [^>]*src="https://images\.unsplash\.com/[^>]*><figcaption>Photo by <a href=#',
            $clean
        );
    }

    public function test_an_embed_becomes_a_link(): void
    {
        $this->assertSame(
            '<p>See:</p><p><a href="https://www.youtube.com/embed/x">https://www.youtube.com/embed/x</a></p>',
            cdcf_clean_substack_html('<p>See:</p><div class="youtube-wrap"><iframe src="https://www.youtube.com/embed/x"></iframe></div>')
        );
    }

    /** @param array<string,mixed> $attrs */
    private static function embed(string $class, array|string $attrs, string $inside = ''): string
    {
        $json = is_string($attrs) ? $attrs : json_encode($attrs);
        return "<div class=\"{$class}\" data-attrs=\"" . htmlspecialchars($json, ENT_QUOTES) . "\">{$inside}</div>";
    }

    public function test_a_tweet_becomes_a_quotation_with_a_link(): void
    {
        $tweet = self::embed(
            'tweet',
            ['url' => 'https://x.com/a/status/1', 'full_text' => 'Hello & welcome', 'username' => 'a', 'name' => 'Ann'],
            '<a class="tweet-link-top" href="https://x.com/a/status/1"><div class="tweet-header">Ann</div></a><div class="tweet-text">Hello &amp; welcome</div>'
        );

        $this->assertSame(
            '<p>See:</p><blockquote><p>Hello &amp; welcome</p><p>— Ann (@a) · <a href="https://x.com/a/status/1">View on X</a></p></blockquote>',
            cdcf_clean_substack_html('<p>See:</p>' . $tweet)
        );
    }

    public function test_a_tweet_without_its_text_quotes_what_it_shows(): void
    {
        $tweet = self::embed('tweet', ['url' => 'https://x.com/a/status/1'], '<div class="tweet-text">Shown</div>');

        $this->assertSame(
            '<blockquote><p>Shown</p><p><a href="https://x.com/a/status/1">View on X</a></p></blockquote>',
            cdcf_clean_substack_html($tweet)
        );
    }

    public function test_an_embedded_post_becomes_a_link_with_its_title(): void
    {
        $post = self::embed(
            'embedded-post-wrap',
            ['url' => 'https://x.substack.com/p/y', 'title' => 'Why Y'],
            '<div class="embedded-post"><div class="embedded-post-title">Why Y</div></div>'
        );

        $this->assertSame('<p><a href="https://x.substack.com/p/y">Why Y</a></p>', cdcf_clean_substack_html($post));
    }

    public function test_an_embed_without_readable_attributes_keeps_its_first_link(): void
    {
        $odd = self::embed('tweet', 'not json', '<a href="http://x.com/1">old</a><a href="https://x.com/a/status/2">Hello</a>');
        $none = self::embed('embedded-post-wrap', ['url' => 'javascript:alert(1)'], '<p>Nothing</p>');

        $this->assertSame(
            '<p><a href="https://x.com/a/status/2">https://x.com/a/status/2</a></p>',
            cdcf_clean_substack_html($odd . $none)
        );
    }

    public function test_an_embed_without_attributes_keeps_its_first_link(): void
    {
        $this->assertSame(
            '<p><a href="https://x.com/a/status/3">https://x.com/a/status/3</a></p>',
            cdcf_clean_substack_html('<div class="tweet"><a href="https://x.com/a/status/3">Ann</a>Read the tweet</div>')
        );
    }

    public function test_footnotes_stay_linked(): void
    {
        $clean = cdcf_clean_substack_html(
            '<p>Text<a class="footnote-anchor" id="footnote-anchor-1" href="#footnote-1" target="_self">1</a></p>'
            . '<div class="footnote"><a id="footnote-1" href="#footnote-anchor-1" class="footnote-number">1</a>'
            . '<div class="footnote-content"><p>Note</p></div></div>'
        );

        $this->assertStringContainsString('<a id="footnote-anchor-1" href="#footnote-1">1</a>', $clean);
        $this->assertStringContainsString('<a id="footnote-1" href="#footnote-anchor-1">1</a>', $clean);
    }

    public function test_only_substacks_own_buttons_are_removed(): void
    {
        $button = '<p class="button-wrapper"><a class="button primary" href="%s"><span>%s</span></a></p>';
        $clean  = cdcf_clean_substack_html(
            sprintf($button, 'https://catholicdigitalcommons.substack.com/subscribe?', 'Subscribe now')
            . sprintf($button, 'https://catholicdigitalcommons.substack.com/p/x?action=share', 'Share')
            . sprintf($button, 'https://catholicdigitalcommons.org/donate', 'Donate')
        );

        $this->assertSame('<p><a href="https://catholicdigitalcommons.org/donate"><span>Donate</span></a></p>', $clean);
    }

    public function test_a_share_button_goes_with_its_caption(): void
    {
        $box = '<div class="captioned-button-wrap"><div class="preamble"><p>%s</p></div>'
            . '<p class="button-wrapper"><a class="button primary" href="%s"><span>Go</span></a></p></div>';
        $clean = cdcf_clean_substack_html(
            sprintf($box, 'Feel free to share it.', 'https://catholicdigitalcommons.substack.com/p/x?action=share')
            . sprintf($box, 'Help us.', 'https://catholicdigitalcommons.org/donate')
        );

        $this->assertStringNotContainsString('Feel free', $clean);
        $this->assertStringContainsString('Help us.', $clean);
        $this->assertStringContainsString('/donate', $clean);
    }

    public function test_a_poem_loses_the_editors_hint(): void
    {
        $this->assertSame("<pre>Our Father,\nwho art</pre>", cdcf_clean_substack_html(
            '<div class="preformatted-block"><label class="hide-text">Text within this block will maintain its'
            . " original spacing when published</label><pre class=\"text\">Our Father,\nwho art</pre></div>"
        ));
    }

    public function test_the_fingerprint_follows_the_text_not_the_image_size(): void
    {
        $image = static fn(string $size): string => '<img src="https://substackcdn.com/image/fetch/$s_!a!,' . $size
            . '/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fa.png">';
        $of = static fn(string $html): string => cdcf_substack_fingerprint('T', 'S', $html);

        $this->assertSame($of($image('w_1456')), $of($image('w_848')));
        $this->assertNotSame($of('<p>one</p>'), $of('<p>two</p>'));
        $this->assertNotSame($of('<p>one</p>'), cdcf_substack_fingerprint('T', 'Other', '<p>one</p>'));
    }
}
