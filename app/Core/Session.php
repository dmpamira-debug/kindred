<?php
declare(strict_types=1);

namespace App\Core;

/**
 * PHP sessions stored in MySQL (table http_sessions), so a password change can sign out other devices.
 * The session only starts when there is a session cookie or someone signs in, so guests playing a game
 * never get a session. Cookies: HttpOnly, SameSite=Lax, Secure on HTTPS; 30 days, renewed while in use.
 */
final class Session implements \SessionHandlerInterface
{
    public const COOKIE = 'kindred_sid';
    private static bool $started = false;

    private static function lifetime(): int
    {
        return max(1, (int) Config::get('session_days', 30)) * 86400;
    }

    private static function isHttps(): bool
    {
        return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
            || (int) ($_SERVER['SERVER_PORT'] ?? 0) === 443;
    }

    public static function start(bool $force = false): bool
    {
        if (self::$started) {
            return true;
        }
        if (!$force && empty($_COOKIE[self::COOKIE])) {
            return false;
        }
        if (!empty($_COOKIE[self::COOKIE]) && !preg_match('/^[A-Za-z0-9,-]{22,128}$/', (string) $_COOKIE[self::COOKIE])) {
            unset($_COOKIE[self::COOKIE]); // ignore malformed cookies instead of erroring
            if (!$force) {
                return false;
            }
        }
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        ini_set('session.gc_probability', '0'); // expired rows are removed by the background job
        ini_set('session.sid_length', '48');
        ini_set('session.sid_bits_per_character', '6');
        session_name(self::COOKIE);
        session_set_cookie_params([
            'lifetime' => self::lifetime(),
            'path' => self::cookiePath(),
            'secure' => self::isHttps(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_set_save_handler(new self(), true);
        session_start();
        self::$started = true;
        // Keep the cookie alive while the person keeps using the app (rolling expiry).
        if (!headers_sent() && !empty($_SESSION['userId'])) {
            setcookie(self::COOKIE, session_id(), self::cookieOptions(time() + self::lifetime()));
        }
        return true;
    }

    private static function cookiePath(): string
    {
        $base = $GLOBALS['APP_BASE'] ?? '/';
        return $base === '' ? '/' : rtrim($base, '/') . '/';
    }

    private static function cookieOptions(int $expires): array
    {
        return ['expires' => $expires, 'path' => self::cookiePath(), 'secure' => self::isHttps(), 'httponly' => true, 'samesite' => 'Lax'];
    }

    public static function userId(): ?int
    {
        if (!self::start()) {
            return null;
        }
        $id = $_SESSION['userId'] ?? null;
        return is_int($id) && $id > 0 ? $id : null;
    }

    /** Sign in: new session id (prevents session fixation), then remember the user. */
    public static function login(int $userId): void
    {
        $hadCookie = !empty($_COOKIE[self::COOKIE]);
        self::start(true);
        if ($hadCookie) session_regenerate_id(true); // a brand-new session already has a fresh id
        $_SESSION = ['userId' => $userId, 'at' => time()];
    }

    public static function logout(): void
    {
        if (self::start()) {
            $_SESSION = [];
            session_destroy();
            self::$started = false;
        }
        if (!headers_sent()) {
            setcookie(self::COOKIE, '', self::cookieOptions(time() - 3600));
        }
    }

    public static function currentId(): ?string
    {
        return self::$started ? session_id() : null;
    }

    public static function destroyAllForUser(int $userId, ?string $exceptSid = null): void
    {
        Db::exec('DELETE FROM http_sessions WHERE user_id = ? AND sid <> ?', [$userId, $exceptSid ?? '']);
    }

    public static function purgeExpired(): void
    {
        Db::exec('DELETE FROM http_sessions WHERE expires_at <= UTC_TIMESTAMP()');
    }

    // ── SessionHandlerInterface ──
    public function open(string $path, string $name): bool { return true; }
    public function close(): bool { return true; }

    public function read(string $id): string|false
    {
        $data = Db::value('SELECT data FROM http_sessions WHERE sid = ? AND expires_at > UTC_TIMESTAMP()', [$id]);
        return is_string($data) ? $data : '';
    }

    public function write(string $id, string $data): bool
    {
        $userId = isset($_SESSION['userId']) && is_int($_SESSION['userId']) ? $_SESSION['userId'] : null;
        if ($userId === null && $data === '') {
            return true; // nothing worth storing
        }
        Db::exec(
            'INSERT INTO http_sessions (sid, user_id, data, expires_at) VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? SECOND)
             ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), data = VALUES(data), expires_at = VALUES(expires_at)',
            [$id, $userId, $data, self::lifetime()]
        );
        return true;
    }

    public function destroy(string $id): bool
    {
        Db::exec('DELETE FROM http_sessions WHERE sid = ?', [$id]);
        return true;
    }

    public function gc(int $max_lifetime): int|false
    {
        return 0;
    }
}
