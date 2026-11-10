<?php
declare(strict_types=1);
/**
 * DEVELOPMENT SAMPLE DATA — creates a clearly labelled demo account so you can explore the app.
 *   Email:    demo@kindred.local
 *   Password: demo-password-123
 * Refuses to run when APP_ENV=production. Safe to re-run: the demo account is rebuilt each time.
 */
if (PHP_SAPI !== 'cli') exit("Run this from the command line.\n");
require dirname(__DIR__) . '/app/bootstrap.php';

use App\Core\Config;
use App\Core\Migrator;
use App\Support\DemoData;

if (Config::get('is_prod')) {
    fwrite(STDERR, "Refusing to create sample data in production.\n");
    exit(1);
}
try {
    if (!Migrator::isCurrent()) Migrator::migrate();
    [$email, $password] = DemoData::create();
    echo "Sample data created (development only).\n  Sign in with $email / $password\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'Seeding failed: ' . $e->getMessage() . "\n");
    exit(1);
}
