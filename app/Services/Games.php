<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Db;
use App\Core\HttpError;

/**
 * Reusable game engine. Games are data (games + questions tables); this builds decks for any game type,
 * mixes moods across games, manages private custom questions and records play history.
 */
final class Games
{
    public const CATEGORIES = ['general', 'friends', 'couples', 'family', 'colleagues', 'faith'];
    public const MOODS = [
        'quick' => 'Quick questions', 'funny' => 'Funny questions', 'light' => 'Light conversations', 'personal' => 'Personal conversations',
        'deep' => 'Deep conversations', 'memory' => 'Memory Lane', 'wyr' => 'Would You Rather?', 'guess' => 'Guess About Me', 'story' => 'Story Time',
    ];

    public static function shuffle(array $a): array
    {
        for ($i = count($a) - 1; $i > 0; $i--) {
            $j = random_int(0, $i);
            [$a[$i], $a[$j]] = [$a[$j], $a[$i]];
        }
        return $a;
    }

    public static function serialize(array $q, bool $includeAnswer = true): array
    {
        $options = Db::json($q['answer_options']);
        $out = [
            'id' => $q['id'],
            'text' => $q['question_text'],
            // Quiz options are shuffled so the right answer isn't always first; would-you-rather keeps its order.
            'options' => $options ? ($q['correct_answer'] ? self::shuffle($options) : $options) : null,
            'difficulty' => $q['difficulty'],
            'category' => $q['question_category'],
            'is_custom' => $q['owner_user_id'] !== null,
            'game_type' => $q['game_type'] ?? null,
        ];
        if ($includeAnswer) {
            $out['correct_answer'] = $q['correct_answer'];
            $out['explanation'] = $q['explanation'];
        }
        return $out;
    }

    public static function list(?string $category): array
    {
        $params = [];
        $where = 'g.is_active = 1';
        if ($category) { $where .= ' AND g.category = ?'; $params[] = $category; }
        return Db::all(
            "SELECT g.id, g.slug, g.title, g.category, g.description, g.instructions, g.game_type, g.is_scored, g.timer_seconds, g.supports_group,
                    (SELECT COUNT(*) FROM questions q WHERE q.game_id = g.id AND q.owner_user_id IS NULL AND q.is_active = 1) AS question_count
               FROM games g WHERE $where ORDER BY g.sort_order",
            $params
        );
    }

    public static function find(string $slug): array
    {
        return Db::one('SELECT * FROM games WHERE slug = ? AND is_active = 1', [$slug]) ?? throw HttpError::notFound('That game was not found.');
    }

    /** Built-in questions plus this user's own custom cards. */
    public static function pool(int $gameId, ?int $userId, ?string $difficulty = null): array
    {
        $sql = 'SELECT q.*, g.game_type FROM questions q JOIN games g ON g.id = q.game_id
                 WHERE q.game_id = ? AND q.is_active = 1 AND (q.owner_user_id IS NULL OR q.owner_user_id = ?)';
        $params = [$gameId, $userId ?? 0];
        if ($difficulty && $difficulty !== 'mixed') { $sql .= ' AND q.difficulty = ?'; $params[] = $difficulty; }
        return Db::all($sql, $params);
    }

    public static function deck(int $userId, string $slug, int $count, ?string $difficulty): array
    {
        $game = self::find($slug);
        $pool = self::pool($game['id'], $userId, $difficulty);
        if (!$pool && $difficulty) $pool = self::pool($game['id'], $userId);
        $deck = array_slice(self::shuffle($pool), 0, max(1, min($count, 50)));
        return ['game' => $game, 'questions' => array_map([self::class, 'serialize'], $deck)];
    }

