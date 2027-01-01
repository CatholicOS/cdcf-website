<?php
require_once __DIR__ . '/../vendor/autoload.php';

// Brain Monkey lazy-loads Patchwork on the first Monkey\setUp() call,
// but Patchwork can only instrument files loaded AFTER it. Load it
// here so it instruments includes/handlers/relationship.php below.
require_once __DIR__ . '/../vendor/antecedent/patchwork/Patchwork.php';

// Define ABSPATH so the handler file (which guards with
// `defined('ABSPATH') || exit;`) loads cleanly under PHPUnit.
if (!defined('ABSPATH')) {
    define('ABSPATH', __DIR__ . '/');
}

// WP's time-unit constants the abuse-check helpers use in
// set_transient TTL arguments.
if (!defined('MINUTE_IN_SECONDS')) define('MINUTE_IN_SECONDS', 60);
if (!defined('YEAR_IN_SECONDS'))   define('YEAR_IN_SECONDS', 31536000);
if (!defined('HOUR_IN_SECONDS'))   define('HOUR_IN_SECONDS', 3600);
if (!defined('DAY_IN_SECONDS'))    define('DAY_IN_SECONDS', 86400);
if (!defined('EMPTY_TRASH_DAYS'))  define('EMPTY_TRASH_DAYS', 30);
if (!defined('ARRAY_A'))           define('ARRAY_A', 'ARRAY_A');

// Define minimal WP constants/classes the production code touches at
// load time, so requiring the handler file doesn't blow up before
// Brain Monkey gets a chance to stub.
if (!class_exists('WP_Error')) {
    class WP_Error {
        public string $code;
        public string $message;
        // mixed (not array) — matches real WP, which lets callers like
        // wp_insert_term pass scalars (e.g. the existing term_id on a
        // term_exists collision) as well as arrays (e.g. ['status' => 429]
        // from cdcf_openai_translate's retry plumbing).
        public mixed $data;

        public function __construct(string $code = '', string $message = '', mixed $data = null) {
            $this->code = $code;
            $this->message = $message;
            $this->data = $data;
        }

        public function get_error_code(): string {
            return $this->code;
        }

        public function get_error_message(): string {
            return $this->message;
        }

        public function get_error_data(): mixed {
            return $this->data;
        }
    }
}
if (!class_exists('WP_REST_Request')) {
    class WP_REST_Request implements ArrayAccess {
        private array $params = [];
        private array $files = [];
        private string $route = '';
        private string $method = 'GET';
        private array $headers = [];
        private string $body = '';

        /** Set the raw request body (as WordPress reads it from php://input). */
        public function set_body(string $body): void {
            $this->body = $body;
        }

        /** The raw request body. */
        public function get_body(): string {
            return $this->body;
        }

        public function set_header(string $name, string $value): void {
            $this->headers[strtolower(str_replace('-', '_', $name))] = $value;
        }

        public function get_header(string $name): ?string {
            return $this->headers[strtolower(str_replace('-', '_', $name))] ?? null;
        }

        public function set_route(string $route): void {
            $this->route = $route;
        }

        public function get_route(): string {
            return $this->route;
        }

        public function set_method(string $method): void {
            $this->method = strtoupper($method);
        }

        public function get_method(): string {
            return $this->method;
        }

        public function set_file_params(array $files): void {
            $this->files = $files;
        }

        public function get_file_params(): array {
            return $this->files;
        }

        public function set_param(string $k, mixed $v): void {
            $this->params[$k] = $v;
        }

        public function get_param(string $k): mixed {
            return $this->params[$k] ?? null;
        }

        public function offsetExists($k): bool {
            return isset($this->params[$k]);
        }

        public function offsetGet($k): mixed {
            return $this->params[$k] ?? null;
        }

        public function offsetSet($k, $v): void {
            $this->params[$k] = $v;
        }

        public function offsetUnset($k): void {
            unset($this->params[$k]);
        }
    }
}
if (!class_exists('WP_REST_Response')) {
    class WP_REST_Response {
        public mixed $data;
        public int $status;

        public function __construct(mixed $data = null, int $status = 200) {
            $this->data = $data;
            $this->status = $status;
        }

        public function get_data(): mixed {
            return $this->data;
        }

        public function get_status(): int {
            return $this->status;
        }

        private array $headers = [];

        public function header(string $key, string $value): void {
            $this->headers[$key] = $value;
        }

        public function get_headers(): array {
            return $this->headers;
        }

        public function set_data(mixed $data): void {
            $this->data = $data;
        }
    }
}
if (!class_exists('WP_User')) {
    class WP_User {
        public int $ID;
        public string $user_email = '';
        public string $user_login = '';
        public string $display_name = '';

        public function __construct(int $id = 0) {
            $this->ID = $id;
        }
    }
}
if (!class_exists('WP_Post')) {
    class WP_Post {
        public int $ID = 0;
        public string $post_title = '';
        public string $post_content = '';
        public string $post_excerpt = '';
        public string $post_status = 'publish';
        public string $post_type = 'post';
        public int $post_author = 0;
        public string $post_password = '';
        public string $post_date_gmt = '';
        public string $comment_status = 'open';
    }
}
if (!class_exists('WP_Comment')) {
    class WP_Comment {
        public string $comment_ID = '0';
        public string $comment_post_ID = '0';
        public string $comment_author = '';
        public string $comment_author_email = '';
        public string $comment_author_url = '';
        public string $comment_author_IP = '';
        public string $comment_agent = '';
        public string $comment_date_gmt = '';
        public string $comment_content = '';
        public string $comment_approved = '1';
        public string $comment_type = 'comment';
        public string $comment_parent = '0';
        public string $user_id = '0';

        public function __construct(array $row) {
            foreach ($row as $key => $value) {
                $this->$key = (string) $value;
            }
        }
    }
}
if (!class_exists('WP_Query')) {
    class WP_Query {
        public bool $main_query = true;
        public array $vars = [];
        /** @var callable|null Answers the posts for the arguments of a new query. */
        public static $next = null;
        public array $posts = [];
        public int $max_num_pages = 1;

        public function __construct(array $args = []) {
            $this->posts = $args !== [] && self::$next ? (self::$next)($args) : [];
        }

        public function is_main_query(): bool {
            return $this->main_query;
        }

        public function get(string $key, $default = null): mixed {
            return $this->vars[$key] ?? $default;
        }

        public function set(string $key, $value): void {
            $this->vars[$key] = $value;
        }
    }
}

