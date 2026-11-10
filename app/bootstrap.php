<?php
declare(strict_types=1);

/**
 * Loads configuration and the class autoloader. Every entry point (web, CLI scripts, tests) requires this file.
 * Classes live in app/ and use the App\ namespace: App\Core\Db -> app/Core/Db.php.
 */

define('APP_ROOT', dirname(__DIR__));

if (PHP_VERSION_ID < 80100) {
    http_response_code(500);
    exit('Kindred needs PHP 8.1 or newer. You have PHP ' . PHP_VERSION . '.');
}

spl_autoload_register(static function (string $class): void {
    if (strncmp($class, 'App\\', 4) !== 0) {
        return;
    }
    $file = APP_ROOT . '/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
    if (is_file($file)) {
        require $file;
    }
});

App\Core\Config::load(APP_ROOT . '/.env');
date_default_timezone_set('UTC'); // all server-side times are UTC; users' own timezones are applied explicitly
mb_internal_encoding('UTF-8');
