<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Db;
use App\Core\RateLimiter;
use App\Core\Session;
use App\Models\Misc;

/**
 * Background jobs. Each job remembers when it last ran (table app_state) and runs again once it is due.
 *
 * Two ways to run them:
 *  - Cron (recommended in production): `php bin/cron.php` every 15 minutes (cPanel "Cron Jobs").
 *  - Automatic (SCHEDULER=auto, the default): after a normal request has been answered, any overdue job runs once.
 *    Nothing to set up on XAMPP. If the computer slept, overdue jobs simply run once when the app is next used.
 * A database lock makes sure two runs never overlap.
 */
final class Scheduler
{
    /** name => [every N seconds, callable] */
    private static function jobs(): array
    {
        return [
            'notifications' => [15 * 60, static fn () => Notifications::runAll()],
            'cleanup' => [60 * 60, static function (): int {
                Db::exec("UPDATE game_sessions SET status = 'finished' WHERE status <> 'finished' AND expires_at <= UTC_TIMESTAMP()");
                Db::exec('DELETE FROM game_sessions WHERE expires_at <= UTC_TIMESTAMP() - INTERVAL 30 DAY');
                Db::exec('DELETE FROM suggestion_feedback WHERE hidden_until <= UTC_TIMESTAMP() - INTERVAL 30 DAY');
                Session::purgeExpired();
                RateLimiter::purge();
                Misc::purgeOldNotifications();
                return 0;
            }],
        ];
    }

    /** Runs every job that is due. Returns [job => result] for the jobs that ran. */
    public static function runDue(bool $force = false): array
    {
        // Only one runner at a time across all PHP processes.
        if ((int) Db::value("SELECT GET_LOCK('kindred_scheduler', 0)") !== 1) {
            return [];
        }
        $ran = [];
        try {
            $last = [];
            foreach (Db::all("SELECT name, value FROM app_state WHERE name LIKE 'job:%'") as $row) {
                $last[substr($row['name'], 4)] = (int) $row['value'];
            }
            foreach (self::jobs() as $name => [$every, $fn]) {
                if (!$force && time() - ($last[$name] ?? 0) < $every) continue;
                Db::exec('INSERT INTO app_state (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', ["job:$name", (string) time()]);
                try {
                    $ran[$name] = $fn();
                } catch (\Throwable $e) {
                    error_log("[scheduler] $name failed: " . $e->getMessage());
                    $ran[$name] = 'failed';
                }
            }
        } finally {
            Db::value("SELECT RELEASE_LOCK('kindred_scheduler')");
        }
        return $ran;
    }

    /** Cheap check for the automatic mode: is any job due? (one small query) */
    public static function anyDue(): bool
    {
        $rows = Db::all("SELECT name, value FROM app_state WHERE name LIKE 'job:%'");
        $last = array_column($rows, 'value', 'name');
        foreach (self::jobs() as $name => [$every]) {
            if (time() - (int) ($last["job:$name"] ?? 0) >= $every) return true;
        }
        return false;
    }
}
