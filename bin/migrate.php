<?php
declare(strict_types=1);
/**
 * Creates/updates the database schema and loads the built-in games and conversation starters.
 *   php bin/migrate.php          apply new migrations (safe to re-run)
 *   php bin/migrate.php --reset  DROP the database and start again (development only)
 */
if (PHP_SAPI !== 'cli') exit("Run this from the command line.\n");
require dirname(__DIR__) . '/app/bootstrap.php';

use App\Core\Config;
use App\Core\Migrator;

$reset = in_array('--reset', $argv, true);
if ($reset && Config::get('is_prod')) {
    fwrite(STDERR, "Refusing to reset the database in production.\n");
    exit(1);
}
try {
    Migrator::migrate($reset, static fn (string $m) => print("  $m\n"));
    echo "Database \"" . Config::get('db.name') . "\" is up to date.\n";
} catch (Throwable $e) {
    fwrite(STDERR, "Migration failed: " . $e->getMessage() . "\n");
    fwrite(STDERR, "Check DB_HOST, DB_USER, DB_PASSWORD and DB_NAME in .env, and that MySQL is running.\n");
    exit(1);
}
