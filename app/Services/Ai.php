<?php
declare(strict_types=1);

namespace App\Services;

/**
 * Optional AI conversation assistant — NOT IMPLEMENTED in this version.
 * It would only be used when the server has AI_PROVIDER and AI_API_KEY set AND the person switched on
 * "AI-assisted conversation ideas". Only the relationship type and tone would be sent, never private notes.
 * The app always works without it.
 */
final class Ai
{
    public static function isConfigured(): bool
    {
        return (getenv('AI_PROVIDER') ?: '') !== '' && (getenv('AI_API_KEY') ?: '') !== '';
    }

    public static function isEnabledFor(array $prefs): bool
    {
        return self::isConfigured() && !empty($prefs['ai_consent']);
    }

    public static function suggestStarter(?string $kind, string $depth): ?string
    {
        return null;
    }
}