// Path used by the disposable-domains handler. Redirect to the test
// tmp dir so the handler's file_put_contents / rename happen in
// scratch space rather than overwriting the real blocklist file. The
// path is process-scoped via getmypid() so parallel PHPUnit runs (CI
// matrices, paratest, multiple devs on the same machine) and the
// existing #[RunInSeparateProcess] test's forked child don't collide
// on the same tmp file.
if (!defined('CDCF_DISPOSABLE_DOMAINS_FILE')) {
    define(
        'CDCF_DISPOSABLE_DOMAINS_FILE',
        sys_get_temp_dir() . '/cdcf-test-disposable-domains-' . getmypid() . '.txt'
    );
}

// The flush-opcache handler passes CDCF_FUNCTIONS_FILE to
// opcache_invalidate(). Define a dummy value so the
// "opcache-available" branch can be exercised in tests; the call
// itself is stubbed via Brain Monkey, so the value never reaches a
// real opcache call.
if (!defined('CDCF_FUNCTIONS_FILE')) {
    define('CDCF_FUNCTIONS_FILE', '/tmp/cdcf-test-functions.php');
}

// Constants the translation orchestrator consults — defined in
// functions.php in production but declared here for the unit tests
// since functions.php itself isn't loaded under PHPUnit.
if (!defined('CDCF_TRANSLATABLE_ACF_TYPES')) {
    define('CDCF_TRANSLATABLE_ACF_TYPES', ['text', 'textarea', 'wysiwyg']);
}
if (!defined('CDCF_NON_TRANSLATABLE_ACF_FIELDS')) {
    define('CDCF_NON_TRANSLATABLE_ACF_FIELDS', ['event_street_address', 'event_postal_code', 'event_region']);
}
if (!defined('CDCF_LOCALE_NAMES')) {
    define('CDCF_LOCALE_NAMES', [
        'en' => 'English', 'it' => 'Italian', 'es' => 'Spanish',
        'fr' => 'French',  'pt' => 'Portuguese', 'de' => 'German',
    ]);
}

