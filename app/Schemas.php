<?php
declare(strict_types=1);

namespace App;

use App\Core\Dates;
use App\Core\Invalid;
use App\Core\Rule;
use App\Core\V;
use App\Models\Categories;

/** Validation schemas for every API endpoint that accepts input. */
final class Schemas
{
    private const KINDS = ['family', 'friends', 'couples', 'colleagues', 'faith', 'other'];
    private const AVATAR_SEED = '/^[a-z0-9]{4,24}$/';

    private static function timezone(): Rule
    {
        return new Rule(static function ($v) {
            if (!is_string($v) || !Dates::isValidTimezone($v)) throw new Invalid('Unknown timezone.');
            return $v;
        });
    }

    private static function avatarSeed(): Rule
    {
        return V::regex(self::AVATAR_SEED, 'Please choose a picture.')->nullable();
    }

    public static function register(): array
    {
        return ['name' => V::text(100, 'Your name'), 'email' => V::email(), 'password' => V::password(), 'timezone' => self::timezone()->optional()];
    }

    public static function login(): array
    {
        return ['email' => V::email(), 'password' => V::secret('Please enter your password.')];
    }

    public static function profile(): array
    {
        return [
            'name' => V::text(100, 'Your name')->optional(), 'email' => V::email()->optional(),
            'timezone' => self::timezone()->optional(), 'avatar_seed' => self::avatarSeed(),
        ];
    }

    public static function changePassword(): array
    {
        return ['current_password' => V::secret('Please enter your current password.'), 'new_password' => V::password()];
    }

    public static function deleteAccount(): array
    {
        return ['password' => V::secret('Please enter your password to confirm.')];
    }

    public static function preferences(): array
    {
        $b = static fn () => V::bool()->optional();
        return [
            'gentle_reminders' => $b(), 'birthday_reminders' => $b(), 'conversation_suggestions' => $b(), 'games_enabled' => $b(),
            'notifications_enabled' => $b(), 'notify_reconnect' => $b(), 'notify_dates' => $b(), 'notify_reminders' => $b(),
            'notify_followups' => $b(), 'notify_games' => $b(),
            'quiet_start' => V::time()->nullable(), 'quiet_end' => V::time()->nullable(),
            'max_daily_suggestions' => V::int(1, 10, 'Suggestions per day')->optional(), 'schedule_varies' => $b(),
            'large_text' => $b(), 'ai_consent' => $b(),
        ];
    }

    public static function pause(): array
    {
        return ['days' => V::int(0, 90, 'Days')];
    }

    public static function onboarding(): array
    {
        return [
            'groups' => V::list(V::enum(['family', 'friends', 'couples', 'colleagues', 'faith']), 5)->default([]),
            'availability' => V::list(V::enum(['mornings', 'afternoons', 'evenings', 'weekends', 'varies']), 5)->default([]),
            'preferences' => V::object([
                'gentle_reminders' => V::bool()->optional(), 'birthday_reminders' => V::bool()->optional(),
                'conversation_suggestions' => V::bool()->optional(), 'games_enabled' => V::bool()->optional(),
            ])->default([]),
            'people' => V::list(['name' => V::text(120, 'Name'), 'kind' => V::enum(self::KINDS)], 30, 0, null, 'People')->default([]),
        ];
    }

    public static function availability(): array
    {
        $slot = new Rule(static function ($v, string $path, array &$errors) {
            if (!is_array($v)) throw new Invalid('This time range is not valid.');
            $s = \App\Core\Validator::object([
                'day_of_week' => V::int(0, 6, 'Day'), 'start_time' => V::time(), 'end_time' => V::time(), 'is_available' => V::bool()->default(true),
            ], $v, $path, $errors);
            if (isset($s['start_time'], $s['end_time']) && $s['start_time'] >= $s['end_time']) throw new Invalid('Each time range must end after it starts.');
            return $s;
        });
        return ['slots' => V::list($slot, 70, 0, null, 'Time ranges'), 'schedule_varies' => V::bool()->optional()];
    }

    public static function category(): array
    {
        return [
            'name' => V::text(60, 'Group name'),
            'kind' => V::enum(Categories::KINDS)->default('other'),
            'default_frequency_days' => V::int(1, 365, 'How often')->default(30),
        ];
    }

