<?php

/**
 * -------------------------------------------------------------------------
 * GLPI Playground
 * Copyright (C) 2026 by the TICGAL Team.
 * https://www.tic.gal
 * -------------------------------------------------------------------------
 * LICENSE
 * This file is part of GLPI Playground.
 * GLPI Playground is free software; you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation; either version 3 of the License, or
 * (at your option) any later version.
 * GLPI Playground is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 * You should have received a copy of the GNU Affero General Public License
 * along with GLPI Playground. If not, see <http://www.gnu.org/licenses/>.
 * -------------------------------------------------------------------------
 * @package   glpi-playground
 * @author    the TICGAL team
 * @copyright Copyright (c) 2026 TICGAL team
 * @license   AGPL License 3.0 or (at your option) any later version
 *            http://www.gnu.org/licenses/agpl-3.0-standalone.html
 * @link      https://www.tic.gal
 * @since     2026
 * -------------------------------------------------------------------------
 */

/**
 * mysqli-compatible facade over WordPress' "MySQL on SQLite" driver.
 *
 * GLPI only talks to the database through DBmysql/DBmysqlIterator, which use a small part of the
 * mysqli API. The build step aliases the mysqli class names to these classes in those few files, so
 * the rest of GLPI (and its plugins) runs unmodified.
 *
 * NOT FOR PRODUCTION: throwaway demo and test instances only.
 */

require_once __DIR__ . '/mysql-on-sqlite/src/load.php';

final class PlaygroundMysqli
{
    public int $errno = 0;
    public string $error = '';
    public int $connect_errno = 0;
    public ?string $connect_error = null;
    public int|string $affected_rows = 0;
    public int $insert_id = 0;
    public int $warning_count = 0;
    public string $server_info = '8.0.38-playground';
    public int $server_version = 80038;
    public string $host_info = 'SQLite (GLPI Playground)';

    private static ?WP_MySQL_On_SQLite $driver = null;

    public static function driver(): WP_MySQL_On_SQLite
    {
        if (self::$driver === null) {
            $path = getenv('PLAYGROUND_DB') ?: dirname(__DIR__) . '/files/playground.sqlite';
            self::$driver = new WP_MySQL_On_SQLite(
                'mysql-on-sqlite:path=' . $path . ';dbname=glpi',
                null,
                null,
                [
                    'mysql_version'       => 80038,
                    // WAL needs shared memory, which the WebAssembly filesystem does not provide.
                    'sqlite_journal_mode' => 'MEMORY',
                    'sqlite_synchronous'  => 'OFF',
                ]
            );
            PlaygroundFunctions::register(self::$driver->get_sqlite_pdo());
        }
        return self::$driver;
    }

    public function options(int $option, mixed $value): bool
    {
        return true;
    }

    public function ssl_set(mixed ...$args): bool
    {
        return true;
    }

    public function set_charset(string $charset): bool
    {
        return true;
    }

    public function select_db(string $name): bool
    {
        return true;
    }

    public function real_connect(mixed ...$args): bool
    {
        try {
            self::driver();
            return true;
        } catch (Throwable $e) {
            $this->connect_errno = 2002;
            $this->connect_error = $e->getMessage();
            return false;
        }
    }

    /** The installer of GLPI 11.0.0 to 11.0.6 uses this one. */
    public function connect(mixed ...$args): bool
    {
        return $this->real_connect(...$args);
    }

    public function close(): bool
    {
        return true;
    }

    public function real_escape_string(string $value): string
    {
        return strtr($value, [
            "\\" => "\\\\", "\0" => "\\0", "\n" => "\\n", "\r" => "\\r",
            "'"  => "\\'", '"' => '\\"', "\x1a" => "\\Z",
        ]);
    }