    /** A mixed deck of open questions across games for a mood, optionally for one relationship type. */
    public static function moodDeck(int $userId, string $mood, ?string $category, int $count): array
    {
        if (!isset(self::MOODS[$mood])) throw HttpError::badRequest('Please choose a mood.');
        $params = [$userId];
        $filter = match ($mood) {
            'wyr' => "g.game_type = 'would_you_rather'",
            'guess' => "g.game_type = 'guess'",
            'story' => "g.game_type = 'story'",
            default => "g.game_type = 'conversation' AND q.question_category = ?",
        };
        if (!in_array($mood, ['wyr', 'guess', 'story'], true)) $params[] = $mood;
        $sql = "SELECT q.*, g.game_type, g.title AS game_title FROM questions q JOIN games g ON g.id = q.game_id
                 WHERE g.is_active = 1 AND q.is_active = 1 AND (q.owner_user_id IS NULL OR q.owner_user_id = ?) AND $filter";
        if ($category) { $sql .= ' AND g.category = ?'; $params[] = $category; }
        $rows = self::shuffle(Db::all($sql, $params));
        $type = match ($mood) { 'wyr' => 'would_you_rather', 'guess' => 'guess', 'story' => 'story', default => 'conversation' };
        return [
            'game' => [
                'slug' => "mood-$mood", 'title' => self::MOODS[$mood], 'game_type' => $type, 'is_scored' => 0, 'category' => $category ?: 'mixed',
                'description' => 'A mixed deck from several games.',
                'instructions' => 'Read a question aloud. Answer, discuss, or skip — it is always your choice.',
            ],
            'questions' => array_map([self::class, 'serialize'], array_slice($rows, 0, min($count, 50))),
        ];
    }

    public static function addCustomQuestion(int $userId, string $slug, array $d): array
    {
        $game = self::find($slug);
        $options = $d['options'] ?? null;
        $text = $d['text'] ?? null;
        if ($game['is_scored']) {
            $correct = $d['correct_answer'] ?? null;
            if (!$options || count($options) < 2 || !$correct || !in_array($correct, $options, true)) {
                throw HttpError::badRequest('Add at least two answer options and choose which one is correct.');
            }
            if (!$text) throw HttpError::badRequest('Please write the question.', ['fields' => ['text' => 'Please write the question.']]);
        } elseif ($game['game_type'] === 'would_you_rather') {
            if (!$options || count($options) !== 2) throw HttpError::badRequest('Would You Rather questions need exactly two options.');
            $text = "{$options[0]} — or — {$options[1]}?";
        } elseif (!$text) {
            throw HttpError::badRequest('Please write the question.', ['fields' => ['text' => 'Please write the question.']]);
        }
        try {
            $id = Db::insert(
                "INSERT INTO questions (game_id, owner_user_id, question_text, answer_options, correct_answer, difficulty, question_category)
                 VALUES (?, ?, ?, ?, ?, 'easy', ?)",
                [$game['id'], $userId, $text, $options ? json_encode($options, JSON_UNESCAPED_UNICODE) : null,
                    $game['is_scored'] ? $d['correct_answer'] : null, $game['is_scored'] ? 'trivia' : 'custom']
            );
        } catch (\PDOException $e) {
            if (Db::isDuplicate($e)) throw HttpError::badRequest('You already added that question.');
            throw $e;
        }
        $q = Db::one('SELECT * FROM questions WHERE id = ?', [$id]);
        $q['game_type'] = $game['game_type'];
        return self::serialize($q);
    }

    public static function customQuestions(int $userId, string $slug): array
    {
        $game = self::find($slug);
        $rows = Db::all('SELECT * FROM questions WHERE game_id = ? AND owner_user_id = ? ORDER BY created_at DESC', [$game['id'], $userId]);
        return array_map(static fn ($q) => self::serialize($q + ['game_type' => $game['game_type']]), $rows);
    }

    public static function deleteCustomQuestion(int $userId, int $id): void
    {
        if (!Db::exec('DELETE FROM questions WHERE id = ? AND owner_user_id = ?', [$id, $userId])) {
            throw HttpError::notFound('That question was not found.');
        }
    }

    public static function recordPlay(int $userId, string $slug, array $d): ?int
    {
        if (str_starts_with($slug, 'mood-')) return null; // mixed decks are not tied to one game
        $game = self::find($slug);
        return Db::insert(
            'INSERT INTO game_plays (user_id, game_id, contact_id, players, questions_played, summary) VALUES (?, ?, ?, ?, ?, ?)',
            [$userId, $game['id'], $d['contact_id'] ?? null, json_encode($d['players'] ?? [], JSON_UNESCAPED_UNICODE), $d['questions_played'] ?? 0, $d['summary'] ?? null]
        );
    }

    public static function history(int $userId): array
    {
        $rows = Db::all(
            'SELECT p.id, p.played_at, p.questions_played, p.summary, p.players, g.title, g.slug, g.category, c.name AS contact_name
               FROM game_plays p JOIN games g ON g.id = p.game_id LEFT JOIN contacts c ON c.id = p.contact_id
              WHERE p.user_id = ? ORDER BY p.played_at DESC LIMIT 20',
            [$userId]
        );
        return array_map(static fn ($r) => ['players' => Db::json($r['players'], [])] + $r, $rows);
    }
}
