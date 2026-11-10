<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Dates;
use App\Models\Misc;

/**
 * The user's usual free time (and usually-busy blocks), set by hand. Calendar data, once connected, may only
 * REMOVE availability: an empty calendar never means someone is free to socialise.
 */
final class Availability
{
    public const PRESETS = ['mornings' => ['07:00', '10:00'], 'afternoons' => ['12:00', '15:00'], 'evenings' => ['18:00', '21:00']];

    /** Slots from simple onboarding choices like ['evenings', 'weekends']. */
    public static function slotsFromPresets(array $choices): array
    {
        $slots = [];
        $daily = array_values(array_filter($choices, static fn ($c) => isset(self::PRESETS[$c])));
        foreach ($daily as $c) {
            foreach ([1, 2, 3, 4, 5] as $d) {
                $slots[] = ['day_of_week' => $d, 'start_time' => self::PRESETS[$c][0], 'end_time' => self::PRESETS[$c][1], 'is_available' => true];
            }
        }
        if (in_array('weekends', $choices, true)) {
            foreach ([0, 6] as $d) {
                $slots[] = ['day_of_week' => $d, 'start_time' => '10:00', 'end_time' => '20:00', 'is_available' => true];
            }
        } else {
            foreach ($daily as $c) {
                foreach ([0, 6] as $d) {
                    $slots[] = ['day_of_week' => $d, 'start_time' => self::PRESETS[$c][0], 'end_time' => self::PRESETS[$c][1], 'is_available' => true];
                }
            }
        }
        return $slots;
    }

    private static function periodName(int $minutes): string
    {
        return $minutes < 12 * 60 ? 'this morning' : ($minutes < 17 * 60 ? 'this afternoon' : 'this evening');
    }

    /** ['status' => now|later|none|unknown, 'phrase' => ?string] for today in the user's time zone. */
    public static function todayWindow(int $userId, ?string $tz, array $prefs): array
    {
        if (!empty($prefs['schedule_varies'])) return ['status' => 'unknown', 'phrase' => null];
        $slots = Misc::availability($userId);
        if (!$slots) return ['status' => 'unknown', 'phrase' => null];

        $now = Dates::nowIn($tz);
        $dow = (int) $now->format('w');
        $mins = (int) $now->format('G') * 60 + (int) $now->format('i');
        $today = array_filter($slots, static fn ($s) => (int) $s['day_of_week'] === $dow);
        $busy = array_filter($today, static fn ($s) => !$s['is_available']);
        $free = array_filter($today, static fn ($s) => $s['is_available']);
        $isBusyAt = static function (int $m) use ($busy): bool {
            foreach ($busy as $b) {
                if ($m >= Dates::timeToMinutes($b['start_time']) && $m < Dates::timeToMinutes($b['end_time'])) return true;
            }
            return false;
        };
        // Reserved: once a calendar is connected, subtract its busy blocks here (Calendar::busyBlocks()).
        foreach ($free as $s) {
            if ($mins >= Dates::timeToMinutes($s['start_time']) && $mins < Dates::timeToMinutes($s['end_time']) && !$isBusyAt($mins)) {
                return ['status' => 'now', 'phrase' => 'You usually have some free time ' . self::periodName($mins) . '.'];
            }
        }
        $later = [];
        foreach ($free as $s) {
            $start = Dates::timeToMinutes($s['start_time']);
            if ($start > $mins && !$isBusyAt($start)) $later[] = $start;
        }
        if ($later) {
            return ['status' => 'later', 'phrase' => 'You might have some time ' . self::periodName(min($later)) . '.'];
        }
        return ['status' => 'none', 'phrase' => null];
    }
}