    public function query(string $sql): PlaygroundMysqliResult|bool
    {
        $this->errno = 0;
        $this->error = '';

        // Session settings that have no SQLite counterpart.
        if (preg_match('/^\s*(SET\s+(NAMES|SESSION\s+(time_zone|sql_mode\s*=\s*\())|CREATE\s+DATABASE)/i', $sql)) {
            return true;
        }

        $log = getenv('PLAYGROUND_SQL_LOG');
        $start = microtime(true);
        try {
            $statement = self::driver()->query(PlaygroundFunctions::rewrite($sql));
            if ($statement->columnCount() > 0) {
                $result = new PlaygroundMysqliResult($statement);
                $this->affected_rows = $result->num_rows;
                return $result;
            }
            $this->affected_rows = $statement->rowCount();
            if (preg_match('/^\s*(INSERT|REPLACE)/i', $sql)) {
                $this->insert_id = (int) self::driver()->lastInsertId();
            }
            return true;
        } catch (Throwable $e) {
            $info = $e instanceof PDOException ? $e->errorInfo : null;
            $this->errno = (int) ($info[1] ?? 0) ?: 1105;
            $this->error = $e->getMessage();
            $this->affected_rows = -1;
            if ($log) {
                file_put_contents($log, json_encode(['error' => $this->error, 'sql' => $sql]) . "\n", FILE_APPEND);
            }
            return false;
        } finally {
            if ($log) {
                file_put_contents($log . '.time', round((microtime(true) - $start) * 1000, 2) . "\t" . substr(strtr($sql, "\n", ' '), 0, 300) . "\n", FILE_APPEND);
            }
        }
    }

    public function prepare(string $sql): PlaygroundMysqliStmt|false
    {
        return new PlaygroundMysqliStmt($this, $sql);
    }

    public function begin_transaction(): bool
    {
        return $this->query('START TRANSACTION') !== false;
    }

    public function commit(): bool
    {
        return $this->query('COMMIT') !== false;
    }

    public function rollback(): bool
    {
        return $this->query('ROLLBACK') !== false;
    }

    public function savepoint(string $name): bool
    {
        return $this->query("SAVEPOINT `$name`") !== false;
    }

    public function release_savepoint(string $name): bool
    {
        return $this->query("RELEASE SAVEPOINT `$name`") !== false;
    }
}

final class PlaygroundMysqliStmt
{
    public int $errno = 0;
    public string $error = '';
    public int $param_count;
    public int|string $affected_rows = 0;
    public int $insert_id = 0;

    /** @var string[] SQL chunks found between the placeholders */
    private array $chunks = [];
    private string $types = '';
    private array $params = [];
    private PlaygroundMysqliResult|false $result = false;

    public function __construct(private PlaygroundMysqli $dbh, string $sql)
    {
        // Split on `?`, ignoring the ones inside strings, quoted identifiers and comments.
        preg_match_all(
            '/\'(?:[^\'\\\\]|\\\\.|\'\')*+\'|"(?:[^"\\\\]|\\\\.|"")*+"|`[^`]*+`|\/\*.*?\*\/|[^\'"`?\/]++|\?|\//s',
            $sql,
            $matches
        );
        $chunk = '';
        foreach ($matches[0] as $token) {
            if ($token === '?') {
                $this->chunks[] = $chunk;
                $chunk = '';
            } else {
                $chunk .= $token;
            }
        }
        $this->chunks[] = $chunk;
        $this->param_count = count($this->chunks) - 1;
    }

    public function bind_param(string $types, mixed &...$params): bool
    {
        $this->types = $types;
        $this->params = $params;
        return true;
    }

    public function execute(?array $params = null): bool
    {
        $values = $params !== null ? array_values($params) : $this->params;
        $sql = $this->chunks[0];
        for ($i = 0; $i < $this->param_count; $i++) {
            $sql .= $this->literal($values[$i] ?? null, $this->types[$i] ?? 's') . $this->chunks[$i + 1];
        }
        $result = $this->dbh->query($sql);
        $this->errno = $this->dbh->errno;
        $this->error = $this->dbh->error;
        $this->affected_rows = $this->dbh->affected_rows;
        $this->insert_id = $this->dbh->insert_id;
        $this->result = $result instanceof PlaygroundMysqliResult ? $result : false;
        return $result !== false;
    }

    private function literal(mixed $value, string $type): string
    {
        return match (true) {
            $value === null                  => 'NULL',
            is_bool($value)                  => (string) (int) $value,
            is_int($value)                   => (string) $value,
            is_float($value)                 => json_encode($value),
            $type === 'i'                    => (string) (int) $value,
            $type === 'd'                    => json_encode((float) $value),
            default                          => "'" . $this->dbh->real_escape_string((string) $value) . "'",
        };
    }

