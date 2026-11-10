<?php
declare(strict_types=1);

namespace App\Core;

use PDO;

/**
 * Applies database/migrations/*.sql in order (tracked in schema_migrations) and syncs the built-in games,
 * questions and conversation starters from database/seeds/content.json.
 *
 * Runs from `php bin/migrate.php`, and automatically on the first request after an update (AUTO_MIGRATE=true).
 */
final class Migrator
{
    /** MySQL errors meaning "this change is already there" — a migration that stopped halfway can be re-run. */
    private const ALREADY_DONE = [1050, 1060, 1061, 1068, 1826]; // table exists, dup column, dup key, multiple PK, dup FK

    private static function migrationsDir(): string
    {
        return APP_ROOT . '/database/migrations';
    }

    private static function stampFile(): string
    {
        return APP_ROOT . '/storage/cache/schema.version';
    }

    public static function latest(): string
    {
        $files = glob(self::migrationsDir() . '/*.sql') ?: [];
        sort($files);
        $content = APP_ROOT . '/database/seeds/content.json';
        // The stamp changes when a migration is added or the built-in content is edited.
        return basename((string) end($files)) . '|' . (is_file($content) ? filemtime($content) : 0);
    }

    /** Cheap check used on every request: is the database up to date with this code? */
    public static function isCurrent(): bool
    {
        $stamp = @file_get_contents(self::stampFile());
        return $stamp !== false && trim($stamp) === self::latest();
    }

    public static function splitStatements(string $sql): array
    {
        $lines = array_filter(explode("\n", $sql), static fn ($l) => !str_starts_with(ltrim($l), '--'));
        $parts = preg_split('/;\s*(?:\n|$)/', implode("\n", $lines)) ?: [];
        return array_values(array_filter(array_map('trim', $parts), static fn ($s) => $s !== ''));
    }

    private static function assertSafeName(string $name): void
    {
        if (!preg_match('/^[A-Za-z0-9_]+$/', $name)) {
            throw new \RuntimeException("Unsafe database name: $name");
        }
    }

