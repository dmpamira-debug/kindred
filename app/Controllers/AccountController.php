<?php
declare(strict_types=1);

namespace App\Controllers;

use App\Core\Db;
use App\Core\HttpError;
use App\Core\Request;
use App\Core\Session;
use App\Core\Upload;
use App\Models\Categories;
use App\Models\Contacts;
use App\Models\Misc;
use App\Models\Users;
use App\Services\Availability;

/** Profile, preferences, onboarding, notifications, data export and account deletion. */
final class AccountController
{
    public static function show(Request $r): array
    {
        return [200, ['user' => Users::find($r->userId), 'preferences' => Users::preferences($r->userId)]];
    }

    public static function update(Request $r): array
    {
        if (!empty($r->body['email'])) {
            $other = Users::findByEmail($r->body['email']);
            if ($other && (int) $other['id'] !== $r->userId) throw HttpError::conflict('Another account already uses that email.');
        }
        Users::update($r->userId, $r->body);
        return [200, ['user' => Users::find($r->userId)]];
    }

    public static function uploadAvatar(Request $r): array
    {
        $file = Upload::file($r, 'photo') ?? throw HttpError::badRequest('Please choose a photo.');
        $current = Users::find($r->userId);
        $path = Upload::saveImage($file, $r->userId);
        Users::update($r->userId, ['profile_picture' => $path]);
        Upload::deleteImage($current['profile_picture'], $r->userId);
        return [200, ['user' => Users::find($r->userId)]];
    }

    public static function removeAvatar(Request $r): array
    {
        $current = Users::find($r->userId);
        Users::update($r->userId, ['profile_picture' => null]);
        Upload::deleteImage($current['profile_picture'], $r->userId);
        return [200, ['user' => Users::find($r->userId)]];
    }

    public static function changePassword(Request $r): array
    {
        $user = Users::findWithHash($r->userId);
        if (!AuthController::verify($r->body['current_password'], $user['password_hash'])) {
            throw HttpError::unauthorized('Your current password is not correct.');
        }
        Users::update($r->userId, ['password_hash' => AuthController::hash($r->body['new_password'])]);
        Session::destroyAllForUser($r->userId, Session::currentId()); // sign out other devices
        return [200, ['ok' => true]];
    }

    public static function preferences(Request $r): array
    {
        return [200, ['preferences' => Users::updatePreferences($r->userId, $r->body)]];
    }

    /** The short onboarding flow: groups, a few people, usual free time and preferences. */
    public static function onboarding(Request $r): array
    {
        $d = $r->body;
        $byKind = [];
        foreach (Categories::list($r->userId) as $c) $byKind[$c['kind']] ??= $c;
        foreach ($d['people'] as $p) {
            $cat = $byKind[$p['kind']] ?? $byKind['other'] ?? null;
            Contacts::create($r->userId, ['name' => $p['name'], 'category_ids' => $cat ? [$cat['id']] : []]);
        }
        if ($d['availability']) {
            $varies = in_array('varies', $d['availability'], true);
            Misc::replaceAvailability($r->userId, $varies ? [] : Availability::slotsFromPresets($d['availability']));
            Users::updatePreferences($r->userId, ['schedule_varies' => $varies]);
        }
        Users::updatePreferences($r->userId, $d['preferences']);
        Users::update($r->userId, ['onboarding_completed' => 1]);
        return [200, ['ok' => true, 'user' => Users::find($r->userId)]];
    }

    public static function notifications(Request $r): array
    {
        return [200, ['notifications' => Misc::notifications($r->userId), 'unread' => Misc::unreadCount($r->userId)]];
    }

    public static function readNotification(Request $r): array
    {
        Misc::markRead($r->userId, $r->int('id'));
        return [200, ['ok' => true]];
    }

    public static function readAllNotifications(Request $r): array
    {
        Misc::markAllRead($r->userId);
        return [200, ['ok' => true]];
    }

    /** Everything stored about the person, as a JSON download (data portability). */
    public static function export(Request $r): never
    {
        $id = $r->userId;
        $tables = [
            'preferences' => 'SELECT * FROM user_preferences WHERE user_id = ?',
            'groups' => 'SELECT id, name, kind, default_frequency_days FROM relationship_categories WHERE user_id = ?',
            'people' => 'SELECT * FROM contacts WHERE user_id = ?',
            'group_assignments' => 'SELECT a.contact_id, a.category_id FROM contact_category_assignments a JOIN contacts c ON c.id = a.contact_id WHERE c.user_id = ?',
            'interactions' => 'SELECT * FROM interactions WHERE user_id = ?',
            'important_dates' => 'SELECT * FROM important_dates WHERE user_id = ?',
            'memories' => 'SELECT * FROM memories WHERE user_id = ?',
            'reminders' => 'SELECT * FROM reminders WHERE user_id = ?',
            'availability' => 'SELECT * FROM availability WHERE user_id = ?',
            'saved_starters' => 'SELECT * FROM saved_starters WHERE user_id = ?',
            'custom_questions' => 'SELECT id, game_id, question_text, answer_options, correct_answer FROM questions WHERE owner_user_id = ?',
            'game_history' => 'SELECT * FROM game_plays WHERE user_id = ?',
        ];
        $out = ['exported_at' => gmdate('Y-m-d\TH:i:s\Z'), 'account' => Users::find($id)];
        foreach ($tables as $key => $sql) $out[$key] = Db::all($sql, [$id]);
        \App\Core\Response::json($out, 200, ['Content-Disposition' => 'attachment; filename="my-kindred-data.json"']);
    }

    public static function delete(Request $r): array
    {
        $user = Users::findWithHash($r->userId);
        if (!AuthController::verify($r->body['password'], $user['password_hash'])) {
            throw HttpError::unauthorized('That password is not correct.');
        }
        Users::remove($r->userId); // cascades to all of the person's data
        Session::destroyAllForUser($r->userId);
        Upload::deleteUserFolder($r->userId);
        Session::logout();
        return [200, ['ok' => true]];
    }
}