    public function get_result(): PlaygroundMysqliResult|false
    {
        return $this->result;
    }

    public function close(): bool
    {
        return true;
    }
}

final class PlaygroundMysqliResult implements IteratorAggregate
{
    public int $num_rows;
    public int $field_count;

    /** @var list<list<mixed>> */
    private array $rows;
    private array $names = [];
    private array $fields = [];
    private int $position = 0;

    public function __construct(PDOStatement $statement)
    {
        $this->field_count = $statement->columnCount();
        for ($i = 0; $i < $this->field_count; $i++) {
            $meta = $statement->getColumnMeta($i) ?: [];
            $this->names[] = (string) ($meta['name'] ?? $i);
            $this->fields[] = (object) [
                'name'     => (string) ($meta['name'] ?? $i),
                'orgname'  => (string) ($meta['mysqli:orgname'] ?? $meta['name'] ?? $i),
                'table'    => (string) ($meta['table'] ?? ''),
                'orgtable' => (string) ($meta['mysqli:orgtable'] ?? $meta['table'] ?? ''),
                'type'     => (int) ($meta['mysqli:type'] ?? 253),
                'flags'    => (int) ($meta['mysqli:flags'] ?? 0),
                'length'   => (int) ($meta['len'] ?? 0),
            ];
        }
        $this->rows = $statement->fetchAll(PDO::FETCH_NUM);
        $this->num_rows = count($this->rows);
    }

    public function fetch_row(): ?array
    {
        return $this->rows[$this->position++] ?? null;
    }

    public function fetch_assoc(): ?array
    {
        $row = $this->fetch_row();
        return $row === null ? null : array_combine($this->names, $row);
    }

    public function fetch_array(int $mode = MYSQLI_BOTH): ?array
    {
        $row = $this->fetch_row();
        return match (true) {
            $row === null            => null,
            $mode === MYSQLI_NUM     => $row,
            $mode === MYSQLI_ASSOC   => array_combine($this->names, $row),
            default                  => $row + array_combine($this->names, $row),
        };
    }

    public function fetch_all(int $mode = MYSQLI_NUM): array
    {
        $rows = [];
        while (($row = $this->fetch_array($mode)) !== null) {
            $rows[] = $row;
        }
        return $rows;
    }

    public function fetch_object(): ?object
    {
        $row = $this->fetch_assoc();
        return $row === null ? null : (object) $row;
    }

    public function fetch_fields(): array
    {
        return $this->fields;
    }

    public function data_seek(int $offset): bool
    {
        if ($offset < 0 || $offset >= $this->num_rows) {
            return false;
        }
        $this->position = $offset;
        return true;
    }

    public function free(): void
    {
        $this->rows = [];
    }

    public function getIterator(): Iterator
    {
        while (($row = $this->fetch_assoc()) !== null) {
            yield $row;
        }
    }
}