require_once __DIR__ . '/../includes/sanitizers.php';
require_once __DIR__ . '/../includes/acf-rest-meta.php';
require_once __DIR__ . '/../includes/security.php';
require_once __DIR__ . '/../includes/client-ip.php';
require_once __DIR__ . '/../includes/fragment-anchors.php';
require_once __DIR__ . '/../includes/translation-status.php';
require_once __DIR__ . '/../includes/translation-origin.php';
require_once __DIR__ . '/../includes/translation.php';
require_once __DIR__ . '/../includes/frontend-permalinks.php';
require_once __DIR__ . '/../includes/write-rights.php';
require_once __DIR__ . '/../includes/handlers/relationship.php';
require_once __DIR__ . '/../includes/handlers/team-member.php';
require_once __DIR__ . '/../includes/handlers/community-channel.php';
require_once __DIR__ . '/../includes/handlers/local-group.php';
require_once __DIR__ . '/../includes/handlers/academic-collaboration.php';
require_once __DIR__ . '/../includes/handlers/update-disposable-domains.php';
require_once __DIR__ . '/../includes/handlers/translate.php';
require_once __DIR__ . '/../includes/handlers/translate-all.php';
require_once __DIR__ . '/../includes/handlers/deploy-translation.php';
require_once __DIR__ . '/../includes/handlers/translation-status.php';
require_once __DIR__ . '/../includes/handlers/link-translations.php';
require_once __DIR__ . '/../includes/handlers/link-term-translations.php';
require_once __DIR__ . '/../includes/handlers/project-status.php';
require_once __DIR__ . '/../includes/handlers/flush-opcache.php';
require_once __DIR__ . '/../includes/handlers/send-verification-code.php';
require_once __DIR__ . '/../includes/handlers/refer-local-group.php';
require_once __DIR__ . '/../includes/handlers/refer-community-project.php';
require_once __DIR__ . '/../includes/handlers/submit-project-send-code.php';
require_once __DIR__ . '/../includes/handlers/submit-project.php';
require_once __DIR__ . '/../includes/handlers/create-user.php';
require_once __DIR__ . '/../includes/handlers/author-team-member.php';
require_once __DIR__ . '/../includes/handlers/my-team-member.php';
require_once __DIR__ . '/../includes/handlers/my-articles.php';
require_once __DIR__ . '/../includes/handlers/my-events.php';
require_once __DIR__ . '/../includes/review/schema.php';
require_once __DIR__ . '/../includes/review/membership.php';
require_once __DIR__ . '/../includes/review/referral.php';
require_once __DIR__ . '/../includes/review/repository.php';
require_once __DIR__ . '/../includes/review/events.php';
require_once __DIR__ . '/../includes/review/inbox.php';
require_once __DIR__ . '/../includes/review/submitter-token.php';
require_once __DIR__ . '/../includes/review/email-strings.php';
require_once __DIR__ . '/../includes/review/mailer.php';
require_once __DIR__ . '/../includes/review/member-email-strings.php';
require_once __DIR__ . '/../includes/review/member-emails.php';
require_once __DIR__ . '/../includes/review/decision.php';
require_once __DIR__ . '/../includes/review/attachments.php';
require_once __DIR__ . '/../includes/handlers/review.php';
require_once __DIR__ . '/../includes/activity/notifications.php';
require_once __DIR__ . '/../includes/account-deletion.php';
require_once __DIR__ . '/../includes/activity/publish.php';
require_once __DIR__ . '/../includes/activity/progress.php';
require_once __DIR__ . '/../includes/activity/rounds.php';
require_once __DIR__ . '/../includes/activity/history.php';
require_once __DIR__ . '/../includes/handlers/activity.php';
require_once __DIR__ . '/../includes/handlers/notifications.php';
require_once __DIR__ . '/../includes/notices/reader-language.php';
require_once __DIR__ . '/../includes/notices/preferences.php';
require_once __DIR__ . '/../includes/notices/new-article.php';
require_once __DIR__ . '/../includes/scheduled-publish.php';
require_once __DIR__ . '/../includes/push/subscriptions.php';
require_once __DIR__ . '/../includes/handlers/push.php';
require_once __DIR__ . '/../includes/push/strings.php';
require_once __DIR__ . '/../includes/push/send.php';
require_once __DIR__ . '/../includes/notices/notice-emails.php';
require_once __DIR__ . '/../includes/handlers/submission-status.php';
require_once __DIR__ . '/../includes/handlers/donation-acknowledgment.php';
require_once __DIR__ . '/../includes/handlers/donation-portal-link.php';
require_once __DIR__ . '/../includes/handlers/donation-cancellation.php';
require_once __DIR__ . '/../includes/offline-gifts.php';
require_once __DIR__ . '/../includes/admin/review-access.php';
require_once __DIR__ . '/../includes/admin/limited-user-provisioning.php';
require_once __DIR__ . '/../includes/admin/author-profile-guard.php';
require_once __DIR__ . '/../includes/admin/substack-handle.php';
require_once __DIR__ . '/../includes/substack-authors.php';
require_once __DIR__ . '/../includes/private-avatar.php';
require_once __DIR__ . '/../includes/comments/lockdown.php';
require_once __DIR__ . '/../includes/comments/comments.php';
require_once __DIR__ . '/../includes/comments/notices.php';
require_once __DIR__ . '/../includes/handlers/comments.php';
// Pin the expected-audience allow-list BEFORE loading zitadel-bearer.php
// so its `defined() || define(..., '')` default no-ops. Tests reference
// the prod value via ZitadelBearerTest::TEST_EXPECTED_AUD when minting
// JWTs; the second entry exists so the multi-aud integration tests
// (issue #173) can mint a token with the non-prod aud and assert it
// still authenticates through the full pipeline.
if (!defined('CDCF_ZITADEL_EXPECTED_AUD')) {
    define('CDCF_ZITADEL_EXPECTED_AUD', '999000111000222000, 888000111000222000');
}
require_once __DIR__ . '/../includes/auth/zitadel-bearer.php';
require_once __DIR__ . '/../includes/admin/team-member-council.php';
require_once __DIR__ . '/../includes/admin/polylang-default-seed.php';
require_once __DIR__ . '/../includes/admin/ai-translate.php';
require_once __DIR__ . '/../includes/admin/submission-lifecycle.php';
require_once __DIR__ . '/../includes/admin/term-propagation.php';
require_once __DIR__ . '/../includes/events.php';
require_once __DIR__ . '/../includes/event-details.php';
require_once __DIR__ . '/../includes/substack/source.php';
require_once __DIR__ . '/../includes/substack/import.php';
require_once __DIR__ . '/../includes/handlers/import-substack.php';

