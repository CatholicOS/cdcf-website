<?php

declare(strict_types=1);

use Brain\Monkey\Functions;

/**
 * WordPress's comment functions over an array, with the behaviour the theme
 * relies on: slashes are removed on insert, erasing a comment moves its
 * answers up, and every change of status fires `transition_comment_status`,
 * which an insert does not. Only wp_spam_comment() and wp_trash_comment() note
 * the time, after the change; wp-admin's edit form does not.
 */
final class FakeComments
{
    private const NAMES = ['1' => 'approved', '0' => 'unapproved', 'spam' => 'spam', 'trash' => 'trash'];
    private const QUERY = ['approve' => ['1'], 'hold' => ['0'], 'spam' => ['spam'], 'trash' => ['trash']];

    /** @var array<int, WP_Comment> */
    public array $rows = [];
    /** @var array<int, array<string, mixed>> */
    public array $meta = [];
    /** @var list<array<string, mixed>> What wp_insert_comment() was given. */
    public array $inserted = [];
    /** @var list<callable(string, string, WP_Comment): void> */
    public array $onTransition = [];
    public bool $failInsert = false;
    /** Meta that an insert does not store, as when the database fails half-way. */
    public string $loseMeta = '';
    /** @var ?callable(int): void Runs before a comment is read from the database again. */
    public $onFresh = null;
    /** @var ?callable(): mixed Runs right after an insert, as another request would. */
    public $onInsert = null;
    public bool $failDelete = false;
    public bool $failStatus = false;
    /** @var ?callable(int): void Runs right before publish(), as another request would. */
    public $onPublish = null;
    private int $next = 1;

    public function __construct()
    {
        Functions\when('wp_insert_comment')->alias($this->insert(...));
        Functions\when('get_comment')->alias(fn($id) => isset($this->rows[(int) $id]) ? clone $this->rows[(int) $id] : null);
        Functions\when('get_comments')->alias($this->query(...));
        Functions\when('get_comment_meta')->alias(fn($id, $key, $single) => $this->meta[(int) $id][$key] ?? '');
        Functions\when('add_comment_meta')->alias(function ($id, $key, $value, $unique = false) {
            if ($unique && isset($this->meta[(int) $id][$key])) {
                return false;
            }
            $this->meta[(int) $id][$key] = $value;
            return 1;
        });
        Functions\when('update_comment_meta')->alias(function ($id, $key, $value) {
            $this->meta[(int) $id][$key] = $value;
            return true;
        });
        Functions\when('clean_comment_cache')->alias(function ($ids) {
            if ($this->onFresh && is_int($ids)) {
                ($this->onFresh)($ids);
            }
        });
        Functions\when('wp_delete_comment')->alias($this->delete(...));
        Functions\when('wp_trash_comment')->alias(fn($id) => $this->putAside((int) $id, 'trash'));
        Functions\when('wp_spam_comment')->alias(fn($id) => $this->putAside((int) $id, 'spam'));
        Functions\when('wp_update_comment_count')->justReturn(true);
        Functions\when('wp_transition_comment_status')->alias($this->fire(...));
        Functions\when('wp_set_comment_status')->alias(
            fn($id, $status) => $this->setStatus((int) $id, self::QUERY[$status][0])
        );
    }

    /** Add a comment without going through the theme. */
    public function add(int $user, int $post, string $status = '1', array $meta = [], int $age = 86400, string $text = 'x'): int
    {
        $id = $this->next++;
        $this->rows[$id] = new WP_Comment([
            'comment_ID'       => (string) $id,
            'comment_post_ID'  => (string) $post,
            'comment_content'  => $text,
            'comment_approved' => $status,
            'comment_parent'   => (string) ($meta['_cdcf_thread'] ?? 0),
            'comment_date_gmt' => gmdate('Y-m-d H:i:s', time() - $age),
            'user_id'          => (string) $user,
        ]);
        $this->meta[$id] = $meta;
        return $id;
    }

    /** @param array<string, mixed> $data */
    private function insert(array $data): int|false
    {
        if ($this->failInsert) {
            return false;
        }
        $this->inserted[] = $data;
        $id = $this->next++;
        $row = array_map(static fn($v) => is_array($v) ? $v : stripslashes((string) $v), $data);
        unset($row['comment_meta']);
        $this->rows[$id] = new WP_Comment($row + ['comment_ID' => (string) $id, 'comment_date_gmt' => gmdate('Y-m-d H:i:s')]);
        $this->meta[$id] = array_diff_key($data['comment_meta'] ?? [], [$this->loseMeta => 1]);
        if ($this->onInsert) {
            ($this->onInsert)();
        }
        return $id;
    }

