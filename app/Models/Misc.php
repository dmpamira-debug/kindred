<?php
declare(strict_types=1);

namespace App\Models;

use App\Core\Db;
use App\Core\HttpError;

/** Availability, suggestion feedback, notifications and saved conversation starters. */
final class Misc
{
    // ── Availability (day_of_week 0 = Sunday ... 6 = Saturday) ──
    public static function availability(int $userId): array
    {
        return Db::all(
            "SELECT id, day_of_week, TIME_FORMAT(start_time, '%H:%i') AS start_time, TIME_FORMAT(end_time, '%H:%i') AS end_time, is_available
               FROM availability WHERE user_id = ? ORDER BY day_of_week, start_time",
            [$userId]
        );
    }

    public static function replaceAvailability(int $userId, array $slots): array
    {
        Db::transaction(static function () use ($userId, $slots) {
            Db::exec('DELETE FROM availability WHERE user_id = ?', [$userId]);
            foreach ($slots as $s) {
                Db::exec(
                    'INSERT INTO availability (user_id, day_of_week, start_time, end_time, is_available) VALUES (?, ?, ?, ?, ?)',
                    [$userId, $s['day_of_week'], $s['start_time'], $s['end_time'], ($s['is_available'] ?? true) ? 1 : 0]
                );
            }
        });
        return self::availability($userId);
    }

    // ── Suggestion feedback (dismissed / snoozed suggestions stay hidden for a while) ──
    public static function hiddenKeys(int $userId): array
    {
        return array_flip(array_column(
            Db::all('SELECT suggestion_key FROM suggestion_feedback WHERE user_id = ? AND hidden_until > UTC_TIMESTAMP()', [$userId]),
            'suggestion_key'
        ));
    }

    public static function setFeedback(int $userId, string $key, string $action, string $hiddenUntilUtc): void
    {
        Db::exec(
            'INSERT INTO suggestion_feedback (user_id, suggestion_key, action, hidden_until) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE action = VALUES(action), hidden_until = VALUES(hidden_until), created_at = CURRENT_TIMESTAMP',
            [$userId, $key, $action, $hiddenUntilUtc]
        );
    }

    // ── Notifications ──
    public static function notifications(int $userId, int $limit = 30, bool $unreadOnly = false): array
    {
        return Db::all(
            'SELECT id, title, message, notification_type, link, is_read, created_at FROM notifications
              WHERE user_id = ? ' . ($unreadOnly ? 'AND is_read = 0 ' : '') . 'ORDER BY created_at DESC, id DESC LIMIT ?',
            [$userId, max(1, min($limit, 100))]
        );
    }

    public static function unreadCount(int $userId): int
    {
        return (int) Db::value('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0', [$userId]);
    }

    /** Inserts once per dedupe key; returns true when a new notification was created. */
    public static function notify(int $userId, string $title, string $message, string $type, ?string $link = null, ?string $dedupeKey = null): bool
    {
        return Db::exec(
            'INSERT IGNORE INTO notifications (user_id, title, message, notification_type, link, dedupe_key) VALUES (?, ?, ?, ?, ?, ?)',
            [$userId, mb_substr($title, 0, 150), mb_substr($message, 0, 500), $type, $link, $dedupeKey]
        ) > 0;
    }

    public static function markRead(int $userId, int $id): void
    {
        Db::exec('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [$id, $userId]);
    }

    public static function markAllRead(int $userId): void
    {
        Db::exec('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [$userId]);
    }

    public static function purgeOldNotifications(): void
    {
        Db::exec('DELETE FROM notifications WHERE is_read = 1 AND created_at < UTC_TIMESTAMP() - INTERVAL 90 DAY');
    }

    // ── Saved conversation starters ──
    public static function savedStarters(int $userId): array
    {
        return Db::all(
            'SELECT s.*, c.name AS contact_name FROM saved_starters s LEFT JOIN contacts c ON c.id = s.contact_id
              WHERE s.user_id = ? ORDER BY s.is_useful DESC, s.created_at DESC LIMIT 200',
            [$userId]
        );
    }

    public static function saveStarter(int $userId, string $text, ?int $contactId, bool $useful): array
    {
        $id = Db::insert('INSERT INTO saved_starters (user_id, contact_id, text, is_useful) VALUES (?, ?, ?, ?)', [$userId, $contactId, $text, (int) $useful]);
        return Db::one('SELECT * FROM saved_starters WHERE id = ?', [$id]);
    }

    public static function updateSavedStarter(int $userId, int $id, bool $useful): void
    {
        if (!Db::value('SELECT id FROM saved_starters WHERE id = ? AND user_id = ?', [$id, $userId])) {
            throw HttpError::notFound();
        }
        Db::exec('UPDATE saved_starters SET is_useful = ? WHERE id = ? AND user_id = ?', [(int) $useful, $id, $userId]);
    }

    public static function deleteSavedStarter(int $userId, int $id): void
    {
        if (!Db::exec('DELETE FROM saved_starters WHERE id = ? AND user_id = ?', [$id, $userId])) {
            throw HttpError::notFound();
        }
    }
}
