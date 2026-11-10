<?php
declare(strict_types=1);

namespace App\Core;

/** Reads settings from .env (and real environment variables, which take priority). */
final class Config
{
    private static array $values = [];

    public static function load(string $file): void
    {
        $env = [];
        if (is_file($file)) {
            foreach (file($file, FILE_IGNORE_NEW_LINES) ?: [] as $line) {
                $line = trim($line);
                if ($line === '' || $line[0] === '#' || !str_contains($line, '=')) {
                    continue;
                }
                [$key, $value] = array_map('trim', explode('=', $line, 2));
                if (strlen($value) >= 2 && ($value[0] === '"' || $value[0] === "'") && $value[-1] === $value[0]) {
                    $value = substr($value, 1, -1);
                }
                $env[$key] = $value;
            }
        }
        $get = static function (string $key, ?string $default = null) use ($env): ?string {
            $real = getenv($key);
            if ($real !== false && $real !== '') {
                return $real;
            }
            return array_key_exists($key, $env) && $env[$key] !== '' ? $env[$key] : $default;
        };

        $appEnv = $get('APP_ENV', 'development');
        self::$values = [
            'env' => $appEnv,
            'is_prod' => $appEnv === 'production',
            'is_test' => $appEnv === 'test',
            'app_url' => rtrim((string) $get('APP_URL', ''), '/'),
            'debug' => $get('APP_DEBUG', $appEnv === 'production' ? 'false' : 'true') === 'true',
            'db' => [
                'host' => $get('DB_HOST', 'localhost'),
                'port' => (int) $get('DB_PORT', '3306'),
                'user' => $get('DB_USER', 'root'),
                'password' => $get('DB_PASSWORD', ''),
                'name' => $get('DB_NAME', 'relationship_platform'),
            ],
            'session_days' => (int) $get('SESSION_DAYS', '30'),
            'cors_origins' => array_values(array_filter(array_map('trim', explode(',', (string) $get('CORS_ORIGINS', ''))))),
            'upload_dir' => self::path((string) $get('UPLOAD_DIR', 'storage/uploads')),
            'max_upload_bytes' => (int) round((float) $get('MAX_UPLOAD_MB', '3') * 1024 * 1024),
            'auto_migrate' => $get('AUTO_MIGRATE', 'true') !== 'false',
            'scheduler' => $get('SCHEDULER', 'auto'), // auto = run due background jobs during normal requests; cron = only bin/cron.php
            'default_timezone' => $get('DEFAULT_TIMEZONE', 'UTC'),
            'rate_limits' => $get('RATE_LIMITS', $appEnv === 'test' ? 'off' : 'on') !== 'off',
        ];
    }

    public static function get(string $key, mixed $default = null): mixed
    {
        $parts = explode('.', $key);
        $value = self::$values;
        foreach ($parts as $part) {
            if (!is_array($value) || !array_key_exists($part, $value)) {
                return $default;
            }
            $value = $value[$part];
        }
        return $value;
    }

    /** Resolve a path relative to the project root. */
    public static function path(string $relative): string
    {
        if ($relative === '') {
            return APP_ROOT;
        }
        $isAbsolute = $relative[0] === '/' || $relative[0] === '\\' || preg_match('/^[A-Za-z]:[\\\\\/]/', $relative);
        return rtrim($isAbsolute ? $relative : APP_ROOT . '/' . $relative, '/\\');
    }
}
