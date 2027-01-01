<?php

declare(strict_types=1);

/**
 * Recording stand-in for $wpdb. Every SQL string passed to query/get_*
 * lands in $queries; every insert lands in $inserts. Read methods pop
 * their return value from the FIFO $results queue (falling back to an
 * empty result), so a test scripts the database by pushing values in
 * the order the code under test will read them.
 */
final class FakeWpdb
{
    public string $prefix = 'wp_';
    public string $postmeta = 'wp_postmeta';
    public string $posts = 'wp_posts';
    public string $users = 'wp_users';
    public string $comments = 'wp_comments';
    public string $usermeta = 'wp_usermeta';
    public int $insert_id = 0;
    public string $last_error = '';
    /** @var list<array{table: string, data: array<string, mixed>}> */
    public array $inserts = [];
    /** @var list<string> */
    public array $queries = [];
    /** @var list<mixed> */
    public array $results = [];
    public bool $failInsert = false;
    /** When set, get_col fails as a lost connection would: empty, with last_error. */
    public bool $failGetCol = false;
    /**
     * When set, GET_LOCK and RELEASE_LOCK succeed without consuming
     * $results, and each is recorded in $locks as "get:name"/"release:name".
     */
    public bool $grantLocks = false;
    /** @var list<string> */
    public array $locks = [];
    /** @var ?callable(string): (int|false|null) Carries out a statement; null leaves it to $results. */
    public $onQuery = null;
    /** Whether errors were suppressed when insert() ran. */
    public ?bool $insertSuppressed = null;
    private bool $suppress = false;
    private int $nextId = 1;

    public function get_charset_collate(): string
    {
        return 'DEFAULT CHARACTER SET utf8mb4';
    }

    public function prepare(string $query, mixed ...$args): string
    {
        if (count($args) === 1 && is_array($args[0])) {
            $args = $args[0];
        }
        $query = str_replace(['%d', '%s'], ['%d', "'%s'"], $query);
        return vsprintf($query, array_map(
            static fn($a) => is_string($a) ? addslashes($a) : $a,
            $args
        ));
    }

    public function esc_like(string $text): string
    {
        return addcslashes($text, '_%\\');
    }

    public function suppress_errors(bool $suppress = true): bool
    {
        $previous = $this->suppress;
        $this->suppress = $suppress;
        return $previous;
    }

    public function insert(string $table, array $data, mixed $format = null): int|false
    {
        $this->insertSuppressed = $this->suppress;
        if ($this->failInsert) {
            $this->last_error = 'Duplicate entry';
            return false;
        }
        $this->inserts[] = ['table' => $table, 'data' => $data];
        $this->insert_id = $this->nextId++;
        return 1;
    }

    /** The answer to a lock statement when $grantLocks is set, else null. */
    private function lockAnswer(string $sql): ?string
    {
        if (!$this->grantLocks || !preg_match("/SELECT (GET|RELEASE)_LOCK\\('([^']*)'/", $sql, $m)) {
            return null;
        }
        $this->locks[] = strtolower($m[1]) . ':' . $m[2];
        return '1';
    }

    public function query(string $sql): int|bool
    {
        $this->queries[] = $sql;
        if ($this->lockAnswer($sql) !== null) {
            return 1;
        }
        $done = $this->onQuery ? ($this->onQuery)($sql) : null;
        if ($done !== null) {
            return $done;
        }
        if ($this->failInsert && str_starts_with($sql, 'INSERT')) {
            $this->last_error = 'Duplicate entry';
            return false;
        }
        // A multi-row notice INSERT: also record each row as insert() would,
        // and answer with the rows written without consuming $results.
        if (str_starts_with($sql, 'INSERT INTO ' . $this->prefix . 'cdcf_notifications ')
            && preg_match_all("/\\((\\d+),'((?:[^'\\\\]|\\\\.)*)',(\\d+),'((?:[^'\\\\]|\\\\.)*)','([^']*)'\\)/", $sql, $m, PREG_SET_ORDER)) {
            foreach ($m as $row) {
                $this->inserts[] = ['table' => $this->prefix . 'cdcf_notifications', 'data' => [
                    'user_id'    => (int) $row[1],
                    'kind'       => stripslashes($row[2]),
                    'post_id'    => (int) $row[3],
                    'data'       => stripslashes($row[4]),
                    'created_at' => $row[5],
                ]];
            }
            return count($m);
        }
        return array_shift($this->results) ?? 1;
    }

    public function get_results(string $sql, string $output = 'OBJECT'): array
    {
        $this->queries[] = $sql;
        return array_shift($this->results) ?? [];
    }

    public function get_row(string $sql, string $output = 'OBJECT'): ?array
    {
        $this->queries[] = $sql;
        return array_shift($this->results);
    }

    public function get_col(string $sql): array
    {
        $this->queries[] = $sql;
        // Like wpdb, which clears the last error before every query.
        $this->last_error = '';
        if ($this->failGetCol) {
            $this->last_error = 'Lost connection to MySQL server';
            return [];
        }
        return array_shift($this->results) ?? [];
    }

    public function get_var(string $sql): mixed
    {
        $this->queries[] = $sql;
        $lock = $this->lockAnswer($sql);
        if ($lock !== null) {
            return $lock;
        }
        return array_shift($this->results);
    }
}
