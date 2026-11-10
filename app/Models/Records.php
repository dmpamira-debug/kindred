<?php
declare(strict_types=1);

namespace App\Models;

use App\Core\Db;
use App\Core\HttpError;

/**
 * Interactions, important dates, memories and reminders. Every query is scoped by user_id, so one person can
 * never read or change another person's records (a foreign id simply isn't found).
 */
final class Records
{
    private static function like(string $s): string
    {
        return '%' . addcslashes($s, '%_\\') . '%';
    }

    private static function b(mixed $v): mixed
    {
        return is_bool($v) ? (int) $v : $v;
    }

    // ── Interactions ──
    public static function interactions(int $userId, ?int $contactId = null, int $limit = 50, ?string $since = null): array
    {
        $where = ['i.user_id = ?'];
        $params = [$userId];
        if ($contactId) { $where[] = 'i.contact_id = ?'; $params[] = $contactId; }
        if ($since) { $where[] = 'i.interaction_date >= ?'; $params[] = $since; }
        $params[] = max(1, min($limit, 500));
        return Db::all(
            'SELECT i.*, c.name AS contact_name, c.profile_picture AS contact_picture, c.avatar_seed AS contact_avatar_seed
               FROM interactions i JOIN contacts c ON c.id = i.contact_id
              WHERE ' . implode(' AND ', $where) . ' ORDER BY i.interaction_date DESC, i.id DESC LIMIT ?',
            $params
        );
    }

    public static function interaction(int $userId, int $id): ?array
    {
        return Db::one('SELECT * FROM interactions WHERE id = ? AND user_id = ?', [$id, $userId]);
    }

    public static function createInteraction(int $userId, array $d): array
    {
        $id = Db::insert(
            'INSERT INTO interactions (user_id, contact_id, interaction_type, interaction_date, initiated_by, is_meaningful, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$userId, $d['contact_id'], $d['interaction_type'], $d['interaction_date'], $d['initiated_by'], (int) $d['is_meaningful'], $d['description'] ?? null]
        );
        return self::interaction($userId, $id);
    }

    public static function updateInteraction(int $userId, int $id, array $d): array
    {
        $row = self::interaction($userId, $id) ?? throw HttpError::notFound('That record was not found.');
        $m = array_merge($row, $d);
        if (!array_key_exists('interaction_date', $d)) {
            $m['interaction_date'] = str_replace(['T', 'Z'], [' ', ''], $row['interaction_date']);
        }
        Db::exec(
            'UPDATE interactions SET interaction_type = ?, interaction_date = ?, initiated_by = ?, is_meaningful = ?, description = ? WHERE id = ? AND user_id = ?',
            [$m['interaction_type'], $m['interaction_date'], $m['initiated_by'], (int) self::b($m['is_meaningful']), $m['description'], $id, $userId]
        );
        return self::interaction($userId, $id);
    }

    public static function deleteInteraction(int $userId, int $id): void
    {
        if (!Db::exec('DELETE FROM interactions WHERE id = ? AND user_id = ?', [$id, $userId])) {
            throw HttpError::notFound('That record was not found.');
        }
    }

    // ── Important dates ──
    public static function dates(int $userId, ?int $contactId = null): array
    {
        $params = [$userId];
        $extra = '';
        if ($contactId) { $extra = 'AND d.contact_id = ?'; $params[] = $contactId; }
        return Db::all(
            "SELECT d.*, c.name AS contact_name, c.profile_picture AS contact_picture, c.avatar_seed AS contact_avatar_seed, c.birthday_has_year
               FROM important_dates d LEFT JOIN contacts c ON c.id = d.contact_id
              WHERE d.user_id = ? AND (c.id IS NULL OR c.is_archived = 0) $extra
              ORDER BY d.event_date",
            $params
        );
    }

    public static function date(int $userId, int $id): ?array
    {
        return Db::one('SELECT * FROM important_dates WHERE id = ? AND user_id = ?', [$id, $userId]);
    }

