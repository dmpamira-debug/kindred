<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Dates;
use App\Core\Db;
use App\Models\Misc;
use App\Models\Users;

/**
 * Gentle in-app notifications from reminders, dates, follow-ups and reconnect suggestions.
 * Every notification has a dedupe key, so running this repeatedly never creates duplicates.
 * Email and browser push are prepared as channels but not implemented in this version.
 */
final class Notifications
{
    private static function notify(int $userId, string $title, string $message, string $type, ?string $link, ?string $key): bool
    {
        return Misc::notify($userId, $title, $message, $type, $link, $key);
        // Future channels: email (SMTP_HOST) and web push (VAPID keys) would be delivered here.
    }

    public static function runForUser(int $userId): int
    {
        $user = Users::find($userId);
        if (!$user) return 0;
        $prefs = Users::preferences($userId);
        if (!$prefs['notifications_enabled'] || Dates::inQuietHours($prefs, $user['timezone'])) return 0;

        $created = 0;
        $data = Suggestions::build($userId);
        foreach ($data['suggestions'] as $s) {
            $link = isset($s['contact']['id']) ? "contact-profile.html?id={$s['contact']['id']}" : 'reconnect.html';
            if ($s['type'] === 'reminder' && $prefs['notify_reminders']) {
                $r = Db::one('SELECT id, reminder_date, notified_at FROM reminders WHERE id = ?', [$s['reminder_id']]);
                if ($r && !$r['notified_at'] && Dates::parseUtc($r['reminder_date'])->getTimestamp() <= time()) {
                    $key = "reminder:{$r['id']}:" . Dates::parseUtc($r['reminder_date'])->getTimestamp();
                    if (self::notify($userId, 'Reminder', $s['title'], 'reminder', $link, $key)) $created++;
                    Db::exec('UPDATE reminders SET notified_at = UTC_TIMESTAMP() WHERE id = ?', [$r['id']]);
                }
            } elseif (($s['type'] === 'birthday' || $s['type'] === 'date') && $prefs['notify_dates']) {
                $d = Db::one('SELECT reminder_enabled, reminder_days_before FROM important_dates WHERE id = ?', [$s['date_id']]);
                if ($d && $d['reminder_enabled'] && $s['days_away'] <= $d['reminder_days_before']) {
                    $key = $s['key'] . ':' . ($s['days_away'] === 0 ? 'day' : 'before');
                    if (self::notify($userId, $s['type'] === 'birthday' ? 'Birthday coming up' : 'Important date', $s['title'], 'date', $link, $key)) $created++;
                }
            } elseif ($s['type'] === 'followup' && $prefs['notify_followups']) {
                if (self::notify($userId, 'A gentle follow-up', $s['title'], 'followup', $link, $s['key'])) $created++;
            }
        }

        // At most one reconnect digest per local day, and only during the person's usual free time if they set it.
        $reconnects = array_values(array_filter($data['suggestions'], static fn ($s) => $s['type'] === 'reconnect'));
        $timingOk = in_array($data['availability']['status'], ['unknown', 'now'], true);
        if ($prefs['notify_reconnect'] && $prefs['gentle_reminders'] && $reconnects && $timingOk) {
            $names = array_map(static fn ($s) => Suggestions::shortName($s['contact']['name']), array_slice($reconnects, 0, 3));
            $list = count($names) === 1 ? $names[0] : implode(', ', array_slice($names, 0, -1)) . ' or ' . end($names);
            $phrase = $data['availability']['phrase'] ? $data['availability']['phrase'] . ' ' : '';
            if (self::notify($userId, 'Someone you might reconnect with', "{$phrase}Would you like to reach out to $list?", 'reconnect',
                'reconnect.html', 'reconnect:' . Dates::todayIn($user['timezone']))) {
                $created++;
            }
        }
        return $created;
    }

    public static function runAll(): int
    {
        $ids = array_column(Db::all(
            'SELECT u.id FROM users u JOIN user_preferences p ON p.user_id = u.id WHERE p.notifications_enabled = 1 AND u.onboarding_completed = 1'
        ), 'id');
        $total = 0;
        foreach ($ids as $id) {
            try {
                $total += self::runForUser((int) $id);
            } catch (\Throwable $e) {
                error_log("[notifications] user $id: " . $e->getMessage());
            }
        }
        return $total;
    }
}