/**
 * Typed exceptions used by AjaxAiTranslateTest. wp_send_json_success /
 * wp_send_json_error normally call wp_die() to terminate the response.
 * Tests stub them to throw these instead so the handler's "exit"
 * semantics map to a catchable exception with the response payload
 * attached, making it easy to assert on what the handler tried to
 * return.
 */
if (!class_exists('CdcfAjaxSuccess')) {
    class CdcfAjaxSuccess extends \RuntimeException {
        public mixed $data;
        public function __construct(mixed $data = null) {
            parent::__construct('wp_send_json_success');
            $this->data = $data;
        }
    }
}
if (!class_exists('CdcfAjaxError')) {
    class CdcfAjaxError extends \RuntimeException {
        public mixed $data;
        public function __construct(mixed $data = null) {
            parent::__construct('wp_send_json_error');
            $this->data = $data;
        }
    }
}

require_once __DIR__ . '/stubs/AbstractBaseJobStub.php';
require_once __DIR__ . '/stubs/PhpMailerSmtpStub.php';
require_once __DIR__ . '/stubs/CommentConnectionResolver.php';
require_once __DIR__ . '/../includes/job-attempts.php';
require_once __DIR__ . '/../includes/review/email-job.php';
require_once __DIR__ . '/../includes/notices/notice-job.php';
require_once __DIR__ . '/../includes/scheduled-publish-job.php';

// Shared base classes. PHPUnit doesn't autoload test files via PSR-4,
// so concrete subclasses can only find their parent if it's been
// required up-front.
require_once __DIR__ . '/CommunityHandlerTestBase.php';
require_once __DIR__ . '/SendCodeHandlerTestBase.php';
require_once __DIR__ . '/SubmissionHandlerTestBase.php';
require_once __DIR__ . '/FakeWpdb.php';
require_once __DIR__ . '/FakeComments.php';
require_once __DIR__ . '/CommentsTestCase.php';
require_once __DIR__ . '/acf-store.php';