    public static function createDate(int $userId, array $d): array
    {
        $id = Db::insert(
            'INSERT INTO important_dates (user_id, contact_id, title, date_type, event_date, recurring, reminder_enabled, reminder_days_before) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [$userId, $d['contact_id'] ?? null, $d['title'], $d['date_type'], $d['event_date'], (int) $d['recurring'], (int) $d['reminder_enabled'], $d['reminder_days_before']]
        );
        return self::date($userId, $id);
    }

    public static function updateDate(int $userId, int $id, array $d): array
    {
        $row = self::date($userId, $id) ?? throw HttpError::notFound('That date was not found.');
        if ($row['date_type'] === 'birthday' && (isset($d['event_date']) || isset($d['date_type']))) {
            throw HttpError::badRequest("Birthdays are edited from the person's profile.");
        }
        $m = array_merge($row, $d);
        Db::exec(
            'UPDATE important_dates SET contact_id = ?, title = ?, date_type = ?, event_date = ?, recurring = ?, reminder_enabled = ?, reminder_days_before = ? WHERE id = ? AND user_id = ?',
            [$m['contact_id'] ?: null, $m['title'], $m['date_type'], $m['event_date'], (int) self::b($m['recurring']), (int) self::b($m['reminder_enabled']), $m['reminder_days_before'], $id, $userId]
        );
        return self::date($userId, $id);
    }

    public static function deleteDate(int $userId, int $id): void
    {
        $row = self::date($userId, $id) ?? throw HttpError::notFound('That date was not found.');
        if ($row['date_type'] === 'birthday' && $row['contact_id']) {
            // Removing a birthday also clears it from the person so it doesn't come back on the next edit.
            Db::exec('UPDATE contacts SET birthday = NULL WHERE id = ? AND user_id = ?', [$row['contact_id'], $userId]);
        }
        Db::exec('DELETE FROM important_dates WHERE id = ? AND user_id = ?', [$id, $userId]);
    }

    // ── Memories ──
    private const MEMORY_FIELDS = ['contact_id', 'category_id', 'memory_type', 'title', 'description', 'notes', 'memory_date', 'follow_up_date', 'follow_up_done', 'image_path'];

    public static function memories(int $userId, array $opts = []): array
    {
        $where = ['m.user_id = ?'];
        $params = [$userId];
        if (!empty($opts['contactId'])) { $where[] = 'm.contact_id = ?'; $params[] = (int) $opts['contactId']; }
        if (!empty($opts['categoryId'])) { $where[] = 'm.category_id = ?'; $params[] = (int) $opts['categoryId']; }
        if (!empty($opts['search'])) {
            $where[] = '(m.title LIKE ? OR m.description LIKE ?)';
            $params[] = self::like($opts['search']);
            $params[] = self::like($opts['search']);
        }
        $params[] = max(1, min((int) ($opts['limit'] ?? 100), 500));
        return Db::all(
            'SELECT m.*, c.name AS contact_name, c.profile_picture AS contact_picture, c.avatar_seed AS contact_avatar_seed, rc.name AS category_name
               FROM memories m LEFT JOIN contacts c ON c.id = m.contact_id
               LEFT JOIN relationship_categories rc ON rc.id = m.category_id
              WHERE ' . implode(' AND ', $where) . ' ORDER BY m.memory_date DESC, m.id DESC LIMIT ?',
            $params
        );
    }

    public static function memory(int $userId, int $id): ?array
    {
        return Db::one('SELECT m.*, c.name AS contact_name FROM memories m LEFT JOIN contacts c ON c.id = m.contact_id WHERE m.id = ? AND m.user_id = ?', [$id, $userId]);
    }

    public static function createMemory(int $userId, array $d): array
    {
        $keys = array_values(array_filter(self::MEMORY_FIELDS, static fn ($k) => array_key_exists($k, $d)));
        $id = Db::insert(
            'INSERT INTO memories (user_id, ' . implode(', ', $keys) . ') VALUES (?' . str_repeat(', ?', count($keys)) . ')',
            [$userId, ...array_map(static fn ($k) => self::b($d[$k]), $keys)]
        );
        return self::memory($userId, $id);
    }

