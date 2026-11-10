<?php
declare(strict_types=1);

namespace App\Core;

/** Fixed-window rate limits stored in MySQL (works on shared hosting without extra extensions). */
final class RateLimiter
{
    /** bucket => [window minutes, max requests, message] */
    private const BUCKETS = [
        'auth' => [15, 20, 'Too many attempts. Please wait a few minutes and try again.'],
        'join' => [10, 60, 'Too many join attempts. Please wait a moment.'],
        'api' => [1, 300, 'You are going a little fast. Please slow down for a moment.'],
        'game' => [1, 240, 'Too many requests. Please slow down.'],
    ];

    public static function hit(string $bucket, Request $req): void
    {
        if (!Config::get('rate_limits') || !isset(self::BUCKETS[$bucket])) {
            return;
        }
        [$minutes, $max, $message] = self::BUCKETS[$bucket];
        $window = intdiv(time(), $minutes * 60);
        // Group games: many players often share one Wi-Fi (one IP), so each player gets their own allowance.
        $who = $bucket === 'game' && $req->header('X-Participant-Token') ? 'p:' . $req->header('X-Participant-Token') : $req->ip();
        $key = hash('sha256', $bucket . '|' . $who . '|' . $window);
        Db::exec(
            'INSERT INTO rate_limits (bucket_key, hits, expires_at) VALUES (?, 1, UTC_TIMESTAMP() + INTERVAL ? MINUTE)
             ON DUPLICATE KEY UPDATE hits = hits + 1',
            [$key, $minutes]
        );
        $hits = (int) Db::value('SELECT hits FROM rate_limits WHERE bucket_key = ?', [$key]);
        if ($hits > $max) {
            header('Retry-After: ' . ($minutes * 60 - time() % ($minutes * 60)));
            throw HttpError::tooMany($message);
        }
    }

    public static function purge(): void
    {
        Db::exec('DELETE FROM rate_limits WHERE expires_at <= UTC_TIMESTAMP()');
    }
}