    private function putAside(int $id, string $status): bool
    {
        if (!$this->setStatus($id, $status)) {
            return false;
        }
        $this->meta[$id]['_wp_trash_meta_time'] = (string) time();
        return true;
    }

    public function setStatus(int $id, string $status): bool
    {
        if ($this->failStatus || !isset($this->rows[$id])) {
            return false;
        }
        $old = $this->rows[$id]->comment_approved;
        if ($old === $status) {
            return false;
        }
        $this->rows[$id]->comment_approved = $status;
        $this->fire(self::NAMES[$status], self::NAMES[$old], clone $this->rows[$id]);
        return true;
    }

    /**
     * The statement of cdcf_publish_comment(), which changes nothing else.
     *
     * @param callable(int): bool $distrusted
     */
    public function publish(string $sql, callable $distrusted): int|false|null
    {
        if (!preg_match("/^UPDATE wp_comments SET comment_approved = '1' WHERE comment_ID = (\d+) AND comment_approved = '0'(.*)$/s", $sql, $m)) {
            return null;
        }
        $id = (int) $m[1];
        if ($this->onPublish) {
            ($this->onPublish)($id);
        }
        if ($this->failStatus) {
            return false;
        }
        $refused = $m[2] !== '' && $distrusted((int) $this->rows[$id]->user_id);
        if ($refused || $this->rows[$id]->comment_approved !== '0') {
            return 0;
        }
        $this->rows[$id]->comment_approved = '1';
        return 1;
    }

    private function delete(int|string $id, bool $force = false): bool
    {
        $id = (int) $id;
        if (!isset($this->rows[$id])) {
            return false;
        }
        if (!$force && !in_array($this->rows[$id]->comment_approved, ['trash', 'spam'], true)) {
            return $this->putAside($id, 'trash');
        }
        if ($this->failDelete) {
            // WordPress erases the meta first.
            $this->meta[$id] = [];
            return false;
        }
        $row = $this->rows[$id];
        foreach ($this->rows as $other) {
            if ($other->comment_parent === $row->comment_ID) {
                $other->comment_parent = $row->comment_parent;
            }
        }
        unset($this->rows[$id], $this->meta[$id]);
        $this->fire('delete', self::NAMES[$row->comment_approved], $row);
        return true;
    }

    private function fire(string $new, string $old, WP_Comment $comment): void
    {
        foreach ($this->onTransition as $listener) {
            $listener($new, $old, $comment);
        }
    }

    /** @param array<string, mixed> $args */
    private function query(array $args): array|int
    {
        $known = ['post_id', 'user_id', 'status', 'type', 'lang', 'count', 'orderby', 'order', 'date_query', 'fields', 'number', 'post_type'];
        $unknown = array_diff(array_keys($args), $known);
        if ($unknown) {
            throw new LogicException('FakeComments does not know ' . implode(', ', $unknown));
        }
        $statuses = array_merge(...array_map(static fn($s) => self::QUERY[$s], (array) ($args['status'] ?? ['approve', 'hold'])));
        $before = isset($args['date_query']) ? $args['date_query']['before'] : null;
        $found = array_values(array_filter($this->rows, static fn(WP_Comment $c): bool =>
            in_array($c->comment_approved, $statuses, true)
            && (!isset($args['post_id']) || (int) $c->comment_post_ID === $args['post_id'])
            && (!isset($args['user_id']) || (int) $c->user_id === $args['user_id'])
            && (!isset($args['post_type']) || (get_post((int) $c->comment_post_ID)->post_type ?? '') === $args['post_type'])
            && ($before === null || $c->comment_date_gmt < $before)));
        usort($found, static fn($a, $b) => (int) $a->comment_ID <=> (int) $b->comment_ID);
        if (($args['order'] ?? 'DESC') === 'DESC') {
            $found = array_reverse($found);
        }
        if (isset($args['number'])) {
            $found = array_slice($found, 0, $args['number']);
        }
        if (!empty($args['count'])) {
            return count($found);
        }
        return ($args['fields'] ?? '') === 'ids'
            ? array_map(static fn($c) => (int) $c->comment_ID, $found)
            : array_map(static fn($c) => clone $c, $found);
    }
}
