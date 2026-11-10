<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Db;
use App\Core\HttpError;
use App\Models\Users;

/**
 * Shared group games (link / QR code). Guests join with a display name only — no account.
 *
 * Security
 *  - join_token: 128-bit random hex in the share link / QR code.
 *  - session_code: 6 characters for typing in (rate limited, expires with the session).
 *  - Each participant gets a random 256-bit token; only its SHA-256 hash is stored.
 *  - Public state shows the game, current question, display names and scores — nothing about the host's account.
 *  - Answers to the current question are only shown after the host reveals them (to the host too).
 *
 * Real time: browsers poll the versioned state every 2 seconds. A WebSocket server could later push
 * `state_version` changes instead; nothing here depends on polling.
 */
final class GameSessions
{
    private const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    private const SESSION_HOURS = 12;
    private const ONLINE_SECONDS = 20;
    private const MAX_PLAYERS = 60;

    private static function randomCode(): string
    {
        $s = '';
        for ($i = 0; $i < 6; $i++) $s .= self::CODE_ALPHABET[random_int(0, strlen(self::CODE_ALPHABET) - 1)];
        return $s;
    }

    /** Same option order for every player on every poll. */
    public static function seededShuffle(array $arr, string $seed): array
    {
        $h = hash('sha256', $seed, true);
        for ($i = count($arr) - 1; $i > 0; $i--) {
            $j = ord($h[$i % strlen($h)]) % ($i + 1);
            [$arr[$i], $arr[$j]] = [$arr[$j], $arr[$i]];
            if ($i % 16 === 0) $h = hash('sha256', $h, true);
        }
        return $arr;
    }

