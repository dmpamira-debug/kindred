<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Dates;
use App\Core\Db;
use App\Models\Contacts;
use App\Models\Misc;
use App\Models\Records;
use App\Models\Users;

/**
 * Rules-based reconnect engine. Every generated suggestion has source 'suggestion' and a `basis` sentence saying
 * which of the user's own records it came from, so the interface can clearly separate facts from suggestions.
 * It never contacts anyone; it only proposes.
 */
final class Suggestions
{
    private const DATE_WINDOW_DAYS = 14;

    /** The name as the user wrote it, up to two words ("Mama Grace", "Pastor Eric"). */
    public static function shortName(string $name): string
    {
        return implode(' ', array_slice(preg_split('/\s+/', trim($name)) ?: [$name], 0, 2));
    }

    private static function contactRef(?array $c): ?array
    {
        if (!$c) return null;
        return [
            'id' => $c['id'], 'name' => $c['name'], 'profile_picture' => $c['profile_picture'], 'avatar_seed' => $c['avatar_seed'],
            'phone' => $c['phone'], 'email' => $c['email'], 'preferred_contact_method' => $c['preferred_contact_method'],
        ];
    }

    private static function reconnectTitle(array $c, int $daysSince, bool $hasHistory, int $seed): string
    {
        $n = self::shortName($c['name']);
        if (!$hasHistory) return "You haven't recorded a conversation with $n yet. Would you like to say hello?";
        $options = [
            "You haven't spoken to $n in a while.",
            "It might be a nice time to check in with $n.",
            "Perhaps today would be a good day to reach out to $n.",
        ];
        if ($daysSince >= 21 && $daysSince < 60) $options[] = "You haven't checked in with $n for about " . (int) round($daysSince / 7) . ' weeks.';
        return $options[$seed % count($options)];
    }

    private static function dateTitle(array $d, array $occ): string
    {
        $what = $d['date_type'] === 'birthday' && $d['contact_name'] ? self::shortName($d['contact_name']) . "'s birthday" : $d['title'];
        $turning = ($d['date_type'] === 'birthday' && $occ['years'] && $d['birthday_has_year']) ? " (turning {$occ['years']})" : '';
        return match ($occ['daysAway']) {
            0 => "$what is today$turning.",
            1 => "$what is tomorrow$turning.",
            default => "$what is coming up in {$occ['daysAway']} days$turning.",
        };
    }

