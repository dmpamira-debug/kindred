<?php
declare(strict_types=1);

namespace App\Controllers;

use App\Core\Dates;
use App\Core\Db;
use App\Core\HttpError;
use App\Core\Request;
use App\Core\Upload;
use App\Models\Contacts;
use App\Models\Misc;
use App\Models\Records;
use App\Models\Users;
use App\Services\Calendar;
use App\Services\Insights;
use App\Services\Notifications;
use App\Services\Starters;
use App\Services\Suggestions;

/** Reconnect (suggestions, reminders, availability), memories, conversation starters, dashboard and insights. */
final class ConnectController
{
    private static function greeting(int $hour): string
    {
        return match (true) {
            $hour < 5 => 'Hello',
            $hour < 12 => 'Good morning',
            $hour < 17 => 'Good afternoon',
            default => 'Good evening',
        };
    }

    private static function assertOwns(int $userId, mixed $contactId): void
    {
        if ($contactId && !Contacts::owns($userId, (int) $contactId)) throw HttpError::notFound('That person is not in your circle.');
    }

    public static function dashboard(Request $r): array
    {
        $uid = $r->userId;
        try {
            Notifications::runForUser($uid); // due in-app notifications right away; the scheduler also does this
        } catch (\Throwable $e) {
            error_log('[dashboard] notifications: ' . $e->getMessage());
        }
        $user = Users::find($uid);
        $built = Suggestions::build($uid);
        $prefs = $built['prefs'];
        $suggestions = $built['suggestions'];
        $today = Dates::todayIn($user['timezone']);
        $dates = array_values(array_filter(CircleController::upcoming($uid, $today), static fn ($d) => $d['next']['daysAway'] <= 30));
        $reminderCount = count(array_filter($suggestions, static fn ($s) => $s['type'] === 'reminder'));
        $first = explode(' ', trim($user['name']))[0];

        return [200, [
            'greeting' => self::greeting((int) Dates::nowIn($user['timezone'])->format('G')) . ", $first!",
            'tagline' => 'Let’s make time for the people who matter.',
            'availability_hint' => $built['paused'] ? null : $built['availability']['phrase'],
            'paused' => $built['paused'],
            'paused_until' => $built['paused_until'],
            'onboarding_completed' => (bool) $user['onboarding_completed'],
            'suggestions' => array_slice($suggestions, 0, (int) $prefs['max_daily_suggestions'] + $reminderCount),
            'total_suggestions' => count($suggestions),
            'upcoming_dates' => array_slice($dates, 0, 6),
            'overview' => [
                'circle_size' => count(Contacts::list($uid)),
                'contacted_last_30_days' => (int) Db::value(
                    'SELECT COUNT(DISTINCT contact_id) FROM interactions WHERE user_id = ? AND interaction_date >= UTC_TIMESTAMP() - INTERVAL 30 DAY', [$uid]
                ),
                'upcoming_birthdays' => count(array_filter($dates, static fn ($d) => $d['date_type'] === 'birthday')),
                'reconnect_suggestions' => count(array_filter($suggestions, static fn ($s) => $s['type'] === 'reconnect')),
            ],
            'recent_memories' => Records::memories($uid, ['limit' => 3]),
            'upcoming_reminders' => array_slice(Records::reminders($uid, 'pending'), 0, 5),
            'unread_notifications' => Misc::unreadCount($uid),
            'games_enabled' => (bool) $prefs['games_enabled'],
            'conversation_suggestions' => (bool) $prefs['conversation_suggestions'],
        ]];
    }

    public static function overviewInsights(Request $r): array
    {
        return [200, Insights::overview($r->userId)];
    }

    // ── Suggestions ──
    public static function listSuggestions(Request $r): array
    {
        $d = Suggestions::build($r->userId);
        return [200, ['suggestions' => $d['suggestions'], 'paused' => $d['paused'], 'paused_until' => $d['paused_until'], 'availability_hint' => $d['availability']['phrase']]];
    }

    public static function respondSuggestion(Request $r): array
    {
        if (!Suggestions::respond($r->userId, $r->body['key'], $r->body['action'], $r->body['days'] ?? null)) {
            throw HttpError::badRequest('That suggestion could not be updated.');
        }
        return [200, ['ok' => true]];
    }

    public static function pauseSuggestions(Request $r): array
    {
        $days = (int) $r->body['days'];
        $prefs = Users::updatePreferences($r->userId, ['paused_until' => $days > 0 ? Dates::utcNow("+$days days") : null]);
        return [200, ['paused_until' => $prefs['paused_until']]];
    }

    // ── Reminders ──
    public static function listReminders(Request $r): array
    {
        $status = in_array($r->query['status'] ?? '', ['pending', 'done', 'dismissed', 'all'], true) ? $r->query['status'] : 'pending';
        return [200, ['reminders' => Records::reminders($r->userId, $status)]];
    }

    public static function createReminder(Request $r): array
    {
        self::assertOwns($r->userId, $r->body['contact_id'] ?? null);
        return [201, ['reminder' => Records::createReminder($r->userId, $r->body)]];
    }