    public static function create(int $hostId, string $slug, int $count, ?string $difficulty, bool $hostPlays, ?string $hostName): array
    {
        $game = Games::find($slug);
        $pool = Games::pool($game['id'], $hostId, $difficulty);
        if (!$pool) $pool = Games::pool($game['id'], $hostId);
        if (!$pool) throw HttpError::badRequest('This game has no questions yet.');
        $order = array_map(static fn ($q) => $q['id'], array_slice(Games::shuffle($pool), 0, max(1, min($count, 40))));
        $token = bin2hex(random_bytes(16));
        $sessionId = null;
        for ($attempt = 0; $attempt < 5 && !$sessionId; $attempt++) {
            try {
                $sessionId = Db::insert(
                    'INSERT INTO game_sessions (host_user_id, game_id, session_code, join_token, question_order, settings, expires_at)
                     VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? HOUR)',
                    [$hostId, $game['id'], self::randomCode(), $token, json_encode($order), json_encode(['difficulty' => $difficulty ?: 'mixed']), self::SESSION_HOURS]
                );
            } catch (\PDOException $e) {
                if (!Db::isDuplicate($e)) throw $e;
            }
        }
        if (!$sessionId) throw new \RuntimeException('Could not create a session code.');
        $hostToken = null;
        if ($hostPlays) {
            $host = Users::find($hostId);
            $name = $hostName ?: (preg_split('/\s+/', trim($host['name']))[0] ?? 'Host');
            $hostToken = self::addParticipant($sessionId, $name, $hostId, true)['token'];
        }
        return ['id' => $sessionId, 'hostParticipantToken' => $hostToken];
    }

    private static function loadById(int $id): ?array
    {
        return Db::one(
            'SELECT s.*, g.slug, g.title, g.game_type, g.is_scored, g.instructions, g.description, g.timer_seconds, g.category,
                    (s.expires_at <= UTC_TIMESTAMP()) AS is_expired
               FROM game_sessions s JOIN games g ON g.id = s.game_id WHERE s.id = ?',
            [$id]
        );
    }

    private static function loadByToken(?string $token): array
    {
        if (!is_string($token) || !preg_match('/^[a-f0-9]{32}$/', $token)) throw HttpError::notFound('This game link is not valid.');
        $id = Db::value('SELECT id FROM game_sessions WHERE join_token = ?', [$token]);
        if (!$id) throw HttpError::notFound('This game link is not valid.');
        $s = self::loadById((int) $id);
        if ($s['is_expired']) throw HttpError::gone('This game session has ended.');
        return $s;
    }

    public static function lookupCode(string $code): string
    {
        $clean = preg_replace('/[^A-Z0-9]/', '', strtoupper($code));
        if (strlen($clean) !== 6) throw HttpError::badRequest('Game codes have 6 letters and numbers.');
        $token = Db::value("SELECT join_token FROM game_sessions WHERE session_code = ? AND status <> 'finished' AND expires_at > UTC_TIMESTAMP()", [$clean]);
        if (!$token) throw HttpError::notFound('We could not find an open game with that code.');
        return $token;
    }

    private static function addParticipant(int $sessionId, string $displayName, ?int $userId = null, bool $isHost = false): array
    {
        $name = mb_substr(trim(preg_replace('/\s+/u', ' ', $displayName)), 0, 30);
        if ($name === '') throw HttpError::badRequest('Please enter a name to join.');
        if ((int) Db::value('SELECT COUNT(*) FROM game_participants WHERE session_id = ?', [$sessionId]) >= self::MAX_PLAYERS) {
            throw HttpError::badRequest('This game is full.');
        }
        $token = bin2hex(random_bytes(32));
        for ($i = 1; $i <= 20; $i++) {
            $tryName = $i === 1 ? $name : "$name $i";
            try {
                $id = Db::insert(
                    'INSERT INTO game_participants (session_id, display_name, user_id, is_host, guest_token_hash) VALUES (?, ?, ?, ?, ?)',
                    [$sessionId, $tryName, $userId, (int) $isHost, hash('sha256', $token)]
                );
                self::bump($sessionId);
                return ['id' => $id, 'name' => $tryName, 'token' => $token];
            } catch (\PDOException $e) {
                if (!Db::isDuplicate($e)) throw $e;
            }
        }
        throw HttpError::badRequest('Please choose a different name.');
    }

    public static function join(string $token, string $displayName, ?int $userId): array
    {
        $s = self::loadByToken($token);
        if ($s['status'] === 'finished') throw HttpError::gone('This game has already finished.');
        return self::addParticipant((int) $s['id'], $displayName, $userId);
    }

    private static function participantFor(int $sessionId, ?string $participantToken): ?array
    {
        if (!is_string($participantToken) || !preg_match('/^[a-f0-9]{64}$/', $participantToken)) return null;
        $p = Db::one('SELECT * FROM game_participants WHERE session_id = ? AND guest_token_hash = ?', [$sessionId, hash('sha256', $participantToken)]);
        if ($p) Db::exec('UPDATE game_participants SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?', [$p['id']]);
        return $p;
    }

    private static function bump(int $sessionId): void
    {
        Db::exec('UPDATE game_sessions SET state_version = state_version + 1 WHERE id = ?', [$sessionId]);
    }

    private static function currentQuestion(array $s): ?array
    {
        $order = Db::json($s['question_order'], []);
        $qid = $order[$s['question_index']] ?? null;
        return $qid ? Db::one('SELECT * FROM questions WHERE id = ?', [$qid]) : null;
    }

    private static function buildState(array $s, ?array $me): array
    {
        $order = Db::json($s['question_order'], []);
        $participants = Db::all(
            'SELECT id, display_name, is_host, score, team, TIMESTAMPDIFF(SECOND, last_seen_at, UTC_TIMESTAMP()) AS idle
               FROM game_participants WHERE session_id = ? ORDER BY joined_at, id',
            [$s['id']]
        );
        $q = $s['status'] === 'active' ? self::currentQuestion($s) : null;
        $question = null;
        $answers = [];
        $reveal = $s['phase'] === 'reveal';
        if ($q) {
            $options = Db::json($q['answer_options']);
            $question = [
                'id' => $q['id'], 'text' => $q['question_text'], 'category' => $q['question_category'],
                'options' => $options ? ($q['correct_answer'] ? self::seededShuffle($options, "{$s['id']}:{$q['id']}") : $options) : null,
            ];
            // Nobody (the host included, who usually plays) sees the answer before it is revealed.
            if ($reveal && $q['correct_answer']) {
                $question['correct_answer'] = $q['correct_answer'];
                $question['explanation'] = $q['explanation'];
            }
            $answers = Db::all('SELECT participant_id, answer, share_with_group, is_correct FROM game_answers WHERE session_id = ? AND question_id = ?', [$s['id'], $q['id']]);
        }
        $answered = array_flip(array_column($answers, 'participant_id'));
        $names = array_column($participants, 'display_name', 'id');
        $mine = null;
        if ($me) {
            foreach ($answers as $a) if ($a['participant_id'] === $me['id']) $mine = $a;
        }
        $shared = [];
        if ($q && $reveal) {
            foreach ($answers as $a) {
                if ($a['share_with_group'] || ($me && $a['participant_id'] === $me['id'])) {
                    $row = ['name' => $names[$a['participant_id']] ?? '', 'answer' => $a['answer']];
                    if ($s['is_scored']) $row['is_correct'] = (bool) $a['is_correct'];
                    $shared[] = $row;
                }
            }
        }
        return [
            'version' => $s['state_version'],
            'game' => [
                'slug' => $s['slug'], 'title' => $s['title'], 'game_type' => $s['game_type'], 'is_scored' => (bool) $s['is_scored'],
                'instructions' => $s['instructions'], 'timer_seconds' => $s['timer_seconds'], 'category' => $s['category'],
            ],
            'status' => $s['status'],
            'phase' => $s['phase'],
            'index' => $s['question_index'],
            'total' => count($order),
            'question' => $question,
            'participants' => array_map(static fn ($p) => [
                'id' => $p['id'], 'name' => $p['display_name'], 'is_host' => (bool) $p['is_host'],
                'score' => $s['is_scored'] ? $p['score'] : null,
                'answered' => isset($answered[$p['id']]), 'online' => (int) $p['idle'] <= self::ONLINE_SECONDS,
            ], $participants),
            'answers_count' => count($answers),
            'shared_answers' => $shared,
            'me' => $me ? [
                'id' => $me['id'], 'name' => $me['display_name'], 'answered' => $mine !== null, 'my_answer' => $mine['answer'] ?? null,
                'is_correct' => ($reveal && $mine) ? (bool) $mine['is_correct'] : null,
            ] : null,
        ];
    }

    public static function publicState(string $token, ?string $participantToken): array
    {
        $s = self::loadByToken($token);
        $p = self::participantFor((int) $s['id'], $participantToken) ?? throw HttpError::unauthorized('Please join the game first.');
        return self::buildState($s, $p);
    }

    public static function submitAnswer(string $token, ?string $participantToken, int $questionId, string $answer, bool $share): void
    {
        $s = self::loadByToken($token);
        $p = self::participantFor((int) $s['id'], $participantToken) ?? throw HttpError::unauthorized('Please join the game first.');
        if ($s['status'] !== 'active' || $s['phase'] !== 'question') throw HttpError::badRequest('Answers are closed for this question.');
        $q = self::currentQuestion($s);
        if (!$q || $q['id'] !== $questionId) throw HttpError::badRequest('That question has already moved on.');
        $text = mb_substr(trim($answer), 0, 600);
        if ($text === '') throw HttpError::badRequest('Please write or choose an answer (or skip).');
        $isCorrect = null;
        if ($q['correct_answer']) {
            if (!in_array($text, Db::json($q['answer_options'], []), true)) throw HttpError::badRequest('Please choose one of the options.');
            $isCorrect = $text === $q['correct_answer'] ? 1 : 0;
        }
        try {
            Db::exec(
                'INSERT INTO game_answers (session_id, participant_id, question_id, answer, share_with_group, is_correct) VALUES (?, ?, ?, ?, ?, ?)',
                [$s['id'], $p['id'], $q['id'], $text, (int) $share, $isCorrect]
            );
        } catch (\PDOException $e) {
            if (Db::isDuplicate($e)) throw HttpError::badRequest('You have already answered this question.');
            throw $e;
        }
        if ($isCorrect) Db::exec('UPDATE game_participants SET score = score + 1 WHERE id = ?', [$p['id']]);
        self::bump((int) $s['id']);
    }

    // ── Host controls (signed in) ──
    private static function hostSession(int $hostId, int $sessionId): array
    {
        $s = self::loadById($sessionId) ?? throw HttpError::notFound('Session not found.');
        if ($s['host_user_id'] !== $hostId) throw HttpError::forbidden('Only the host can do that.');
        return $s;
    }

    public static function hostState(int $hostId, int $sessionId): array
    {
        $s = self::hostSession($hostId, $sessionId);
        $me = Db::one('SELECT * FROM game_participants WHERE session_id = ? AND is_host = 1 AND user_id = ?', [$s['id'], $hostId]);
        $state = self::buildState($s, $me);
        // The browser builds the join link and QR code from the token, so they always match the address in use.
        $state['session'] = ['id' => $s['id'], 'code' => $s['session_code'], 'join_token' => $s['join_token'], 'expires_at' => $s['expires_at']];
        return $state;
    }

    public static function control(int $hostId, int $sessionId, string $action): array
    {
        $s = self::hostSession($hostId, $sessionId);
        if ($s['is_expired']) throw HttpError::gone('This session has expired.');
        $order = Db::json($s['question_order'], []);
        switch ($action) {
            case 'start':
                if ($s['status'] !== 'lobby') throw HttpError::badRequest('The game has already started.');
                Db::exec("UPDATE game_sessions SET status = 'active', phase = 'question', question_index = 0 WHERE id = ?", [$s['id']]);
                break;
            case 'reveal':
                if ($s['status'] !== 'active') throw HttpError::badRequest('The game is not running.');
                Db::exec("UPDATE game_sessions SET phase = 'reveal' WHERE id = ?", [$s['id']]);
                break;
            case 'next':
                if ($s['status'] !== 'active') throw HttpError::badRequest('The game is not running.');
                if ($s['question_index'] + 1 >= count($order)) {
                    Db::exec("UPDATE game_sessions SET status = 'finished' WHERE id = ?", [$s['id']]);
                } else {
                    Db::exec("UPDATE game_sessions SET question_index = question_index + 1, phase = 'question' WHERE id = ?", [$s['id']]);
                }
                break;
            case 'end':
                Db::exec("UPDATE game_sessions SET status = 'finished' WHERE id = ?", [$s['id']]);
                break;
            default:
                throw HttpError::badRequest('Unknown action.');
        }
        self::bump((int) $s['id']);
        return self::hostState($hostId, $sessionId);
    }

    public static function removeParticipant(int $hostId, int $sessionId, int $participantId): void
    {
        $s = self::hostSession($hostId, $sessionId);
        Db::exec('DELETE FROM game_participants WHERE id = ? AND session_id = ? AND is_host = 0', [$participantId, $s['id']]);
        self::bump((int) $s['id']);
    }

    public static function listForHost(int $hostId): array
    {
        return Db::all(
            'SELECT s.id, s.session_code, IF(s.expires_at <= UTC_TIMESTAMP(), \'finished\', s.status) AS status, s.created_at, s.expires_at, g.title, g.slug,
                    (SELECT COUNT(*) FROM game_participants p WHERE p.session_id = s.id) AS participants
               FROM game_sessions s JOIN games g ON g.id = s.game_id
              WHERE s.host_user_id = ? ORDER BY s.created_at DESC LIMIT 10',
            [$hostId]
        );
    }
}
