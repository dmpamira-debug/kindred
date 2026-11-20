<?php
declare(strict_types=1);

namespace App\Controllers;

use App\Core\Dates;
use App\Core\HttpError;
use App\Core\Request;
use App\Core\Upload;
use App\Models\Categories;
use App\Models\Contacts;
use App\Models\Records;
use App\Models\Users;
use App\Services\Insights;

/** My Circle: people, groups, recorded interactions and important dates. */
final class CircleController
{
    private static function otherGroupId(int $userId): ?int
    {
        $other = Categories::byKind($userId, 'other');
        return $other ? (int) $other['id'] : null;
    }

    private static function assertOwns(int $userId, mixed $contactId): void
    {
        if ($contactId && !Contacts::owns($userId, (int) $contactId)) throw HttpError::notFound('That person is not in your circle.');
    }

    /** Adds "next" (date, daysAway, years) to each important date. */
    public static function withNext(array $dates, string $today): array
    {
        foreach ($dates as &$d) {
            $hasYear = !array_key_exists('birthday_has_year', $d) || $d['birthday_has_year'] === null || (int) $d['birthday_has_year'] !== 0;
            $d['next'] = Dates::nextOccurrence($d['event_date'], (bool) $d['recurring'], $today, $hasYear);
        }
        unset($d);
        return $dates;
    }

    public static function upcoming(int $userId, string $today): array
    {
        $dates = array_values(array_filter(self::withNext(Records::dates($userId), $today), static fn ($d) => $d['next'] && $d['next']['daysAway'] >= 0));
        usort($dates, static fn ($a, $b) => $a['next']['daysAway'] <=> $b['next']['daysAway']);
        return $dates;
    }

    // ── Groups ──
    public static function listCategories(Request $r): array
    {
        return [200, ['categories' => Categories::list($r->userId)]];
    }

    public static function createCategory(Request $r): array
    {
        return [201, ['category' => Categories::create($r->userId, $r->body)]];
    }

    public static function updateCategory(Request $r): array
    {
        return [200, ['category' => Categories::update($r->userId, $r->int('id'), $r->body)]];
    }

    public static function deleteCategory(Request $r): array
    {
        Categories::remove($r->userId, $r->int('id'));
        return [200, ['ok' => true]];
    }

    // ── People ──
    public static function listContacts(Request $r): array
    {
        $q = $r->query;
        return [200, ['contacts' => Contacts::list($r->userId, [
            'categoryId' => isset($q['category_id']) && ctype_digit((string) $q['category_id']) ? (int) $q['category_id'] : null,
            'search' => is_string($q['q'] ?? null) ? mb_substr(trim($q['q']), 0, 100) : '',
            'archived' => in_array($q['archived'] ?? '', ['1', 'true'], true),
        ])]];
    }

    public static function getContact(Request $r): array
    {
        $id = $r->int('id');
        $contact = Contacts::mustGet($r->userId, $id);
        $today = Dates::todayIn(Users::find($r->userId)['timezone'] ?? null);
        return [200, [
            'contact' => $contact,
            'interactions' => Records::interactions($r->userId, $id, 20),
            'important_dates' => self::withNext(Records::dates($r->userId, $id), $today),
            'memories' => Records::memories($r->userId, ['contactId' => $id, 'limit' => 50]),
            'reminders' => Records::reminders($r->userId, 'pending', $id),
            'insights' => Insights::forContact($r->userId, $id),
        ]];
    }

    public static function createContact(Request $r): array
    {
        $data = $r->body;
        if (empty($data['category_ids'])) {
            $other = self::otherGroupId($r->userId);
            $data['category_ids'] = $other ? [$other] : [];
        }
        return [201, ['contact' => Contacts::create($r->userId, $data)]];
    }

    public static function updateContact(Request $r): array
    {
        return [200, ['contact' => Contacts::update($r->userId, $r->int('id'), $r->body)]];
    }

    public static function archiveContact(Request $r): array
    {
        return [200, ['contact' => Contacts::update($r->userId, $r->int('id'), ['is_archived' => $r->body['archived'] ? 1 : 0])]];
    }

    public static function deleteContact(Request $r): array
    {
        $c = Contacts::remove($r->userId, $r->int('id'));
        Upload::deleteImage($c['profile_picture'] ?? null, $r->userId);
        return [200, ['ok' => true]];
    }

    public static function uploadContactPhoto(Request $r): array
    {
        $id = $r->int('id');
        $current = Contacts::mustGet($r->userId, $id);
        $file = Upload::file($r, 'photo') ?? throw HttpError::badRequest('Please choose a photo.');
        $path = Upload::saveImage($file, $r->userId);
        Contacts::update($r->userId, $id, ['profile_picture' => $path]);
        Upload::deleteImage($current['profile_picture'], $r->userId);
        return [200, ['contact' => Contacts::get($r->userId, $id)]];
    }