    /** Connect to the server (not the database) and create the database if needed. */
    private static function ensureDatabase(bool $reset, callable $log): void
    {
        $c = Config::get('db');
        self::assertSafeName($c['name']);
        $pdo = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $c['host'], $c['port']), $c['user'], $c['password'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_TIMEOUT => 5,
        ]);
        if ($reset) {
            if (Config::get('is_prod')) {
                throw new \RuntimeException('Refusing to reset the database in production.');
            }
            $log("Dropping database {$c['name']}...");
            $pdo->exec("DROP DATABASE IF EXISTS `{$c['name']}`");
            @unlink(self::stampFile());
        }
        $pdo->exec("CREATE DATABASE IF NOT EXISTS `{$c['name']}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    }

    public static function migrate(bool $reset = false, ?callable $log = null): void
    {
        $log ??= static function (string $m): void {};
        $lock = fopen(APP_ROOT . '/storage/cache/migrate.lock', 'c');
        if ($lock) {
            flock($lock, LOCK_EX); // two requests arriving together must not migrate twice
        }
        try {
            if (!$reset && self::isCurrent()) {
                return; // another request finished while we waited
            }
            self::ensureDatabase($reset, $log);
            Db::disconnect();
            $pdo = Db::pdo();
            $pdo->exec('CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(100) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
            $done = array_flip($pdo->query('SELECT version FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN));

            $files = glob(self::migrationsDir() . '/*.sql') ?: [];
            sort($files);
            $applied = 0;
            foreach ($files as $file) {
                $version = basename($file);
                if (isset($done[$version])) {
                    continue;
                }
                $log("Applying $version...");
                foreach (self::splitStatements((string) file_get_contents($file)) as $stmt) {
                    try {
                        $pdo->exec($stmt);
                    } catch (\PDOException $e) {
                        if (!in_array(Db::errorCode($e), self::ALREADY_DONE, true)) {
                            throw $e;
                        }
                        $log('  (already applied, skipped)');
                    }
                }
                Db::exec('INSERT INTO schema_migrations (version) VALUES (?)', [$version]);
                $applied++;
            }
            $log($applied ? "Applied $applied migration(s)." : 'Database schema is up to date.');

            $counts = self::seedContent();
            $log("Content ready: {$counts['games']} games, {$counts['questions']} questions, {$counts['starters']} conversation starters.");
            @file_put_contents(self::stampFile(), self::latest());
        } finally {
            if ($lock) {
                flock($lock, LOCK_UN);
                fclose($lock);
            }
        }
    }

    /** Insert or update the built-in games, questions and conversation starters (idempotent). */
    public static function seedContent(): array
    {
        $data = json_decode((string) file_get_contents(APP_ROOT . '/database/seeds/content.json'), true);
        if (!is_array($data)) {
            throw new \RuntimeException('database/seeds/content.json is missing or invalid.');
        }
        Db::transaction(static function () use ($data) {
            $order = 0;
            foreach ($data['games'] as $g) {
                $order += 10;
                Db::exec(
                    'INSERT INTO games (slug, title, category, description, instructions, game_type, is_scored, difficulty, timer_seconds, supports_group, is_active, sort_order)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
                     ON DUPLICATE KEY UPDATE title = VALUES(title), category = VALUES(category), description = VALUES(description),
                       instructions = VALUES(instructions), game_type = VALUES(game_type), is_scored = VALUES(is_scored),
                       difficulty = VALUES(difficulty), timer_seconds = VALUES(timer_seconds), sort_order = VALUES(sort_order)',
                    [$g['slug'], $g['title'], $g['category'], $g['description'], $g['instructions'], $g['game_type'], (int) $g['is_scored'],
                        $g['is_scored'] ? 'mixed' : 'easy', $g['timer_seconds'], $order]
                );
                $gameId = (int) Db::value('SELECT id FROM games WHERE slug = ?', [$g['slug']]);
                $existing = [];
                foreach (Db::all('SELECT id, question_text FROM questions WHERE game_id = ? AND owner_user_id IS NULL', [$gameId]) as $row) {
                    $existing[$row['question_text']] = $row['id'];
                }
                foreach ($g['questions'] as $q) {
                    $values = [
                        isset($q['options']) ? json_encode($q['options'], JSON_UNESCAPED_UNICODE) : null,
                        $q['answer'] ?? null, $q['explanation'] ?? null, $q['difficulty'] ?? 'easy', $q['category'] ?? 'light',
                    ];
                    if (isset($existing[$q['text']])) {
                        Db::exec('UPDATE questions SET answer_options = ?, correct_answer = ?, explanation = ?, difficulty = ?, question_category = ?, is_active = 1 WHERE id = ?',
                            [...$values, $existing[$q['text']]]);
                    } else {
                        Db::exec('INSERT INTO questions (game_id, owner_user_id, question_text, answer_options, correct_answer, explanation, difficulty, question_category)
                                  VALUES (?, NULL, ?, ?, ?, ?, ?, ?)', [$gameId, $q['text'], ...$values]);
                    }
                }
            }
            foreach ($data['starters'] as $kind => $depths) {
                foreach ($depths as $depth => $list) {
                    foreach ($list as $text) {
                        Db::exec('INSERT IGNORE INTO conversation_starters (kind, depth, text) VALUES (?, ?, ?)', [$kind, $depth, $text]);
                    }
                }
            }
        });
        return [
            'games' => (int) Db::value('SELECT COUNT(*) FROM games WHERE is_active = 1'),
            'questions' => (int) Db::value('SELECT COUNT(*) FROM questions WHERE owner_user_id IS NULL AND is_active = 1'),
            'starters' => (int) Db::value('SELECT COUNT(*) FROM conversation_starters WHERE is_active = 1'),
        ];
    }
}
