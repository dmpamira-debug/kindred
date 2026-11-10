<?php
declare(strict_types=1);

namespace App\Models;

use App\Core\Db;
use App\Core\HttpError;

/** Relationship groups (Family, Friends, ... plus the user's own). */
final class Categories
{
    public const KINDS = ['family', 'friends', 'couples', 'colleagues', 'faith', 'other'];

    public static function list(int $userId): array
    {
        return Db::all(
            'SELECT rc.id, rc.name, rc.kind, rc.default_frequency_days, rc.is_default, rc.sort_order,
                    (SELECT COUNT(*) FROM contact_category_assignments a JOIN contacts c ON c.id = a.contact_id
                      WHERE a.category_id = rc.id AND c.is_archived = 0) AS member_count
               FROM relationship_categories rc WHERE rc.user_id = ? ORDER BY rc.sort_order, rc.name',
            [$userId]
        );
    }

    public static function get(int $userId, int $id): ?array
    {
        return Db::one('SELECT * FROM relationship_categories WHERE id = ? AND user_id = ?', [$id, $userId]);
    }

    public static function byKind(int $userId, string $kind): ?array
    {
        return Db::one('SELECT * FROM relationship_categories WHERE user_id = ? AND kind = ? ORDER BY sort_order LIMIT 1', [$userId, $kind]);
    }

    public static function create(int $userId, array $d): array
    {
        try {
            $id = Db::insert(
                'INSERT INTO relationship_categories (user_id, name, kind, default_frequency_days, is_default, sort_order) VALUES (?, ?, ?, ?, 0, 100)',
                [$userId, $d['name'], $d['kind'] ?? 'other', $d['default_frequency_days'] ?? 30]
            );
        } catch (\PDOException $e) {
            if (Db::isDuplicate($e)) throw HttpError::conflict('You already have a group with that name.');
            throw $e;
        }
        return self::get($userId, $id);
    }

    public static function update(int $userId, int $id, array $d): array
    {
        $cat = self::get($userId, $id) ?? throw HttpError::notFound('Group not found.');
        try {
            Db::exec(
                'UPDATE relationship_categories SET name = ?, kind = ?, default_frequency_days = ? WHERE id = ? AND user_id = ?',
                [$d['name'] ?? $cat['name'], $d['kind'] ?? $cat['kind'], $d['default_frequency_days'] ?? $cat['default_frequency_days'], $id, $userId]
            );
        } catch (\PDOException $e) {
            if (Db::isDuplicate($e)) throw HttpError::conflict('You already have a group with that name.');
            throw $e;
        }
        return self::get($userId, $id);
    }

    public static function remove(int $userId, int $id): void
    {
        self::get($userId, $id) ?? throw HttpError::notFound('Group not found.');
        if ((int) Db::value('SELECT COUNT(*) FROM relationship_categories WHERE user_id = ?', [$userId]) <= 1) {
            throw HttpError::badRequest('You need at least one group.');
        }
        Db::exec('DELETE FROM relationship_categories WHERE id = ? AND user_id = ?', [$id, $userId]);
    }

    /** Keep only the category ids that belong to this user. */
    public static function ownedIds(int $userId, array $ids): array
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids), static fn ($i) => $i > 0)));
        if (!$ids) return [];
        return array_map('intval', array_column(Db::all('SELECT id FROM relationship_categories WHERE user_id = ? AND id IN (?)', [$userId, $ids]), 'id'));
    }
}