/** MySQL functions used by GLPI that the driver does not provide. */
final class PlaygroundFunctions
{
    public static function register(PDO $pdo): void
    {
        $add = $pdo instanceof \Pdo\Sqlite
            ? $pdo->createFunction(...)
            : $pdo->sqliteCreateFunction(...);
        $aggregate = $pdo instanceof \Pdo\Sqlite
            ? $pdo->createAggregate(...)
            : $pdo->sqliteCreateAggregate(...);

        $collation = $pdo instanceof \Pdo\Sqlite
            ? $pdo->createCollation(...)
            : $pdo->sqliteCreateCollation(...);
        $collation('utf8mb4_bin', strcmp(...));
        $collation('utf8_bin', strcmp(...));
        foreach (['utf8mb4_unicode_ci', 'utf8mb4_general_ci', 'utf8_unicode_ci', 'utf8_general_ci'] as $name) {
            $collation($name, static fn($a, $b) => strcmp(mb_strtolower($a), mb_strtolower($b)));
        }

        $add('CONVERT_TZ', static function ($date, $from, $to) {
            try {
                return (new DateTime((string) $date, new DateTimeZone($from)))
                    ->setTimezone(new DateTimeZone($to))->format('Y-m-d H:i:s');
            } catch (Throwable) {
                return null;
            }
        }, 3);
        $add('PLAYGROUND_TIMESTAMPDIFF', static function ($unit, $from, $to) {
            if ($from === null || $to === null) {
                return null;
            }
            $utc = new DateTimeZone('UTC');
            [$from, $to] = [new DateTimeImmutable((string) $from, $utc), new DateTimeImmutable((string) $to, $utc)];
            $seconds = $to->getTimestamp() - $from->getTimestamp();
            $interval = $from->diff($to);
            $months = ($interval->y * 12 + $interval->m) * ($interval->invert ? -1 : 1);
            return match (strtoupper($unit)) {
                'SECOND'  => $seconds,
                'MINUTE'  => intdiv($seconds, 60),
                'HOUR'    => intdiv($seconds, 3600),
                'DAY'     => intdiv($seconds, 86400),
                'WEEK'    => intdiv($seconds, 604800),
                'MONTH'   => $months,
                'QUARTER' => intdiv($months, 3),
                'YEAR'    => intdiv($months, 12),
                default   => null,
            };
        }, 3);
        $add('LPAD', static fn($s, $n, $p) => $s === null ? null : self::pad((string) $s, (int) $n, (string) $p, STR_PAD_LEFT), 3);
        $add('RPAD', static fn($s, $n, $p) => $s === null ? null : self::pad((string) $s, (int) $n, (string) $p, STR_PAD_RIGHT), 3);
        $add('FIND_IN_SET', static function ($needle, $set) {
            $index = $set === null ? false : array_search((string) $needle, explode(',', $set), true);
            return $index === false ? 0 : $index + 1;
        }, 2);
        $add('SUBSTRING_INDEX', static function ($s, $delimiter, $count) {
            if ($s === null) {
                return null;
            }
            $parts = explode($delimiter, $s);
            return implode($delimiter, $count >= 0 ? array_slice($parts, 0, $count) : array_slice($parts, $count));
        }, 3);
        $add('JSON_UNQUOTE', static function ($value) {
            if (!is_string($value) || !str_starts_with($value, '"')) {
                return $value;
            }
            return json_decode($value) ?? $value;
        }, 1);
        $add('BIT_COUNT', static fn($n) => $n === null ? null : substr_count(decbin((int) $n), '1'), 1);
        $add('INET6_ATON', static fn($ip) => $ip === null ? null : (@inet_pton($ip) ?: null), 1);
        $add('CURTIME', static fn() => gmdate('H:i:s'), 0);
        $add('SYSDATE', static fn() => gmdate('Y-m-d H:i:s'), 0);
        $add('TIME_TO_SEC', static function ($time) {
            if (!preg_match('/^(-?)(\d+):(\d+)(?::(\d+))?/', (string) $time, $m)) {
                return null;
            }
            return ($m[1] === '-' ? -1 : 1) * ($m[2] * 3600 + $m[3] * 60 + (int) ($m[4] ?? 0));
        }, 1);
        $add('SEC_TO_TIME', static fn($s) => $s === null ? null : sprintf('%s%02d:%02d:%02d', $s < 0 ? '-' : '', intdiv(abs($s), 3600), intdiv(abs($s), 60) % 60, abs($s) % 60), 1);
        $add('QUARTER', static fn($d) => $d === null ? null : intdiv((int) date('n', strtotime($d)) + 2, 3), 1);
        $add('PLAYGROUND_TIMEDIFF', static function ($to, $from) {
            $seconds = [];
            foreach ([$to, $from] as $value) {
                if ($value === null) {
                    return null;
                }
                $seconds[] = preg_match('/^(-?)(\d+):(\d+)(?::(\d+))?/', (string) $value, $m)
                    ? ($m[1] === '-' ? -1 : 1) * ($m[2] * 3600 + $m[3] * 60 + (int) ($m[4] ?? 0))
                    : strtotime("$value UTC");
            }
            $difference = $seconds[0] - $seconds[1];
            $time = abs($difference);
            return sprintf('%s%02d:%02d:%02d', $difference < 0 ? '-' : '', intdiv($time, 3600), intdiv($time, 60) % 60, $time % 60);
        }, 2);
        // The driver leaves some formats to SQLite, where they mean something else: %s is the UNIX time there.
        $add('PLAYGROUND_DATE_FORMAT', static function ($date, $format) {
            $time = $date === null || $format === null ? false : strtotime("$date UTC");
            if ($time === false) {
                return null;
            }
            $formats = [
                'a' => 'D', 'b' => 'M', 'c' => 'n', 'D' => 'jS', 'd' => 'd', 'e' => 'j', 'f' => 'u', 'H' => 'H', 'h' => 'h', 'I' => 'h',
                'i' => 'i', 'k' => 'G', 'l' => 'g', 'M' => 'F', 'm' => 'm', 'p' => 'A', 'r' => 'h:i:s A', 'S' => 's', 's' => 's',
                'T' => 'H:i:s', 'v' => 'W', 'W' => 'l', 'w' => 'w', 'x' => 'o', 'Y' => 'Y', 'y' => 'y',
            ];
            return preg_replace_callback('/%(.)/s', static fn($m) => match (true) {
                $m[1] === 'j'            => sprintf('%03d', gmdate('z', $time) + 1),
                isset($formats[$m[1]])   => gmdate($formats[$m[1]], $time),
                default                  => $m[1],
            }, $format);
        }, 2);
        $add('JSON_CONTAINS', static function ($target, $candidate, $path = '$') {
            $target = $target === null ? null : json_decode((string) $target, true);
            $candidate = $candidate === null ? null : json_decode((string) $candidate, true);
            if ($target === null || $path === null) {
                return null;
            }
            preg_match_all('/\.(?:"([^"]+)"|(\w+))|\[(\d+)\]/', (string) $path, $steps, PREG_SET_ORDER | PREG_UNMATCHED_AS_NULL);
            foreach ($steps as [, $quoted, $name, $index]) {
                $key = $quoted ?? $name ?? $index;
                if (!is_array($target) || !array_key_exists($key, $target)) {
                    return null;
                }
                $target = $target[$key];
            }
            return (int) self::jsonContains($target, $candidate);
        });
        $add('SHA1', static fn($s) => $s === null ? null : sha1((string) $s), 1);
        $add('LAST_DAY', static fn($d) => $d === null ? null : date('Y-m-t', strtotime($d)), 1);
        // Number of searched words found: enough for GLPI, that only filters and sorts on the score.
        $add('PLAYGROUND_MATCH', static function ($search, ...$columns) {
            $text = mb_strtolower(implode(' ', array_filter($columns, 'is_string')));
            $score = 0;
            preg_match_all('/([+-]?)\(?([\p{L}\p{N}_]+)/u', mb_strtolower((string) $search), $words, PREG_SET_ORDER);
            foreach ($words as [, $operator, $word]) {
                $count = substr_count($text, $word);
                if (($operator === '+' && $count === 0) || ($operator === '-' && $count > 0)) {
                    return 0;
                }
                $score += $operator === '-' ? 0 : $count;
            }
            return $score;
        });

        $aggregate(
            'PLAYGROUND_GROUP_CONCAT',
            static function ($context, $row, $value, $separator) {
                if ($value !== null) {
                    // MySQL compares strings case-insensitively with GLPI's collation.
                    $context['values'][mb_strtolower((string) $value)] ??= (string) $value;
                    $context['separator'] = $separator;
                }
                return $context;
            },
            static fn($context) => $context === null ? null : implode($context['separator'], $context['values']),
            2
        );

        // SQLite may be built without the JSON aggregates under their MySQL names.
        $aggregate(
            'JSON_ARRAYAGG',
            static function ($context, $row, $value) {
                $context[] = $value;
                return $context;
            },
            static fn($context) => $context === null ? null : json_encode($context),
            1
        );
        $aggregate(
            'JSON_OBJECTAGG',
            static function ($context, $row, $key, $value) {
                $context[$key] = $value;
                return $context;
            },
            static fn($context) => $context === null ? null : json_encode((object) $context),
            2
        );
    }