    /** All current suggestions for a user. */
    public static function build(int $userId): array
    {
        $user = Users::find($userId);
        $tz = $user['timezone'];
        $prefs = Users::preferences($userId);
        $today = Dates::todayIn($tz);
        $paused = !empty($prefs['paused_until']) && Dates::parseUtc($prefs['paused_until'])->getTimestamp() > time();
        $hidden = Misc::hiddenKeys($userId);
        $window = Availability::todayWindow($userId, $tz, $prefs);

        $contacts = Contacts::list($userId);
        $byId = array_column($contacts, null, 'id');
        $out = [];

        // 1. The user's own reminders that are due today or overdue (user-created, not generated).
        $endOfToday = Dates::nowIn($tz)->setTime(23, 59, 59)->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
        $due = Db::all(
            "SELECT r.* FROM reminders r LEFT JOIN contacts c ON c.id = r.contact_id
              WHERE r.user_id = ? AND r.status = 'pending' AND r.reminder_date <= ? AND (c.id IS NULL OR c.is_archived = 0)
              ORDER BY r.reminder_date",
            [$userId, $endOfToday]
        );
        foreach ($due as $r) {
            $overdue = Dates::daysBetween(Dates::localDay($r['reminder_date'], $tz), $today);
            $out[] = [
                'key' => "reminder:{$r['id']}", 'type' => 'reminder', 'source' => 'reminder', 'reminder_id' => $r['id'],
                'title' => $r['title'], 'contact' => self::contactRef($byId[$r['contact_id']] ?? null),
                'basis' => $overdue > 0 ? 'A reminder you set for ' . Dates::agoPhrase($overdue) . '.' : 'A reminder you set for today.',
                'score' => 100 + min($overdue, 10),
            ];
        }

        // 2. Upcoming birthdays and important dates.
        foreach (Records::dates($userId) as $d) {
            if ($d['date_type'] === 'birthday' && !$prefs['birthday_reminders']) continue;
            $occ = Dates::nextOccurrence($d['event_date'], (bool) $d['recurring'], $today, $d['birthday_has_year'] !== 0);
            if (!$occ || $occ['daysAway'] < 0 || $occ['daysAway'] > self::DATE_WINDOW_DAYS) continue;
            $key = "date:{$d['id']}:{$occ['date']}";
            if (isset($hidden[$key])) continue;
            $out[] = [
                'key' => $key, 'type' => $d['date_type'] === 'birthday' ? 'birthday' : 'date', 'source' => 'suggestion', 'date_id' => $d['id'],
                'title' => self::dateTitle($d, $occ), 'contact' => self::contactRef($byId[$d['contact_id']] ?? null),
                'occurs_on' => $occ['date'], 'days_away' => $occ['daysAway'],
                'basis' => $d['date_type'] === 'birthday' ? 'From the birthday saved on their profile.' : 'From an important date you saved.',
                'score' => 90 - $occ['daysAway'] * 4,
            ];
        }

        // 3. Follow-ups on things people mentioned (memories with a follow-up date).
        $followups = Db::all(
            'SELECT m.* FROM memories m JOIN contacts c ON c.id = m.contact_id
              WHERE m.user_id = ? AND m.follow_up_done = 0 AND m.follow_up_date IS NOT NULL AND m.follow_up_date <= ? AND c.is_archived = 0
              ORDER BY m.follow_up_date',
            [$userId, $today]
        );
        foreach ($followups as $m) {
            $key = "followup:{$m['id']}";
            if (isset($hidden[$key]) || !isset($byId[$m['contact_id']])) continue;
            $c = $byId[$m['contact_id']];
            $out[] = [
                'key' => $key, 'type' => 'followup', 'source' => 'suggestion', 'memory_id' => $m['id'], 'contact' => self::contactRef($c),
                'title' => 'You noted: "' . rtrim($m['title'], '.!') . '". It could be a nice moment to ask ' . self::shortName($c['name']) . ' how things went.',
                'basis' => 'From a memory you recorded on ' . Dates::shortDay($m['memory_date']) . '.',
                'score' => 75,
            ];
        }

        if (!$paused && $prefs['gentle_reminders']) {
            // 4. Reconnect suggestions based on the rhythm the user chose for each person.
            $lastByContact = [];
            foreach ($contacts as $c) {
                $hasHistory = !empty($c['last_interaction_at']);
                $lastDay = Dates::localDay($hasHistory ? $c['last_interaction_at'] : $c['created_at'], $tz);
                $daysSince = Dates::daysBetween($lastDay, $today);
                $lastByContact[$c['id']] = $hasHistory ? $daysSince : null;
                // People synced from a phone that the user hasn't sorted into a group (or given a rhythm) are
                // just part of the address book: no reconnect nudges for them.
                if (($c['source'] ?? 'manual') === 'phone' && !$c['categories'] && !$c['preferred_contact_frequency'] && !$c['is_priority']) continue;
                $freq = (int) $c['effective_frequency'];
                $key = "reconnect:{$c['id']}";
                if (isset($hidden[$key])) continue;
                $threshold = $hasHistory ? $freq : min($freq, 7);
                if ($daysSince < $threshold) continue;
                $ratio = $daysSince / max(1, $freq);
                $out[] = [
                    'key' => $key, 'type' => 'reconnect', 'source' => 'suggestion', 'contact' => self::contactRef($c),
                    'title' => self::reconnectTitle($c, $daysSince, $hasHistory, $c['id'] + $daysSince),
                    'basis' => ($hasHistory ? 'Last recorded conversation ' : 'Added to your circle ') . Dates::agoPhrase($daysSince)
                        . ". You'd like to stay in touch " . Dates::frequencyLabel($freq) . '.',
                    'days_since' => $hasHistory ? $daysSince : null,
                    'score' => ($hasHistory ? 40 : 30) + min($ratio, 4) * 10 + ($c['is_priority'] ? 12 : 0),
                ];
            }

            // 5. A whole group that hasn't been in touch recently (at most one).
            $cats = Db::all("SELECT id, name, kind FROM relationship_categories WHERE user_id = ? AND kind <> 'other' ORDER BY sort_order", [$userId]);
            foreach ($cats as $cat) {
                $members = array_filter($contacts, static fn ($c) => in_array($cat['id'], array_column($c['categories'], 'id'), true));
                if (count($members) < 2) continue;
                $allQuiet = true;
                foreach ($members as $c) {
                    if ($lastByContact[$c['id']] === null || $lastByContact[$c['id']] < 30) { $allQuiet = false; break; }
                }
                $key = "group:{$cat['id']}";
                if (!$allQuiet || isset($hidden[$key])) continue;
                $out[] = [
                    'key' => $key, 'type' => 'group', 'source' => 'suggestion', 'category' => $cat,
                    'title' => "You haven't spent time with your " . mb_strtolower($cat['name']) . ' recently. Maybe plan something together?',
                    'basis' => "No recorded conversations with anyone in \"{$cat['name']}\" for over a month.",
                    'score' => 35,
                ];
                break;
            }
        }

        usort($out, static fn ($a, $b) => $b['score'] <=> $a['score']);
        // Gently attach the user's usual free time to the most relevant person-focused suggestion.
        if ($window['phrase']) {
            foreach ($out as &$s) {
                if ($s['type'] === 'reconnect' || $s['type'] === 'followup') { $s['time_hint'] = $window['phrase']; break; }
            }
            unset($s);
        }
        return ['suggestions' => $out, 'paused' => $paused, 'paused_until' => $prefs['paused_until'], 'availability' => $window, 'prefs' => $prefs];
    }

