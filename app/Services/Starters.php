<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Db;
use App\Models\Contacts;
use App\Models\Users;

/**
 * Conversation starters: personal ones drawn from the user's own notes about a person (interests, topics,
 * recent memories), plus a library of original starters by relationship type and tone.
 */
final class Starters
{
    private static function lowerFirst(string $s): string
    {
        return $s === '' ? $s : mb_strtolower(mb_substr($s, 0, 1)) . mb_substr($s, 1);
    }

    private static function splitList(?string $s): array
    {
        return array_values(array_filter(array_map('trim', preg_split('/[,;\n]/', (string) $s) ?: [])));
    }

    private static function personal(int $userId, array $contact, string $depth): array
    {
        $out = [];
        foreach (array_slice(self::splitList($contact['interests']), 0, 5) as $interest) {
            $out[] = ['text' => 'Have you been doing much ' . self::lowerFirst($interest) . ' lately?', 'basis' => "Based on an interest you noted: $interest"];
            if ($depth === 'meaningful') {
                $out[] = ['text' => 'What do you love most about ' . self::lowerFirst($interest) . "? I'd love to hear.", 'basis' => "Based on an interest you noted: $interest"];
            }
        }
        foreach (array_slice(self::splitList($contact['conversation_topics']), 0, 5) as $topic) {
            $out[] = ['text' => 'How are things going with ' . self::lowerFirst($topic) . '?', 'basis' => "Based on a topic you saved: $topic"];
        }
        $memories = Db::all(
            'SELECT title, memory_type FROM memories WHERE user_id = ? AND contact_id = ? AND memory_date >= UTC_DATE() - INTERVAL 90 DAY ORDER BY memory_date DESC LIMIT 3',
            [$userId, $contact['id']]
        );
        foreach ($memories as $m) {
            $t = rtrim($m['title'], '.!');
            $out[] = in_array($m['memory_type'], ['plan', 'conversation', 'milestone', 'achievement'], true)
                ? ['text' => 'Last time we talked, you mentioned ' . self::lowerFirst($t) . '. How did it go?', 'basis' => "Based on a memory you recorded: {$m['title']}"]
                : ['text' => 'I was just thinking about ' . self::lowerFirst($t) . ' — such a good memory. How have you been?', 'basis' => "Based on a memory you recorded: {$m['title']}"];
        }
        return $out;
    }

    /** @return array{text:string, source:string, basis:string, kind:string, depth:string} */
    public static function get(int $userId, ?int $contactId, ?string $kind, string $depth, array $exclude): array
    {
        $excluded = array_flip($exclude);
        $kinds = $kind ? [$kind] : [];
        $personal = [];
        if ($contactId) {
            $contact = Contacts::mustGet($userId, $contactId);
            if (!$kind) $kinds = array_column($contact['categories'], 'kind');
            $personal = array_values(array_filter(self::personal($userId, $contact, $depth), static fn ($p) => !isset($excluded[$p['text']])));
        }
        if (Ai::isEnabledFor(Users::preferences($userId))) {
            $text = Ai::suggestStarter($kinds[0] ?? null, $depth);
            if ($text) return ['text' => $text, 'source' => 'ai', 'basis' => 'Suggested by the AI assistant', 'kind' => $kinds[0] ?? 'any', 'depth' => $depth];
        }
        // Personal ideas come up about half the time when available, so suggestions feel varied.
        if ($personal && random_int(0, 1) === 1) {
            return $personal[array_rand($personal)] + ['source' => 'personal', 'kind' => $kinds[0] ?? 'any', 'depth' => $depth];
        }
        $kindList = array_values(array_unique([...array_filter($kinds, static fn ($k) => $k !== 'other'), 'any']));
        $rows = Db::all('SELECT text, kind FROM conversation_starters WHERE is_active = 1 AND depth = ? AND kind IN (?)', [$depth, $kindList]);
        $pool = array_values(array_filter($rows, static fn ($r) => !isset($excluded[$r['text']])));
        if (!$pool && $personal) {
            return $personal[array_rand($personal)] + ['source' => 'personal', 'kind' => $kinds[0] ?? 'any', 'depth' => $depth];
        }
        if (!$pool) $pool = $rows; // seen everything: start over rather than show nothing
        $chosen = $pool[array_rand($pool)];
        $label = $chosen['kind'] === 'faith' ? 'faith & fellowship' : $chosen['kind'];
        return [
            'text' => $chosen['text'], 'source' => 'library', 'kind' => $chosen['kind'], 'depth' => $depth,
            'basis' => $chosen['kind'] === 'any' ? 'A general conversation idea' : "An idea for $label",
        ];
    }
}