    public static function updateReminder(Request $r): array
    {
        self::assertOwns($r->userId, $r->body['contact_id'] ?? null);
        return [200, ['reminder' => Records::updateReminder($r->userId, $r->int('id'), $r->body)]];
    }

    public static function postponeReminder(Request $r): array
    {
        $rem = Records::reminder($r->userId, $r->int('id')) ?? throw HttpError::notFound('That reminder was not found.');
        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $at = Dates::parseUtc($rem['reminder_date']);
        $base = $at > $now ? $at : $now;
        $when = $base->modify('+' . (int) $r->body['days'] . ' days')->format('Y-m-d H:i:s');
        return [200, ['reminder' => Records::updateReminder($r->userId, (int) $rem['id'], ['reminder_date' => $when, 'status' => 'pending'])]];
    }

    public static function deleteReminder(Request $r): array
    {
        Records::deleteReminder($r->userId, $r->int('id'));
        return [200, ['ok' => true]];
    }

    // ── Availability ──
    public static function getAvailability(Request $r): array
    {
        $prefs = Users::preferences($r->userId);
        return [200, ['slots' => Misc::availability($r->userId), 'schedule_varies' => (bool) $prefs['schedule_varies'], 'calendars' => Calendar::status()]];
    }

    public static function setAvailability(Request $r): array
    {
        $slots = Misc::replaceAvailability($r->userId, $r->body['slots']);
        if (array_key_exists('schedule_varies', $r->body)) Users::updatePreferences($r->userId, ['schedule_varies' => $r->body['schedule_varies']]);
        return [200, ['slots' => $slots, 'schedule_varies' => (bool) Users::preferences($r->userId)['schedule_varies']]];
    }

    // ── Memories ──
    public static function listMemories(Request $r): array
    {
        $q = $r->query;
        $id = static fn ($k) => isset($q[$k]) && ctype_digit((string) $q[$k]) ? (int) $q[$k] : null;
        return [200, ['memories' => Records::memories($r->userId, [
            'contactId' => $id('contact_id'), 'categoryId' => $id('category_id'),
            'search' => is_string($q['q'] ?? null) ? mb_substr(trim($q['q']), 0, 100) : '',
        ])]];
    }

    private static function assertMemoryRefs(int $userId, array $d): void
    {
        self::assertOwns($userId, $d['contact_id'] ?? null);
        if (!empty($d['category_id']) && !\App\Models\Categories::get($userId, (int) $d['category_id'])) {
            throw HttpError::notFound('That group was not found.');
        }
    }

    public static function createMemory(Request $r): array
    {
        self::assertMemoryRefs($r->userId, $r->body);
        $data = $r->body;
        unset($data['remove_image']);
        $file = Upload::file($r, 'image');
        if ($file) $data['image_path'] = Upload::saveImage($file, $r->userId);
        return [201, ['memory' => Records::createMemory($r->userId, $data)]];
    }

    public static function updateMemory(Request $r): array
    {
        $id = $r->int('id');
        $current = Records::memory($r->userId, $id) ?? throw HttpError::notFound('That memory was not found.');
        self::assertMemoryRefs($r->userId, $r->body);
        $data = $r->body;
        $remove = !empty($data['remove_image']);
        unset($data['remove_image']);
        $file = Upload::file($r, 'image');
        if ($file) $data['image_path'] = Upload::saveImage($file, $r->userId);
        elseif ($remove) $data['image_path'] = null;
        $memory = Records::updateMemory($r->userId, $id, $data);
        if (array_key_exists('image_path', $data) && $current['image_path'] && $current['image_path'] !== $data['image_path']) {
            Upload::deleteImage($current['image_path'], $r->userId);
        }
        return [200, ['memory' => $memory]];
    }

    public static function deleteMemory(Request $r): array
    {
        $row = Records::deleteMemory($r->userId, $r->int('id'));
        Upload::deleteImage($row['image_path'], $r->userId);
        return [200, ['ok' => true]];
    }

    // ── Conversation starters ──
    public static function getStarter(Request $r): array
    {
        $q = $r->valid;
        $kind = ($q['kind'] ?? null) === 'any' ? null : ($q['kind'] ?? null);
        self::assertOwns($r->userId, $q['contact_id'] ?? null);
        return [200, ['starter' => Starters::get($r->userId, $q['contact_id'] ?? null, $kind, $q['depth'], $q['exclude'])]];
    }

    public static function listSavedStarters(Request $r): array
    {
        return [200, ['starters' => Misc::savedStarters($r->userId)]];
    }

    public static function saveStarter(Request $r): array
    {
        self::assertOwns($r->userId, $r->body['contact_id'] ?? null);
        return [201, ['starter' => Misc::saveStarter($r->userId, $r->body['text'], $r->body['contact_id'] ?? null, (bool) $r->body['is_useful'])]];
    }

    public static function updateSavedStarter(Request $r): array
    {
        Misc::updateSavedStarter($r->userId, $r->int('id'), (bool) $r->body['is_useful']);
        return [200, ['ok' => true]];
    }

    public static function deleteSavedStarter(Request $r): array
    {
        Misc::deleteSavedStarter($r->userId, $r->int('id'));
        return [200, ['ok' => true]];
    }
}
