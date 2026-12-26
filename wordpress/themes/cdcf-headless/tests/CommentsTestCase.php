<?php

declare(strict_types=1);

use Brain\Monkey;
use Brain\Monkey\Functions;
use PHPUnit\Framework\TestCase;

/**
 * One article (5, by Ann) with an Italian version (6), and people:
 * Ann (1) the author, Ed (2) an editor, Rita (3) and Sam (4) readers,
 * and 9, whose name is still their email address.
 */
abstract class CommentsTestCase extends TestCase
{
    protected const ARTICLE = 5;
    protected const ITALIAN = 6;
    protected const ANN = 1;
    protected const ED = 2;
    protected const RITA = 3;
    protected const SAM = 4;
    protected const UNNAMED = 9;

    protected FakeComments $comments;
    protected FakeWpdb $db;
    /** @var array<int, WP_Post> */
    protected array $posts = [];
    /** @var array<int, object> */
    protected array $users = [];
    /** @var array<int, array<string, mixed>> */
    protected array $userMeta = [];

    protected function setUp(): void
    {
        parent::setUp();
        Monkey\setUp();
        $this->db = new FakeWpdb();
        $this->db->grantLocks = true;
        $GLOBALS['wpdb'] = $this->db;
        $this->comments = new FakeComments();
        $this->comments->onTransition[] = 'cdcf_comment_trust_on_transition';
        $this->comments->onTransition[] = 'cdcf_comment_note_decision';
        $this->db->onQuery = fn(string $sql) => $this->trustAgain($sql) ?? $this->comments->publish(
            $sql,
            fn(int $user): bool => isset($this->userMeta[$user]['_cdcf_comments_distrusted'])
        );
        foreach ([self::ANN => 'Ann', self::ED => 'Ed', self::RITA => 'Rita', self::SAM => 'Sam', self::UNNAMED => 'nine@example.org'] as $id => $name) {
            $this->users[$id] = (object) ['ID' => $id, 'display_name' => $name, 'user_email' => "u{$id}@example.org"];
        }
        foreach ([self::ARTICLE => 'en', self::ITALIAN => 'it'] as $id => $lang) {
            $this->posts[$id] = $this->post($id);
        }
        Functions\when('get_post')->alias(fn($id) => $this->posts[(int) $id] ?? null);
        Functions\when('get_userdata')->alias(fn($id) => $this->users[(int) $id] ?? false);
        Functions\when('cache_users')->justReturn(null);
        Functions\when('user_can')->alias(
            static fn($user, string $cap): bool => $cap === 'edit_others_posts' && (int) $user === self::ED
        );
        Functions\when('get_field')->alias(static fn(string $f, $id) => $f === 'translated_from' && (int) $id === self::ITALIAN ? 'en' : '');
        Functions\when('pll_get_post_translations')->justReturn(['en' => self::ARTICLE, 'it' => self::ITALIAN]);
        Functions\when('pll_get_post_language')->alias(static fn($id) => (int) $id === self::ITALIAN ? 'it' : 'en');
        Functions\when('get_option')->alias(static fn(string $name, $default = false) => $name === 'comment_max_links' ? '2' : $default);
        Functions\when('get_user_meta')->alias(fn($id, $key, $single) => $this->userMeta[(int) $id][$key] ?? '');
        Functions\when('update_user_meta')->alias(function ($id, $key, $value) {
            $this->userMeta[(int) $id][$key] = $value;
            return true;
        });
        Functions\when('delete_user_meta')->alias(function ($id, $key) {
            unset($this->userMeta[(int) $id][$key]);
            return true;
        });
        Functions\when('wp_cache_delete')->justReturn(true);
        Functions\when('wp_check_invalid_utf8')->alias(static fn(string $t) => mb_check_encoding($t, 'UTF-8') ? $t : '');
        Functions\when('wp_slash')->alias(static fn(string $t) => addslashes($t));
    }

    /** The statement of cdcf_comment_trust_on_transition() after an approval. */
    private function trustAgain(string $sql): ?int
    {
        if (!preg_match("/^DELETE FROM wp_usermeta WHERE user_id = (\d+) AND meta_key = '_cdcf_comments_distrusted' AND EXISTS \(SELECT 1 FROM wp_comments WHERE comment_ID = (\d+) AND comment_approved = '1'\)$/", $sql, $m)) {
            return null;
        }
        if (($this->comments->rows[(int) $m[2]]->comment_approved ?? '') !== '1') {
            return 0;
        }
        unset($this->userMeta[(int) $m[1]]['_cdcf_comments_distrusted']);
        return 1;
    }

    protected function tearDown(): void
    {
        unset($GLOBALS['wpdb']);
        Monkey\tearDown();
        parent::tearDown();
    }

    protected function post(int $id, string $status = 'publish', string $type = 'post'): WP_Post
    {
        $post = new WP_Post();
        $post->ID = $id;
        $post->post_type = $type;
        $post->post_status = $status;
        $post->post_author = self::ANN;
        $post->post_title = "Article {$id}";
        return $post;
    }

    protected function write(int $user, string $text = 'Hello', int $reply_to = 0, string $lang = 'en'): WP_Comment|WP_Error
    {
        return cdcf_add_comment($user, self::ARTICLE, cdcf_sanitize_comment_text($text), $reply_to, $lang);
    }

    protected function assertRefused(int $status, string $code, mixed $result): void
    {
        $this->assertInstanceOf(WP_Error::class, $result);
        $this->assertSame([$code, $status], [$result->get_error_code(), $result->get_error_data()['status']]);
    }
}
