<?php
declare(strict_types=1);
/**
 * Background jobs (reminder notifications, clean-up). Run every 15 minutes, e.g. cPanel → Cron Jobs:
 *   * /15 * * * *  php /home/USER/kindred/bin/cron.php >/dev/null 2>&1      (remove the space after the first *)
 * Then set SCHEDULER=cron in .env. With SCHEDULER=auto (default) jobs also run during normal app use.
 *   php bin/cron.php --force   run every job now
 */
if (PHP_SAPI !== 'cli') exit("Run this from the command line.\n");
require dirname(__DIR__) . '/app/bootstrap.php';

use App\Core\Config;
use App\Core\Migrator;
use App\Services\Scheduler;

try {
    if (Config::get('auto_migrate') && !Migrator::isCurrent()) Migrator::migrate();
    $ran = Scheduler::runDue(in_array('--force', $argv, true));
    foreach ($ran as $job => $result) echo gmdate('c') . " $job: " . (is_int($result) ? "$result item(s)" : $result) . "\n";
} catch (Throwable $e) {
    fwrite(STDERR, gmdate('c') . ' cron failed: ' . $e->getMessage() . "\n");
    exit(1);
}
