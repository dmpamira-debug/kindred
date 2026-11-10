<?php
declare(strict_types=1);

namespace App\Models;

use App\Core\Db;

final class Users
{
    public const DEFAULT_CATEGORIES = [
        ['Family', 'family', 7, 10],
        ['Friends', 'friends', 14, 20],
        ['Partner', 'couples', 3, 30],
        ['Colleagues', 'colleagues', 30, 40],
        ['Church friends', 'faith', 14, 50],
        ['Other', 'other', 60, 60],
    ];

    private const PUBLIC_FIELDS = 'id, name, email, profile_picture, avatar_seed, timezone, onboarding_completed, created_at';
    private const UPDATABLE = ['name', 'email', 'profile_picture', 'avatar_seed', 'timezone', 'onboarding_completed', 'password_hash'];

    private const PREF_FIELDS = [
        'gentle_reminders', 'birthday_reminders', 'conversation_suggestions', 'games_enabled', 'notifications_enabled',
        'notify_reconnect', 'notify_dates', 'notify_reminders', 'notify_followups', 'notify_games', 'quiet_start', 'quiet_end',
        'paused_until', 'max_daily_suggestions', 'schedule_varies', 'large_text', 'ai_consent',
    ];

    public static function create(string $name, string $email, string $passwordHash, string $timezone): int
    {
        return Db::transaction(static function () use ($name, $email, $passwordHash, $timezone) {
            $id = Db::insert('INSERT INTO users (name, email, password_hash, timezone) VALUES (?, ?, ?, ?)', [$name, $email, $passwordHash, $timezone]);
            Db::exec('INSERT INTO user_preferences (user_id) VALUES (?)', [$id]);
            foreach (self::DEFAULT_CATEGORIES as [$cname, $kind, $freq, $order]) {
                Db::exec(
                    'INSERT INTO relationship_categories (user_id, name, kind, default_frequency_days, is_default, sort_order) VALUES (?, ?, ?, ?, 1, ?)',
                    [$id, $cname, $kind, $freq, $order]
                );
            }
            return $id;
        });
    }

    public static function findByEmail(string $email): ?array
    {
        return Db::one('SELECT * FROM users WHERE email = ?', [$email]);
    }

    public static function find(int $id): ?array
    {
        return Db::one('SELECT ' . self::PUBLIC_FIELDS . ' FROM users WHERE id = ?', [$id]);
    }

    public static function findWithHash(int $id): ?array
    {
        return Db::one('SELECT * FROM users WHERE id = ?', [$id]);
    }

    public static function update(int $id, array $fields): void
    {
        $keys = array_values(array_filter(array_keys($fields), static fn ($k) => in_array($k, self::UPDATABLE, true)));
        if (!$keys) return;
        $set = implode(', ', array_map(static fn ($k) => "$k = ?", $keys));
        Db::exec("UPDATE users SET $set WHERE id = ?", [...array_map(static fn ($k) => $fields[$k], $keys), $id]);
    }

    public static function remove(int $id): void
    {
        Db::exec('DELETE FROM users WHERE id = ?', [$id]);
    }

    public static function preferences(int $userId): array
    {
        $prefs = Db::one('SELECT * FROM user_preferences WHERE user_id = ?', [$userId]);
        if (!$prefs) {
            Db::exec('INSERT IGNORE INTO user_preferences (user_id) VALUES (?)', [$userId]);
            $prefs = Db::one('SELECT * FROM user_preferences WHERE user_id = ?', [$userId]) ?? [];
        }
        // Times as HH:MM for <input type="time">
        foreach (['quiet_start', 'quiet_end'] as $t) {
            if (!empty($prefs[$t])) $prefs[$t] = substr($prefs[$t], 0, 5);
        }
        return $prefs;
    }

    public static function updatePreferences(int $userId, array $fields): array
    {
        $keys = array_values(array_filter(array_keys($fields), static fn ($k) => in_array($k, self::PREF_FIELDS, true)));
        if ($keys) {
            $set = implode(', ', array_map(static fn ($k) => "$k = ?", $keys));
            $values = array_map(static fn ($k) => is_bool($fields[$k]) ? (int) $fields[$k] : $fields[$k], $keys);
            Db::exec("UPDATE user_preferences SET $set WHERE user_id = ?", [...$values, $userId]);
        }
        return self::preferences($userId);
    }
}