    private static function jsonContains(mixed $target, mixed $candidate): bool
    {
        if (!is_array($target)) {
            return is_numeric($target) && !is_string($target) && !is_string($candidate) ? $target == $candidate : $target === $candidate;
        }
        if (array_is_list($target)) {
            // An array contains a value when one of its elements does, and an array when it contains all of its values.
            foreach (is_array($candidate) && array_is_list($candidate) ? $candidate : [$candidate] as $value) {
                if (!array_any($target, static fn($element) => self::jsonContains($element, $value))) {
                    return false;
                }
            }
            return true;
        }
        return is_array($candidate) && array_all(
            $candidate,
            static fn($value, $key) => array_key_exists($key, $target) && self::jsonContains($target[$key], $value)
        );
    }

    private static function pad(string $value, int $length, string $pad, int $side): string
    {
        return mb_strlen($value) >= $length ? mb_substr($value, 0, $length) : str_pad($value, $length, $pad, $side);
    }

    /**
     * SQLite does not accept parentheses around the operands of a UNION:
     * `(SELECT 1) UNION (SELECT 2)` => `SELECT * FROM (SELECT 1) AS u1 UNION SELECT * FROM (SELECT 2) AS u2`
     */
    private static function unwrapUnions(string $sql): string
    {
        preg_match_all(
            '/\'(?:[^\'\\\\]|\\\\.|\'\')*+\'|"(?:[^"\\\\]|\\\\.|"")*+"|`[^`]*+`|\w++|\s++|./su',
            $sql,
            $matches
        );
        $tokens = $matches[0];
        // Position of the next (or previous) token that is not a space, in upper case.
        $near = static function (int $i, int $step) use ($tokens): array {
            do {
                $i += $step;
            } while (isset($tokens[$i]) && trim($tokens[$i]) === '');
            return [$i, strtoupper($tokens[$i] ?? '')];
        };

        $open = [];
        $count = 0;
        foreach ($tokens as $i => $token) {
            if ($token === '(') {
                $open[] = $i;
            } elseif ($token === ')' && $open !== []) {
                $start = array_pop($open);
                if (!in_array($near($start, 1)[1], ['SELECT', '('], true)) {
                    continue;
                }
                [$position, $before] = $near($start, -1);
                if ($before === 'ALL' || $before === 'DISTINCT') {
                    $before = $near($position, -1)[1];
                }
                if ($before === 'UNION' || $near($i, 1)[1] === 'UNION') {
                    $tokens[$start] = 'SELECT * FROM (';
                    $tokens[$i] = ') AS `playground_union_' . ++$count . '`';
                }
            }
        }
        return implode('', $tokens);
    }