    public static function contact(): array
    {
        return [
            'name' => V::text(120, 'Name'),
            'phone' => V::regex('/^[+0-9 ()\-.]{4,40}$/', 'Please enter a valid phone number.')->nullable(),
            'email' => V::email()->nullable(),
            'birthday' => V::optYmd('Birthday'),
            'birthday_has_year' => V::bool()->optional(),
            'preferred_contact_method' => V::enum(['any', 'call', 'message', 'whatsapp', 'email', 'video', 'in_person'])->optional(),
            'preferred_contact_frequency' => V::int(1, 365, 'How often', 'Choose at least every day.')->nullable(),
            'is_priority' => V::bool()->optional(),
            'notes' => V::optText(5000, 'Notes'), 'interests' => V::optText(1000, 'Interests'), 'conversation_topics' => V::optText(1000, 'Topics'),
            'category_ids' => V::list(V::int(1, PHP_INT_MAX, 'Group'), 20, 0, null, 'Groups')->optional(),
            'avatar_seed' => self::avatarSeed(),
        ];
    }

    public static function contactBulk(): array
    {
        return [
            'contacts' => V::list([
                'name' => V::text(120, 'Name'),
                'phone' => V::optText(40, 'Phone'), 'email' => V::optText(190, 'Email'), 'birthday' => V::optYmd('Birthday'),
            ], 500, 1, 'Choose at least one person.', 'People'),
            'category_id' => V::optId(),
        ];
    }

    /** One batch from the mobile app's automatic contact sync. Entries are cleaned one by one in PhoneSync. */
    public static function phoneSync(): array
    {
        return [
            'device_id' => self::deviceId(),
            'device_name' => V::optText(80, 'Device name'),
            'platform' => V::enum(['android', 'ios', 'other'])->optional(),
            'upserts' => V::list([
                'ref' => V::text(191, 'Reference'),
                'name' => V::optText(300, 'Name'),
                'phones' => V::list(V::optText(60, 'Phone'), 20, 0, null, 'Phones')->optional(),
                'emails' => V::list(V::optText(254, 'Email'), 20, 0, null, 'Emails')->optional(),
                'birthday' => V::optText(10, 'Birthday'),
            ], \App\Services\PhoneSync::MAX_UPSERTS, 0, null, 'Contacts')->default([]),
            'removed' => V::list(V::text(191, 'Reference'), \App\Services\PhoneSync::MAX_REMOVED, 0, null, 'Removed')->default([]),
        ];
    }

    public static function deviceId(): \App\Core\Rule
    {
        return V::regex('/^[A-Za-z0-9_-]{8,64}$/', 'This device could not be identified.');
    }

    public static function phoneDisconnect(): array
    {
        return ['device_id' => self::deviceId(), 'remove_people' => V::bool()->default(false)];
    }

    public static function interaction(): array
    {
        return [
            'contact_id' => V::int(1, PHP_INT_MAX, 'Person', 'Choose a person.')->withRequiredMessage('Choose a person.'),
            'interaction_type' => V::enum(['call', 'message', 'video', 'in_person', 'other'])->default('message'),
            'interaction_date' => V::datetime('When it happened', 3600, 'Conversations can’t be recorded in the future.'),
            'initiated_by' => V::enum(['me', 'them', 'mutual', 'unknown'])->default('unknown'),
            'is_meaningful' => V::bool()->default(false),
            'description' => V::optText(2000, 'Notes'),
        ];
    }

    public static function interactionUpdate(): array
    {
        return [
            'interaction_type' => V::enum(['call', 'message', 'video', 'in_person', 'other'])->optional(),
            'interaction_date' => V::datetime('When it happened', 3600, 'Conversations can’t be recorded in the future.')->optional(),
            'initiated_by' => V::enum(['me', 'them', 'mutual', 'unknown'])->optional(),
            'is_meaningful' => V::bool()->optional(), 'description' => V::optText(2000, 'Notes'),
        ];
    }

    public static function importantDate(): array
    {
        return [
            'contact_id' => V::optId(), 'title' => V::text(150, 'Title'),
            'date_type' => V::enum(['anniversary', 'event', 'other'])->default('event'),
            'event_date' => V::ymd('Date'), 'recurring' => V::bool()->default(true), 'reminder_enabled' => V::bool()->default(true),
            'reminder_days_before' => V::int(0, 30, 'Days before')->default(3),
        ];
    }

