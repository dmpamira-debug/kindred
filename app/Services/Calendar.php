<?php
declare(strict_types=1);

namespace App\Services;

/**
 * Calendar integration boundary (Google Calendar / Apple Calendar) — NOT IMPLEMENTED in this version.
 * The rest of the app already calls this interface. Until a provider is set up and the person explicitly
 * connects it, it returns no data and the app uses the availability the person set by hand.
 *
 * Google: register an OAuth client, set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, implement the consent flow
 * (scope calendar.freebusy) and busyBlocks() with the FreeBusy API; store the refresh token encrypted in
 * calendar_integrations. Apple Calendar has no public REST API; the usual route is CalDAV.
 */
final class Calendar
{
    public static function status(): array
    {
        $google = (getenv('GOOGLE_CLIENT_ID') ?: '') !== '' && (getenv('GOOGLE_CLIENT_SECRET') ?: '') !== '';
        return [
            ['id' => 'google', 'label' => 'Google Calendar', 'available' => $google, 'connected' => false,
                'note' => $google ? 'Ready to connect once the integration is implemented.' : 'Not set up on this server yet. Your manual availability is used instead.'],
            ['id' => 'apple', 'label' => 'Apple Calendar (CalDAV)', 'available' => false, 'connected' => false,
                'note' => 'Not set up on this server yet. Your manual availability is used instead.'],
        ];
    }

    /** Busy time ranges from connected calendars (none until a provider is implemented and connected). */
    public static function busyBlocks(int $userId, string $fromUtc, string $toUtc): array
    {
        return [];
    }
}
