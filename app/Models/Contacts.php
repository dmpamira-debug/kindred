<?php
declare(strict_types=1);

namespace App\Models;

use App\Core\Db;
use App\Core\HttpError;

/** People in a user's circle. */
final class Contacts
{
    private const SUMMARY_SELECT = '
      SELECT c.id, c.name, c.profile_picture, c.avatar_seed, c.phone, c.email, c.birthday, c.birthday_has_year,
             c.preferred_contact_method, c.preferred_contact_frequency, c.is_priority, c.is_archived,
             c.notes, c.interests, c.conversation_topics, c.source, c.created_at, c.updated_at,
             (SELECT COUNT(*) FROM contact_device_links l WHERE l.contact_id = c.id) AS phone_links,
             (SELECT MAX(i.interaction_date) FROM interactions i WHERE i.contact_id = c.id) AS last_interaction_at,
             (SELECT MAX(i.interaction_date) FROM interactions i WHERE i.contact_id = c.id AND i.interaction_type = \'in_person\') AS last_met_at,
             (SELECT MIN(rc.default_frequency_days) FROM contact_category_assignments a
                JOIN relationship_categories rc ON rc.id = a.category_id WHERE a.contact_id = c.id) AS category_frequency
        FROM contacts c';

    private const FIELDS = ['name', 'phone', 'email', 'birthday', 'birthday_has_year', 'preferred_contact_method',
        'preferred_contact_frequency', 'is_priority', 'notes', 'interests', 'conversation_topics', 'profile_picture', 'avatar_seed', 'is_archived', 'source'];

    private static function attachCategories(int $userId, array $contacts): array
    {
        if (!$contacts) return $contacts;
        $rows = Db::all(
            'SELECT a.contact_id, rc.id, rc.name, rc.kind FROM contact_category_assignments a
               JOIN relationship_categories rc ON rc.id = a.category_id
              WHERE rc.user_id = ? AND a.contact_id IN (?) ORDER BY rc.sort_order, rc.name',
            [$userId, array_column($contacts, 'id')]
        );
        $by = [];
        foreach ($rows as $r) {
            $by[$r['contact_id']][] = ['id' => $r['id'], 'name' => $r['name'], 'kind' => $r['kind']];
        }
        foreach ($contacts as &$c) {
            $c['categories'] = $by[$c['id']] ?? [];
            $c['effective_frequency'] = $c['preferred_contact_frequency'] ?: ($c['category_frequency'] ?: 30);
        }
        unset($c);
        return $contacts;
    }

    public static function list(int $userId, array $opts = []): array
    {
        $where = ['c.user_id = ?', 'c.is_archived = ?'];
        $params = [$userId, empty($opts['archived']) ? 0 : 1];
        if (!empty($opts['categoryId'])) {
            $where[] = 'EXISTS (SELECT 1 FROM contact_category_assignments a WHERE a.contact_id = c.id AND a.category_id = ?)';
            $params[] = (int) $opts['categoryId'];
        }
        if (!empty($opts['search'])) {
            $where[] = '(c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)';
            $like = '%' . addcslashes($opts['search'], '%_\\') . '%';
            array_push($params, $like, $like, $like);
        }
        $rows = Db::all(self::SUMMARY_SELECT . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY c.is_priority DESC, c.name', $params);
        return self::attachCategories($userId, $rows);
    }

    public static function get(int $userId, int $id): ?array
    {
        $rows = Db::all(self::SUMMARY_SELECT . ' WHERE c.user_id = ? AND c.id = ?', [$userId, $id]);
        return $rows ? self::attachCategories($userId, $rows)[0] : null;
    }

    public static function mustGet(int $userId, int $id): array
    {
        return self::get($userId, $id) ?? throw HttpError::notFound('That person is not in your circle.');
    }

    public static function owns(int $userId, ?int $id): bool
    {
        return $id !== null && $id > 0 && Db::value('SELECT id FROM contacts WHERE id = ? AND user_id = ?', [$id, $userId]) !== null;
    }

    /** Keep the person's birthday mirrored in important_dates (one place for every upcoming date). */
    public static function syncBirthday(int $userId, int $contactId, string $name, ?string $birthday): void
    {
        $existing = Db::value("SELECT id FROM important_dates WHERE contact_id = ? AND user_id = ? AND date_type = 'birthday' LIMIT 1", [$contactId, $userId]);
        if (!$birthday) {
            if ($existing) Db::exec('DELETE FROM important_dates WHERE id = ?', [$existing]);
            return;
        }
        $title = "$name's birthday";
        if ($existing) {
            Db::exec('UPDATE important_dates SET title = ?, event_date = ?, recurring = 1 WHERE id = ?', [$title, $birthday, $existing]);
        } else {
            Db::exec(
                "INSERT INTO important_dates (user_id, contact_id, title, date_type, event_date, recurring, reminder_enabled, reminder_days_before) VALUES (?, ?, ?, 'birthday', ?, 1, 1, 3)",
                [$userId, $contactId, $title, $birthday]
            );
        }
    }

    private static function setCategories(int $contactId, array $categoryIds): void
    {
        Db::exec('DELETE FROM contact_category_assignments WHERE contact_id = ?', [$contactId]);
        foreach ($categoryIds as $catId) {
            Db::exec('INSERT INTO contact_category_assignments (contact_id, category_id) VALUES (?, ?)', [$contactId, $catId]);
        }
    }

    private static function columns(array $data): array
    {
        return array_values(array_filter(self::FIELDS, static fn ($k) => array_key_exists($k, $data)));
    }

    private static function value(mixed $v): mixed
    {
        return is_bool($v) ? (int) $v : $v;
    }

    public static function create(int $userId, array $data): array
    {
        $catIds = Categories::ownedIds($userId, $data['category_ids'] ?? []);
        $id = Db::transaction(static function () use ($userId, $data, $catIds) {
            $keys = self::columns($data);
            $id = Db::insert(
                'INSERT INTO contacts (user_id' . ($keys ? ', ' . implode(', ', $keys) : '') . ') VALUES (?' . str_repeat(', ?', count($keys)) . ')',
                [$userId, ...array_map(static fn ($k) => self::value($data[$k]), $keys)]
            );
            self::setCategories($id, $catIds);
            self::syncBirthday($userId, $id, $data['name'], $data['birthday'] ?? null);
            return $id;
        });
        return self::get($userId, $id);
    }

    public static function update(int $userId, int $id, array $data): array
    {
        $current = self::mustGet($userId, $id);
        Db::transaction(static function () use ($userId, $id, $data, $current) {
            $keys = self::columns($data);
            if ($keys) {
                $set = implode(', ', array_map(static fn ($k) => "$k = ?", $keys));
                Db::exec("UPDATE contacts SET $set WHERE id = ? AND user_id = ?", [...array_map(static fn ($k) => self::value($data[$k]), $keys), $id, $userId]);
            }
            if (array_key_exists('category_ids', $data)) {
                self::setCategories($id, Categories::ownedIds($userId, $data['category_ids'] ?? []));
            }
            if (array_key_exists('birthday', $data) || array_key_exists('name', $data)) {
                $birthday = array_key_exists('birthday', $data) ? $data['birthday'] : $current['birthday'];
                self::syncBirthday($userId, $id, $data['name'] ?? $current['name'], $birthday);
            }
        });
        return self::get($userId, $id);
    }

    public static function remove(int $userId, int $id): array
    {
        $c = self::mustGet($userId, $id);
        Db::exec('DELETE FROM contacts WHERE id = ? AND user_id = ?', [$id, $userId]);
        return $c;
    }
}