    /** MySQL finds the columns of a key whatever their case, as in "`id` int, PRIMARY KEY (`ID`)". The driver does not. */
    private static function matchKeyColumns(string $sql): string
    {
        $text = '\'(?:[^\'\\\\]|\\\\.|\'\')*+\'(*SKIP)(*F)|';
        preg_match_all("/{$text}[(,]\s*`(\w+)`\s+[a-z]/is", $sql, $found);
        $columns = array_filter($found[1]);
        $columns = array_combine(array_map('strtolower', $columns), $columns);
        return preg_replace_callback(
            "/{$text}\bKEY\b[^(),]*\((?:[^()]|\(\d+\))*\)/is",
            static fn(array $key) => substr($key[0], 0, strpos($key[0], '('))
                . preg_replace_callback('/`(\w+)`/', static fn(array $name) => '`' . ($columns[strtolower($name[1])] ?? $name[1]) . '`', strstr($key[0], '(')),
            $sql
        );
    }

    /** `MATCH(a, b) AGAINST('text' IN BOOLEAN MODE)` => `PLAYGROUND_MATCH('text', a, b)` */
    public static function rewrite(string $sql): string
    {
        if (preg_match('/^\s*CREATE\s+(TEMPORARY\s+)?TABLE\b/i', $sql)) {
            $sql = self::matchKeyColumns($sql);
        }
        if (str_contains($sql, '@@GLOBAL.`innodb_page_size`')) {
            return 'SELECT 16384 AS `innodb_page_size`';
        }
        if (str_contains($sql, '`information_schema`.')) {
            // The driver does not resolve `information_schema`.`columns`.`name`: use the table name as an alias.
            $sql = preg_replace('/`information_schema`\.(`\w+`)\.(`\w+`)/', '$1.$2', $sql);
            $sql = preg_replace('/\b(FROM|JOIN)\s+`information_schema`\.(`\w+`)(?!\s*(?:AS\b|`))/i', '$1 `information_schema`.$2 AS $2', $sql);
        }
        if (stripos($sql, 'TIMESTAMPDIFF') !== false) {
            $sql = preg_replace('/\bTIMESTAMPDIFF\s*\(\s*(\w+)\s*,/i', "PLAYGROUND_TIMESTAMPDIFF('$1',", $sql);
        }
        if (stripos($sql, 'ADDDATE') !== false) {
            // GLPI 10. Not inside of a text.
            $sql = preg_replace('/\'(?:[^\'\\\\]|\\\\.|\'\')*+\'(*SKIP)(*F)|\bADDDATE(?=\s*\()/is', 'DATE_ADD', $sql);
        }
        if (preg_match('/TIMEDIFF|DATE_FORMAT/i', $sql)) {
            // Not inside of a text.
            $sql = preg_replace('/\'(?:[^\'\\\\]|\\\\.|\'\')*+\'(*SKIP)(*F)|\b(TIMEDIFF|DATE_FORMAT)(?=\s*\()/is', 'PLAYGROUND_$1', $sql);
        }
        // GLPI quotes every searched value. MySQL compares a count with '1' as numbers, SQLite does not.
        if (str_contains($sql, 'HAVING')) {
            $sql = preg_replace("/(`ITEM_\w+`)\s*(<=|>=|<(?!>)|(?<!<)>)\s*'?(-?\d+(?:\.\d+)?)\b'?/", '($1 + 0) $2 $3', $sql);
            $sql = preg_replace("/(`ITEM_\w+`)\s*=\s*'(\d+)'/", "$1 IN ($2, '$2')", $sql);
            $sql = preg_replace("/(`ITEM_\w+`)\s*<>\s*'(\d+)'/", "$1 NOT IN ($2, '$2')", $sql);
        }
        if (stripos($sql, 'UNION') !== false) {
            $sql = self::unwrapUnions($sql);
        }
        if (stripos($sql, 'AGAINST') === false) {
            return $sql;
        }
        return preg_replace(
            '/\bMATCH\s*\(([^)]*)\)\s*AGAINST\s*\(\s*(\'(?:[^\'\\\\]|\\\\.|\'\')*\'|\?)[^)]*\)/is',
            'PLAYGROUND_MATCH($2, $1)',
            $sql
        );
    }
}

