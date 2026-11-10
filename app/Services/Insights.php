<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Dates;
use App\Core\Db;
use App\Models\Contacts;
use App\Models\Users;

/**
 * Neutral, private observations built ONLY from interactions the user recorded themselves.
 * No scores, no rankings, no claims about what happened outside the app.
 */
final class Insights
{
    private const WINDOW_DAYS = 180;

    public static function forContact(int $userId, int $contactId): array
    {
        $contact = Contacts::mustGet($userId, $contactId);
        $user = Users::find($userId);
        $rows = Db::all(
            'SELECT interaction_type, initiated_by, is_meaningful, interaction_date FROM interactions
              WHERE user_id = ? AND contact_id = ? AND interaction_date >= UTC_TIMESTAMP() - INTERVAL ? DAY',
            [$userId, $contactId, self::WINDOW_DAYS]
        );
        $n = Suggestions::shortName($contact['name']);
        $insights = [];
        $known = array_values(array_filter($rows, static fn ($r) => in_array($r['initiated_by'], ['me', 'them', 'mutual'], true)));
        if (count($known) >= 3) {
            $me = count(array_filter($known, static fn ($r) => $r['initiated_by'] === 'me'));
            $them = count(array_filter($known, static fn ($r) => $r['initiated_by'] === 'them'));
            $text = match (true) {
                $me / count($known) >= 0.7 => "You have initiated most of your recent recorded conversations with $n.",
                $them / count($known) >= 0.7 => "$n has started most of your recent recorded conversations.",
                default => "You and $n have both initiated contact recently.",
            };
            $insights[] = ['kind' => 'initiation', 'text' => $text, 'basis' => 'Based on ' . count($known) . ' conversations where you noted who reached out, in the last 6 months.'];
        }
        $today = Dates::todayIn($user['timezone']);
        if ($contact['last_met_at']) {
            if (Dates::daysBetween(Dates::localDay($contact['last_met_at'], $user['timezone']), $today) >= 90) {
                $insights[] = ['kind' => 'in_person', 'text' => "You have not recorded an in-person meeting with $n in several months.", 'basis' => 'Based on the meetings you recorded.'];
            }
        } elseif (count($rows) >= 3) {
            $insights[] = ['kind' => 'in_person', 'text' => "You have not recorded an in-person meeting with $n yet.", 'basis' => 'Based on the meetings you recorded.'];
        }
        $meaningful = count(array_filter($rows, static fn ($r) => $r['is_meaningful']));
        if ($meaningful >= 2) {
            $insights[] = ['kind' => 'meaningful', 'text' => "You marked $meaningful recent conversations with $n as meaningful.", 'basis' => 'From your own notes.'];
        }
        return [
            'insights' => $insights,
            'counts' => ['recorded_last_6_months' => count($rows), 'with_known_initiator' => count($known)],
            'note' => 'These observations only reflect what you have recorded in the app.',
        ];
    }

    public static function overview(int $userId): array
    {
        $user = Users::find($userId);
        $tz = Dates::tz($user['timezone']);
        $rows = Db::all(
            'SELECT contact_id, interaction_type, interaction_date, is_meaningful FROM interactions WHERE user_id = ? AND interaction_date >= UTC_TIMESTAMP() - INTERVAL ? DAY',
            [$userId, self::WINDOW_DAYS]
        );
        $months = [];
        $start = Dates::nowIn($user['timezone'])->modify('first day of this month')->setTime(0, 0);
        for ($i = 5; $i >= 0; $i--) {
            $m = $start->modify("-$i months");
            $months[$m->format('Y-m')] = ['key' => $m->format('Y-m'), 'label' => $m->format('M'), 'count' => 0, 'in_person' => 0];
        }
        $byType = ['call' => 0, 'message' => 0, 'video' => 0, 'in_person' => 0, 'other' => 0];
        $weekend = 0;
        $recent = [];
        $cutoff = time() - 30 * 86400;
        foreach ($rows as $r) {
            $local = Dates::parseUtc($r['interaction_date'])->setTimezone($tz);
            $k = $local->format('Y-m');
            if (isset($months[$k])) {
                $months[$k]['count']++;
                if ($r['interaction_type'] === 'in_person') $months[$k]['in_person']++;
            }
            $byType[$r['interaction_type']] = ($byType[$r['interaction_type']] ?? 0) + 1;
            if (in_array((int) $local->format('w'), [0, 6], true)) $weekend++;
            if ($local->getTimestamp() > $cutoff) $recent[$r['contact_id']] = true;
        }
        $months = array_values($months);
        $patterns = [];
        if (count($rows) >= 10) {
            $share = $weekend / count($rows);
            if ($share > 0.5) $patterns[] = 'You tend to record more of your conversations at weekends.';
            elseif ($share < 0.15) $patterns[] = 'Most of your recorded conversations happen during the week.';
            $busiest = $months;
            usort($busiest, static fn ($a, $b) => $b['count'] <=> $a['count']);
            $avg = count($rows) / count($months);
            if ($busiest[0]['count'] >= $avg * 1.6 && $busiest[0]['count'] >= 5) {
                $patterns[] = 'You recorded more conversations than usual in ' . (new \DateTimeImmutable($busiest[0]['key'] . '-01'))->format('F') . '.';
            }
            $meaningful = count(array_filter($rows, static fn ($r) => $r['is_meaningful']));
            if ($meaningful) $patterns[] = "You marked $meaningful conversations as meaningful in the last 6 months.";
        }
        return [
            'months' => $months, 'by_type' => $byType, 'total_recorded' => count($rows), 'people_last_30_days' => count($recent),
            'patterns' => $patterns, 'note' => 'Insights are private and only reflect what you have recorded.',
        ];
    }
}