    public static function memory(): array
    {
        return [
            'contact_id' => V::optId(), 'category_id' => V::optId(),
            'memory_type' => V::enum(['conversation', 'meeting', 'event', 'experience', 'achievement', 'gift', 'milestone', 'plan', 'other'])->default('experience'),
            'title' => V::text(200, 'What happened'), 'description' => V::optText(5000, 'Description'), 'notes' => V::optText(5000, 'Private notes'),
            'memory_date' => V::ymd('Date'), 'follow_up_date' => V::optYmd('Follow-up date'), 'follow_up_done' => V::bool()->optional(),
            'remove_image' => V::bool()->optional(),
        ];
    }

    public static function reminder(): array
    {
        return [
            'contact_id' => V::optId(), 'title' => V::text(200, 'Reminder'), 'reminder_date' => V::datetime('When'),
            'reminder_type' => V::enum(['call', 'message', 'meet', 'check_in', 'follow_up', 'other'])->default('check_in'),
        ];
    }

    public static function reminderUpdate(): array
    {
        return V::partial(self::reminder()) + ['status' => V::enum(['pending', 'done', 'dismissed'])->optional()];
    }

    public static function postpone(): array
    {
        return ['days' => V::int(1, 60, 'Days')->default(1)];
    }

    public static function suggestionResponse(): array
    {
        return [
            'key' => V::text(100, 'Suggestion'), 'action' => V::enum(['dismissed', 'snoozed', 'done']),
            'days' => V::int(1, 60, 'Days')->optional(),
        ];
    }

    public static function starterQuery(): array
    {
        return [
            'contact_id' => V::optId(), 'kind' => V::enum([...self::KINDS, 'any'])->nullable(),
            'depth' => V::enum(['light', 'meaningful'])->default('light'),
            'exclude' => V::list(V::text(500, 'Starter'), 50)->default([]),
        ];
    }

    public static function savedStarter(): array
    {
        return ['text' => V::text(500, 'Conversation starter'), 'contact_id' => V::optId(), 'is_useful' => V::bool()->default(false)];
    }

    public static function useful(): array
    {
        return ['is_useful' => V::bool()->default(false)];
    }

    public static function deckQuery(): array
    {
        return ['count' => V::int(1, 50, 'Questions')->default(10), 'difficulty' => V::enum(['easy', 'medium', 'hard', 'mixed'])->nullable()];
    }

    public static function moodQuery(): array
    {
        return [
            'mood' => V::enum(['quick', 'funny', 'light', 'personal', 'deep', 'memory', 'wyr', 'guess', 'story'], 'Please choose a mood.'),
            'category' => V::enum(['general', 'family', 'friends', 'couples', 'colleagues', 'faith'])->nullable(),
            'count' => V::int(1, 50, 'Questions')->default(12),
        ];
    }

    public static function customQuestion(): array
    {
        return [
            'text' => V::optText(600, 'Question'),
            'options' => V::list(V::text(300, 'Option'), 6, 2, 'Add at least two options.', 'Options')->optional(),
            'correct_answer' => V::optText(300, 'Correct answer'),
        ];
    }

    public static function gamePlay(): array
    {
        return [
            'contact_id' => V::optId(), 'players' => V::list(V::text(40, 'Player'), 30)->default([]),
            'questions_played' => V::int(0, 500, 'Questions')->default(0), 'summary' => V::optText(300, 'Summary'),
        ];
    }

    public static function createSession(): array
    {
        return [
            'slug' => V::text(60, 'Game'), 'count' => V::int(1, 40, 'Questions')->default(10),
            'difficulty' => V::enum(['easy', 'medium', 'hard', 'mixed'])->nullable(), 'host_plays' => V::bool()->default(true),
            'host_name' => V::optText(30, 'Your name'),
        ];
    }

    public static function sessionControl(): array
    {
        return ['action' => V::enum(['start', 'reveal', 'next', 'end'])];
    }

    public static function joinSession(): array
    {
        return ['display_name' => V::text(30, 'Your name')];
    }

    public static function lookupCode(): array
    {
        return ['code' => V::text(12, 'Game code')->withRequiredMessage('Please enter the game code.')];
    }

    public static function answer(): array
    {
        return ['question_id' => V::int(1, PHP_INT_MAX, 'Question'), 'answer' => V::text(600, 'Answer'), 'share' => V::bool()->default(true)];
    }

    public static function archive(): array
    {
        return ['archived' => V::bool()->default(true)];
    }
}