    public static function updateMemory(int $userId, int $id, array $d): array
    {
        self::memory($userId, $id) ?? throw HttpError::notFound('That memory was not found.');
        $keys = array_values(array_filter(self::MEMORY_FIELDS, static fn ($k) => array_key_exists($k, $d)));
        if ($keys) {
            $set = implode(', ', array_map(static fn ($k) => "$k = ?", $keys));
            Db::exec("UPDATE memories SET $set WHERE id = ? AND user_id = ?", [...array_map(static fn ($k) => self::b($d[$k]), $keys), $id, $userId]);
        }
        return self::memory($userId, $id);
    }

    public static function deleteMemory(int $userId, int $id): array
    {
        $row = self::memory($userId, $id) ?? throw HttpError::notFound('That memory was not found.');
        Db::exec('DELETE FROM memories WHERE id = ? AND user_id = ?', [$id, $userId]);
        return $row;
    }

    // ── Reminders ──
    public static function reminders(int $userId, string $status = 'pending', ?int $contactId = null): array
    {
        $where = ['r.user_id = ?'];
        $params = [$userId];
        if ($status !== 'all') { $where[] = 'r.status = ?'; $params[] = $status; }
        if ($contactId) { $where[] = 'r.contact_id = ?'; $params[] = $contactId; }
        $order = $status === 'pending' ? 'r.reminder_date ASC' : 'r.reminder_date DESC';
        return Db::all(
            'SELECT r.*, c.name AS contact_name, c.profile_picture AS contact_picture, c.avatar_seed AS contact_avatar_seed, c.phone AS contact_phone, c.email AS contact_email
               FROM reminders r LEFT JOIN contacts c ON c.id = r.contact_id
              WHERE ' . implode(' AND ', $where) . " ORDER BY $order LIMIT 200",
            $params
        );
    }

    public static function reminder(int $userId, int $id): ?array
    {
        return Db::one('SELECT r.*, c.name AS contact_name FROM reminders r LEFT JOIN contacts c ON c.id = r.contact_id WHERE r.id = ? AND r.user_id = ?', [$id, $userId]);
    }

    public static function createReminder(int $userId, array $d): array
    {
        $id = Db::insert(
            'INSERT INTO reminders (user_id, contact_id, title, reminder_date, reminder_type) VALUES (?, ?, ?, ?, ?)',
            [$userId, $d['contact_id'] ?? null, $d['title'], $d['reminder_date'], $d['reminder_type']]
        );
        return self::reminder($userId, $id);
    }

    /** $d['reminder_date'] must be a UTC "Y-m-d H:i:s" string when present. */
    public static function updateReminder(int $userId, int $id, array $d): array
    {
        $row = self::reminder($userId, $id) ?? throw HttpError::notFound('That reminder was not found.');
        $m = array_merge($row, $d);
        $rescheduled = array_key_exists('reminder_date', $d);
        if (!$rescheduled) {
            $m['reminder_date'] = str_replace(['T', 'Z'], [' ', ''], $row['reminder_date']);
        }
        $completed = $m['status'] === 'done' ? gmdate('Y-m-d H:i:s') : null;
        Db::exec(
            'UPDATE reminders SET contact_id = ?, title = ?, reminder_date = ?, reminder_type = ?, status = ?, completed_at = ?, notified_at = '
            . ($rescheduled ? 'NULL' : 'notified_at') . ' WHERE id = ? AND user_id = ?',
            [$m['contact_id'] ?: null, $m['title'], $m['reminder_date'], $m['reminder_type'], $m['status'], $completed, $id, $userId]
        );
        return self::reminder($userId, $id);
    }

    public static function deleteReminder(int $userId, int $id): void
    {
        if (!Db::exec('DELETE FROM reminders WHERE id = ? AND user_id = ?', [$id, $userId])) {
            throw HttpError::notFound('That reminder was not found.');
        }
    }
}