    /** Records the user's response to a suggestion. Returns false for keys we don't recognise. */
    public static function respond(int $userId, string $key, string $action, ?int $days = null): bool
    {
        if (!preg_match('/^(reconnect|date|followup|group|reminder):(\d+)(?::(\d{4}-\d{2}-\d{2}))?$/', $key, $m)) return false;
        [, $type, $idStr] = $m;
        $occDate = $m[3] ?? null;
        $id = (int) $idStr;

        if ($type === 'reminder') {
            if ($action === 'done') Records::updateReminder($userId, $id, ['status' => 'done']);
            elseif ($action === 'dismissed') Records::updateReminder($userId, $id, ['status' => 'dismissed']);
            else Records::updateReminder($userId, $id, ['reminder_date' => Dates::utcNow('+' . max(1, $days ?? 1) . ' days')]);
            return true;
        }
        if ($type === 'followup' && ($action === 'done' || $action === 'dismissed')) {
            Db::exec('UPDATE memories SET follow_up_done = 1 WHERE id = ? AND user_id = ?', [$id, $userId]);
            return true;
        }
        if ($action === 'snoozed') {
            $until = Dates::utcNow('+' . max(1, min($days ?? 1, 60)) . ' days');
        } elseif ($type === 'date' && $occDate) {
            $until = (new \DateTimeImmutable($occDate, new \DateTimeZone('UTC')))->modify('+2 days')->format('Y-m-d H:i:s');
        } elseif ($type === 'reconnect') {
            $c = Contacts::get($userId, $id);
            $until = Dates::utcNow('+' . max(3, (int) round(($c ? (int) $c['effective_frequency'] : 14) / 2)) . ' days');
        } else {
            $until = Dates::utcNow('+14 days');
        }
        Misc::setFeedback($userId, $key, $action, $until);
        return true;
    }
}
