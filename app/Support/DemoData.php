<?php
declare(strict_types=1);

namespace App\Support;

use App\Controllers\AuthController;
use App\Core\Db;
use App\Models\Contacts;
use App\Models\Misc;
use App\Models\Users;
use App\Services\Availability;

/** A clearly labelled sample account for development (bin/seed.php). */
final class DemoData
{
    public const EMAIL = 'demo@kindred.local';
    public const PASSWORD = 'demo-password-123';

    public static function create(): array
    {
        $existing = Users::findByEmail(self::EMAIL);
        if ($existing) Users::remove((int) $existing['id']);

        $uid = Users::create('Demo User (sample)', self::EMAIL, AuthController::hash(self::PASSWORD), 'Africa/Kigali');
        Users::update($uid, ['onboarding_completed' => 1]);
        Misc::replaceAvailability($uid, Availability::slotsFromPresets(['evenings', 'weekends']));

        $cats = [];
        foreach (Db::all('SELECT id, kind FROM relationship_categories WHERE user_id = ?', [$uid]) as $c) $cats[$c['kind']] ??= (int) $c['id'];
        $utc = new \DateTimeZone('UTC');
        $ago = static fn (int $days, int $hour = 18) => (new \DateTimeImmutable("-$days days", $utc))->setTime($hour, 0)->format('Y-m-d H:i:s');
        $day = static fn (int $offset) => (new \DateTimeImmutable(($offset >= 0 ? '+' : '') . "$offset days", new \DateTimeZone('Africa/Kigali')));
        $bday = static fn (int $in, int $year) => $year . '-' . $day($in)->format('m-d');

        $people = [
            ['name' => 'Mama Grace', 'category_ids' => [$cats['family']], 'phone' => '+250 788 000 001', 'birthday' => $bday(4, 1965), 'preferred_contact_method' => 'call', 'is_priority' => true, 'interests' => 'gardening, church choir'],
            ['name' => 'Daniel Mugisha', 'category_ids' => [$cats['friends']], 'phone' => '+250 788 000 002', 'interests' => 'football, photography', 'conversation_topics' => 'new job search'],
            ['name' => 'Aline Uwase', 'category_ids' => [$cats['family']], 'birthday' => $bday(19, 1998), 'preferred_contact_method' => 'whatsapp', 'phone' => '+250 788 000 003'],
            ['name' => 'James Okello', 'category_ids' => [$cats['friends']], 'email' => 'james@example.com'],
            ['name' => 'Sarah Kim', 'category_ids' => [$cats['colleagues']], 'email' => 'sarah@example.com', 'interests' => 'running'],
            ['name' => 'Pastor Eric', 'category_ids' => [$cats['faith']]],
            ['name' => 'Esther N.', 'category_ids' => [$cats['faith'], $cats['friends']], 'phone' => '+250 788 000 006'],
        ];
        $ids = [];
        foreach ($people as $p) $ids[explode(' ', $p['name'])[0]] = (int) Contacts::create($uid, $p)['id'];

        $log = static fn (string $who, int $daysAgo, string $type, string $by, ?string $desc, int $meaningful = 0) => Db::exec(
            'INSERT INTO interactions (user_id, contact_id, interaction_type, interaction_date, initiated_by, is_meaningful, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$uid, $ids[$who], $type, $ago($daysAgo), $by, $meaningful, $desc]
        );
        $log('Mama', 12, 'call', 'me', 'Sunday call — she told me about the garden.', 1);
        $log('Mama', 40, 'in_person', 'mutual', 'Lunch at home.', 1);
        $log('Daniel', 8, 'message', 'them', 'He asked for CV tips.');
        $log('Daniel', 30, 'call', 'me', 'Caught up about work.');
        $log('Daniel', 55, 'message', 'me', null);
        $log('Daniel', 70, 'message', 'me', null);
        $log('James', 35, 'message', 'me', 'Wished him luck with the move.');
        $log('James', 60, 'call', 'me', null);
        $log('James', 95, 'message', 'me', null);
        $log('Sarah', 6, 'in_person', 'mutual', 'Coffee after the team meeting.');
        $log('Pastor', 45, 'in_person', 'them', 'Chatted after the service.');
        $log('Esther', 38, 'message', 'them', 'Shared a prayer request.', 1);
        $log('Aline', 3, 'video', 'them', 'Video call about her exams.');

        Db::exec(
            "INSERT INTO important_dates (user_id, contact_id, title, date_type, event_date, recurring, reminder_enabled, reminder_days_before)
             VALUES (?, ?, 'Parents’ wedding anniversary', 'anniversary', ?, 1, 1, 5)",
            [$uid, $ids['Mama'], '1990-' . $day(10)->format('m-d')]
        );
        Db::exec(
            "INSERT INTO memories (user_id, contact_id, memory_type, title, description, memory_date, follow_up_date) VALUES
              (?, ?, 'plan', 'Daniel was preparing for an important interview', 'He was nervous but excited about the role.', ?, ?),
              (?, ?, 'experience', 'Hike up Mount Kigali', 'Sunrise hike, then breakfast in town.', ?, NULL),
              (?, ?, 'achievement', 'Aline passed her driving test', NULL, ?, NULL)",
            [$uid, $ids['Daniel'], $day(-9)->format('Y-m-d'), $day(-1)->format('Y-m-d'),
                $uid, $ids['James'], $day(-120)->format('Y-m-d'),
                $uid, $ids['Aline'], $day(-20)->format('Y-m-d')]
        );
        $at = static fn (int $days, int $hour) => (new \DateTimeImmutable("+$days days", $utc))->setTime($hour, 0)->format('Y-m-d H:i:s');
        Db::exec(
            "INSERT INTO reminders (user_id, contact_id, title, reminder_date, reminder_type) VALUES
              (?, ?, 'Call Mama Grace about Sunday lunch', ?, 'call'), (?, ?, 'Send Sarah the article about trail running', ?, 'message')",
            [$uid, $ids['Mama'], $at(2, 16), $uid, $ids['Sarah'], $at(5, 9)]
        );
        return [self::EMAIL, self::PASSWORD];
    }
}