// PHP for browsers is built without mysqli: declare the parts GLPI and its plugins refer to.
if (!extension_loaded('mysqli')) {
    foreach (
        [
            'MYSQLI_ASSOC'                  => 1,
            'MYSQLI_NUM'                    => 2,
            'MYSQLI_BOTH'                   => 3,
            'MYSQLI_REPORT_OFF'             => 0,
            'MYSQLI_REPORT_ERROR'           => 1,
            'MYSQLI_REPORT_STRICT'          => 2,
            'MYSQLI_OPT_CONNECT_TIMEOUT'    => 0,
            'MYSQLI_OPT_INT_AND_FLOAT_NATIVE' => 201,
            'MYSQLI_CLIENT_SSL'             => 2048,
            'MYSQLI_NOT_NULL_FLAG'          => 1,
            'MYSQLI_PRI_KEY_FLAG'           => 2,
        ] as $constant => $value
    ) {
        define($constant, $value);
    }
    function mysqli_report(int $flags): bool
    {
        return true;
    }
    class_alias(PlaygroundMysqli::class, 'mysqli');
    class_alias(PlaygroundMysqliResult::class, 'mysqli_result');
    class_alias(PlaygroundMysqliStmt::class, 'mysqli_stmt');
}

// Plugins call it with what $DB->prepare() returns. PHP only allows to declare it when it is in disable_functions (PHP_INI).
if (!function_exists('mysqli_stmt_close')) {
    function mysqli_stmt_close(PlaygroundMysqliStmt $statement): bool
    {
        return $statement->close();
    }
}
