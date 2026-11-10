<?php
declare(strict_types=1);

namespace App\Core;

use PDO;
use PDOException;
use PDOStatement;

/**
 * Small PDO wrapper. Real prepared statements (no emulation), UTC session time zone, and rows returned with
 * proper types: integers as int, DATETIME columns as ISO 8601 UTC strings ("2026-11-10T09:00:00Z") so browsers
 * parse them the same way everywhere, DATE columns as "YYYY-MM-DD".
 */
final class Db
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (self::$pdo === null) {
            $c = Config::get('db');
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['host'], $c['port'], $c['name']);
            self::$pdo = new PDO($dsn, $c['user'], $c['password'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::ATTR_STRINGIFY_FETCHES => false,
                PDO::ATTR_TIMEOUT => 5,
            ]);
            // Store and compare every DATETIME in UTC, whatever time zone the MySQL server itself runs in.
            self::$pdo->exec("SET time_zone = '+00:00'");
        }
        return self::$pdo;
    }

    public static function isConnected(): bool
    {
        return self::$pdo !== null;
    }

    public static function disconnect(): void
    {
        self::$pdo = null;
    }

    /** Expands array parameters for IN (?) clauses: ['a', [1,2]] -> placeholders ?, ?, ?. */
    private static function expand(string $sql, array $params): array
    {
        if (!$params || !array_filter($params, 'is_array')) {
            return [$sql, array_values($params)];
        }
        $flat = [];
        $i = 0;
        $sql = preg_replace_callback('/\?/', static function () use (&$i, $params, &$flat) {
            $value = $params[$i++] ?? null;
            if (is_array($value)) {
                if (!$value) {
                    return 'NULL'; // IN (NULL) matches nothing
                }
                array_push($flat, ...array_values($value));
                return implode(', ', array_fill(0, count($value), '?'));
            }
            $flat[] = $value;
            return '?';
        }, $sql);
        return [$sql, $flat];
    }

    public static function run(string $sql, array $params = []): PDOStatement
    {
        [$sql, $params] = self::expand($sql, $params);
        $stmt = self::pdo()->prepare($sql);
        foreach ($params as $n => $value) {
            $type = match (true) {
                is_int($value) => PDO::PARAM_INT,
                is_bool($value) => PDO::PARAM_INT,
                $value === null => PDO::PARAM_NULL,
                default => PDO::PARAM_STR,
            };
            $stmt->bindValue($n + 1, is_bool($value) ? (int) $value : $value, $type);
        }
        $stmt->execute();
        return $stmt;
    }

    /** SELECT returning all rows. */
    public static function all(string $sql, array $params = []): array
    {
        $stmt = self::run($sql, $params);
        $rows = $stmt->fetchAll();
        if (!$rows) {
            return [];
        }
        $datetimeCols = [];
        for ($i = 0, $n = $stmt->columnCount(); $i < $n; $i++) {
            $meta = $stmt->getColumnMeta($i);
            if ($meta && in_array($meta['native_type'] ?? '', ['DATETIME', 'TIMESTAMP'], true)) {
                $datetimeCols[] = $meta['name'];
            }
        }
        if ($datetimeCols) {
            foreach ($rows as &$row) {
                foreach ($datetimeCols as $col) {
                    if (isset($row[$col]) && is_string($row[$col])) {
                        $row[$col] = str_replace(' ', 'T', $row[$col]) . 'Z';
                    }
                }
            }
            unset($row);
        }
        return $rows;
    }

    public static function one(string $sql, array $params = []): ?array
    {
        return self::all($sql, $params)[0] ?? null;
    }

    /** First column of the first row. */
    public static function value(string $sql, array $params = []): mixed
    {
        $row = self::run($sql, $params)->fetch(PDO::FETCH_NUM);
        return $row ? $row[0] : null;
    }

    /** INSERT/UPDATE/DELETE: returns affected rows. */
    public static function exec(string $sql, array $params = []): int
    {
        return self::run($sql, $params)->rowCount();
    }

    public static function insert(string $sql, array $params = []): int
    {
        self::run($sql, $params);
        return (int) self::pdo()->lastInsertId();
    }

    public static function transaction(callable $fn): mixed
    {
        $pdo = self::pdo();
        $pdo->beginTransaction();
        try {
            $result = $fn();
            $pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    /** MySQL error code (1062 duplicate, 1054 unknown column, ...) from an exception. */
    public static function errorCode(\Throwable $e): int
    {
        if ($e instanceof PDOException && isset($e->errorInfo[1])) {
            return (int) $e->errorInfo[1];
        }
        return 0;
    }

    public static function isDuplicate(\Throwable $e): bool
    {
        return self::errorCode($e) === 1062;
    }

    /** True when the database server can't be reached (as opposed to a bad query). */
    public static function isConnectionError(\Throwable $e): bool
    {
        if (!$e instanceof PDOException) {
            return false;
        }
        $code = self::errorCode($e) ?: (int) $e->getCode();
        // 2002 can't connect, 2003 refused, 2005 unknown host, 2006 gone away, 2013 lost, 1045 access denied, 1049 unknown database
        return in_array($code, [2002, 2003, 2005, 2006, 2013, 1045, 1049], true);
    }

    /** JSON columns come back as strings; decode them. */
    public static function json(mixed $value, mixed $fallback = null): mixed
    {
        if ($value === null) {
            return $fallback;
        }
        if (!is_string($value)) {
            return $value;
        }
        $decoded = json_decode($value, true);
        return json_last_error() === JSON_ERROR_NONE ? $decoded : $fallback;
    }
}
