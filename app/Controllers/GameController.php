<?php
declare(strict_types=1);

namespace App\Controllers;

use App\Core\HttpError;
use App\Core\Request;
use App\Core\Session;
use App\Models\Contacts;
use App\Services\Games;
use App\Services\GameSessions;

final class GameController
{
    private static function participantToken(Request $r): ?string
    {
        return $r->header('X-Participant-Token');
    }

    public static function listGames(Request $r): array
    {
        $cat = in_array($r->query['category'] ?? '', Games::CATEGORIES, true) ? $r->query['category'] : null;
        return [200, ['games' => Games::list($cat), 'moods' => Games::MOODS]];
    }

    public static function getGame(Request $r): array
    {
        $g = Games::find($r->params['slug']);
        return [200, ['game' => $g, 'custom_questions' => Games::customQuestions($r->userId, $g['slug'])]];
    }

    public static function deck(Request $r): array
    {
        return [200, Games::deck($r->userId, $r->params['slug'], $r->valid['count'], $r->valid['difficulty'] ?? null)];
    }

    public static function moodDeck(Request $r): array
    {
        $q = $r->valid;
        return [200, Games::moodDeck($r->userId, $q['mood'], $q['category'] ?? null, $q['count'])];
    }

    public static function addQuestion(Request $r): array
    {
        return [201, ['question' => Games::addCustomQuestion($r->userId, $r->params['slug'], $r->body)]];
    }

    public static function deleteQuestion(Request $r): array
    {
        Games::deleteCustomQuestion($r->userId, $r->int('id'));
        return [200, ['ok' => true]];
    }

    public static function recordPlay(Request $r): array
    {
        $cid = $r->body['contact_id'] ?? null;
        if ($cid && !Contacts::owns($r->userId, (int) $cid)) throw HttpError::notFound('That person is not in your circle.');
        return [201, ['id' => Games::recordPlay($r->userId, $r->params['slug'], $r->body)]];
    }

    public static function history(Request $r): array
    {
        return [200, ['plays' => Games::history($r->userId), 'sessions' => GameSessions::listForHost($r->userId)]];
    }

    // ── Shared sessions: host side ──
    public static function createSession(Request $r): array
    {
        $d = $r->body;
        $created = GameSessions::create($r->userId, $d['slug'], $d['count'], $d['difficulty'] ?? null, (bool) $d['host_plays'], $d['host_name'] ?? null);
        return [201, ['id' => $created['id'], 'participant_token' => $created['hostParticipantToken'], 'state' => GameSessions::hostState($r->userId, $created['id'])]];
    }

    public static function hostState(Request $r): array
    {
        return [200, ['state' => GameSessions::hostState($r->userId, $r->int('id'))]];
    }

    public static function control(Request $r): array
    {
        return [200, ['state' => GameSessions::control($r->userId, $r->int('id'), $r->body['action'])]];
    }

    public static function removeParticipant(Request $r): array
    {
        GameSessions::removeParticipant($r->userId, $r->int('id'), $r->int('participantId'));
        return [200, ['ok' => true]];
    }

    // ── Shared sessions: public side (guests, no account) ──
    public static function lookup(Request $r): array
    {
        return [200, ['token' => GameSessions::lookupCode($r->body['code'])]];
    }

    public static function join(Request $r): array
    {
        $token = $r->params['token'];
        $p = GameSessions::join($token, $r->body['display_name'], Session::userId());
        return [201, ['participant_token' => $p['token'], 'name' => $p['name'], 'state' => GameSessions::publicState($token, $p['token'])]];
    }

    public static function publicState(Request $r): array
    {
        return [200, ['state' => GameSessions::publicState($r->params['token'], self::participantToken($r))]];
    }

    public static function answer(Request $r): array
    {
        $token = $r->params['token'];
        $b = $r->body;
        GameSessions::submitAnswer($token, self::participantToken($r), (int) $b['question_id'], $b['answer'], (bool) $b['share']);
        return [200, ['state' => GameSessions::publicState($token, self::participantToken($r))]];
    }
}