    public static function removeContactPhoto(Request $r): array
    {
        $id = $r->int('id');
        $current = Contacts::mustGet($r->userId, $id);
        Contacts::update($r->userId, $id, ['profile_picture' => null]);
        Upload::deleteImage($current['profile_picture'], $r->userId);
        return [200, ['contact' => Contacts::get($r->userId, $id)]];
    }

    /** Import people the user explicitly selected from a contacts file on their device. */
    public static function bulkImport(Request $r): array
    {
        $catIds = !empty($r->body['category_id']) ? Categories::ownedIds($r->userId, [$r->body['category_id']]) : [];
        if (!$catIds) {
            $other = self::otherGroupId($r->userId);
            $catIds = $other ? [$other] : [];
        }
        $existing = [];
        foreach (Contacts::list($r->userId) as $c) $existing[mb_strtolower($c['name'])] = true;
        foreach (Contacts::list($r->userId, ['archived' => true]) as $c) $existing[mb_strtolower($c['name'])] = true;
        $created = $skipped = 0;
        foreach ($r->body['contacts'] as $c) {
            $key = mb_strtolower($c['name']);
            if (isset($existing[$key])) { $skipped++; continue; }
            $phone = !empty($c['phone']) && preg_match('/^[+0-9 ()\-.]{4,40}$/', $c['phone']) ? $c['phone'] : null;
            $email = !empty($c['email']) && filter_var($c['email'], FILTER_VALIDATE_EMAIL) ? strtolower($c['email']) : null;
            Contacts::create($r->userId, ['name' => $c['name'], 'phone' => $phone, 'email' => $email, 'birthday' => $c['birthday'] ?? null, 'category_ids' => $catIds]);
            $existing[$key] = true;
            $created++;
        }
        return [201, ['created' => $created, 'skipped' => $skipped]];
    }

    // ── Automatic contact sync (mobile app) ──
    public static function phoneSync(Request $r): array
    {
        return [200, \App\Services\PhoneSync::sync($r->userId, $r->body)];
    }

    public static function phoneSyncState(Request $r): array
    {
        $deviceId = (string) ($r->query['device_id'] ?? '');
        if (!preg_match('/^[A-Za-z0-9_-]{8,64}$/', $deviceId)) throw HttpError::badRequest('This device could not be identified.');
        return [200, \App\Services\PhoneSync::state($r->userId, $deviceId)];
    }

    public static function phoneDevices(Request $r): array
    {
        return [200, ['devices' => \App\Services\PhoneSync::devices($r->userId)]];
    }

    public static function phoneDisconnect(Request $r): array
    {
        return [200, \App\Services\PhoneSync::disconnect($r->userId, $r->body['device_id'], (bool) $r->body['remove_people'])];
    }

    // ── Interactions ──
    public static function listInteractions(Request $r): array
    {
        $contactId = isset($r->query['contact_id']) && ctype_digit((string) $r->query['contact_id']) ? (int) $r->query['contact_id'] : null;
        $limit = isset($r->query['limit']) && ctype_digit((string) $r->query['limit']) ? (int) $r->query['limit'] : 50;
        return [200, ['interactions' => Records::interactions($r->userId, $contactId, $limit)]];
    }

    public static function createInteraction(Request $r): array
    {
        self::assertOwns($r->userId, $r->body['contact_id']);
        return [201, ['interaction' => Records::createInteraction($r->userId, $r->body)]];
    }

    public static function updateInteraction(Request $r): array
    {
        return [200, ['interaction' => Records::updateInteraction($r->userId, $r->int('id'), $r->body)]];
    }

    public static function deleteInteraction(Request $r): array
    {
        Records::deleteInteraction($r->userId, $r->int('id'));
        return [200, ['ok' => true]];
    }

    // ── Important dates ──
    public static function listDates(Request $r): array
    {
        $today = Dates::todayIn(Users::find($r->userId)['timezone'] ?? null);
        $all = Records::dates($r->userId);
        $dates = self::upcoming($r->userId, $today);
        $within = isset($r->query['within_days']) && ctype_digit((string) $r->query['within_days']) ? (int) $r->query['within_days'] : 0;
        if ($within > 0) $dates = array_values(array_filter($dates, static fn ($d) => $d['next']['daysAway'] <= $within));
        return [200, ['dates' => $dates, 'past' => count($all) - count(self::upcoming($r->userId, $today))]];
    }

    public static function createDate(Request $r): array
    {
        self::assertOwns($r->userId, $r->body['contact_id'] ?? null);
        return [201, ['date' => Records::createDate($r->userId, $r->body)]];
    }

    public static function updateDate(Request $r): array
    {
        self::assertOwns($r->userId, $r->body['contact_id'] ?? null);
        return [200, ['date' => Records::updateDate($r->userId, $r->int('id'), $r->body)]];
    }

    public static function deleteDate(Request $r): array
    {
        Records::deleteDate($r->userId, $r->int('id'));
        return [200, ['ok' => true]];
    }
}
