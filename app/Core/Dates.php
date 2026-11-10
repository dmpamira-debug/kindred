<?php
declare(strict_types=1);

namespace App\Core;

use DateTimeImmutable;
use DateTimeZone;

/** Time zone aware date helpers. Calendar dates are "YYYY-MM-DD" strings; moments are UTC. */
final class Dates
{
    public static function isValidTimezone(?string $tz): bool
    {
        return is_string($tz) && $tz !== '' && in_array($tz, DateTimeZone::listIdentifiers(DateTimeZone::ALL_WITH_BC), true);
    }

    public static function tz(?string $tz): DateTimeZone
    {
        return new DateTimeZone(self::isValidTimezone($tz) ? $tz : 'UTC');
    }

    public static function nowIn(?string $tz): DateTimeImmutable
    {
        return new DateTimeImmutable('now', self::tz($tz));
    }

    public static function todayIn(?string $tz): string
    {
        return self::nowIn($tz)->format('Y-m-d');
    }

    /** Whole calendar days from $from to $to (both YYYY-MM-DD). */
    public static function daysBetween(string $from, string $to): int
    {
        $a = new DateTimeImmutable($from . ' 00:00:00', new DateTimeZone('UTC'));
        $b = new DateTimeImmutable($to . ' 00:00:00', new DateTimeZone('UTC'));
        return (int) round(($b->getTimestamp() - $a->getTimestamp()) / 86400);
    }

    private static function isLeap(int $y): bool
    {
        return ($y % 4 === 0 && $y % 100 !== 0) || $y % 400 === 0;
    }

    /**
     * Next occurrence of a date on or after $today. Yearly dates roll forward (29 Feb -> 28 Feb in other years).
     * Returns ['date' => ..., 'daysAway' => n, 'years' => anniversary count or null].
     */
    public static function nextOccurrence(?string $event, bool $recurring, string $today, bool $hasYear = true): ?array
    {
        if (!$event) return null;
        [$ey, $em, $ed] = array_map('intval', explode('-', substr($event, 0, 10)));
        if (!$recurring) {
            return ['date' => substr($event, 0, 10), 'daysAway' => self::daysBetween($today, substr($event, 0, 10)), 'years' => null];
        }
        $ty = (int) substr($today, 0, 4);
        $build = static function (int $year) use ($em, $ed): string {
            $day = ($em === 2 && $ed === 29 && !self::isLeap($year)) ? 28 : $ed;
            return sprintf('%04d-%02d-%02d', $year, $em, $day);
        };
        $candidate = $build($ty);
        if ($candidate < $today) $candidate = $build($ty + 1);
        $occYear = (int) substr($candidate, 0, 4);
        return [
            'date' => $candidate,
            'daysAway' => self::daysBetween($today, $candidate),
            'years' => ($hasYear && $ey > 1900) ? $occYear - $ey : null,
        ];
    }

    /** A stored UTC moment ("2026-11-10T09:00:00Z" or "2026-11-10 09:00:00") as the user's local calendar day. */
    public static function localDay(string $utc, ?string $tz): string
    {
        return self::parseUtc($utc)->setTimezone(self::tz($tz))->format('Y-m-d');
    }

    public static function parseUtc(string $utc): DateTimeImmutable
    {
        return new DateTimeImmutable(rtrim(str_replace('T', ' ', $utc), 'Z'), new DateTimeZone('UTC'));
    }

    public static function utcNow(string $modify = ''): string
    {
        $d = new DateTimeImmutable('now', new DateTimeZone('UTC'));
        return ($modify ? $d->modify($modify) : $d)->format('Y-m-d H:i:s');
    }

    public static function iso(string $mysqlUtc): string
    {
        return str_replace(' ', 'T', $mysqlUtc) . 'Z';
    }

    public static function timeToMinutes(string $t): int
    {
        $p = explode(':', $t);
        return (int) $p[0] * 60 + (int) ($p[1] ?? 0);
    }

    /** Whether the user's local time is inside their quiet hours (handles ranges over midnight). */
    public static function inQuietHours(array $prefs, ?string $tz): bool
    {
        if (empty($prefs['quiet_start']) || empty($prefs['quiet_end'])) return false;
        $now = self::nowIn($tz);
        $mins = (int) $now->format('G') * 60 + (int) $now->format('i');
        $start = self::timeToMinutes($prefs['quiet_start']);
        $end = self::timeToMinutes($prefs['quiet_end']);
        if ($start === $end) return false;
        return $start < $end ? ($mins >= $start && $mins < $end) : ($mins >= $start || $mins < $end);
    }

    public static function agoPhrase(int $days): string
    {
        return match (true) {
            $days <= 0 => 'today',
            $days === 1 => 'yesterday',
            $days < 7 => "$days days ago",
            $days < 14 => 'about a week ago',
            $days < 30 => 'about ' . (int) round($days / 7) . ' weeks ago',
            $days < 60 => 'about a month ago',
            $days < 365 => 'about ' . (int) round($days / 30) . ' months ago',
            default => 'over a year ago',
        };
    }

    public static function frequencyLabel(?int $days): string
    {
        return match (true) {
            !$days => 'no set rhythm',
            $days <= 4 => 'every few days',
            $days <= 7 => 'weekly',
            $days <= 14 => 'every two weeks',
            $days <= 31 => 'monthly',
            $days <= 100 => 'every few months',
            default => "every $days days",
        };
    }

    /** "D MMM" e.g. "4 Nov" */
    public static function shortDay(string $ymd): string
    {
        return (new DateTimeImmutable(substr($ymd, 0, 10)))->format('j M');
    }
}
