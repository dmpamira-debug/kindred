<?php
declare(strict_types=1);
/**
 * End-to-end API tests against a REAL MySQL/MariaDB database (no mocks), through PHP's built-in web server.
 * Uses a separate database: <DB_NAME>_test (dropped and rebuilt on every run).
 *   php tests/run.php
 * Needs the curl extension (enabled in XAMPP by default).
 */
if (PHP_SAPI !== 'cli') exit("Run this from the command line.\n");

putenv('APP_ENV=test');
require dirname(__DIR__) . '/app/bootstrap.php';

use App\Core\Config;
use App\Core\Db;
use App\Core\Migrator;
use App\Services\Notifications;

$testDb = Config::get('db.name') . '_test';
putenv("DB_NAME=$testDb");
putenv('SCHEDULER=cron');
App\Core\Config::load(APP_ROOT . '/.env');

if (!extension_loaded('curl')) {
    fwrite(STDERR, "The tests need PHP's curl extension (php.ini: extension=curl).\n");
    exit(1);
}

// ── Test server ──
final class TestServer
{
    /** @var resource|null */
    private static $proc = null;
    public static string $base = '';

    public static function start(array $env = []): string
    {
        $port = self::freePort();
        $cmd = [PHP_BINARY, '-S', "127.0.0.1:$port", '-t', APP_ROOT . '/public', APP_ROOT . '/public/index.php'];
        $fullEnv = array_merge(getenv(), ['APP_ENV' => 'test', 'DB_NAME' => Config::get('db.name'), 'SCHEDULER' => 'cron'], $env);
        $null = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';
        $proc = proc_open($cmd, [0 => ['file', $null, 'r'], 1 => ['file', $null, 'w'], 2 => ['file', $null, 'w']], $pipes, APP_ROOT, $fullEnv);
        if (!is_resource($proc)) throw new RuntimeException('Could not start PHP built-in server.');
        $base = "http://127.0.0.1:$port";
        for ($i = 0; $i < 100; $i++) {
            $s = @fsockopen('127.0.0.1', $port, $e, $es, 0.1);
            if ($s) { fclose($s); break; }
            usleep(50000);
        }
        if (!$env) { self::$proc = $proc; self::$base = $base; }
        else $GLOBALS['__extra_procs'][] = $proc;
        return $base;
    }

    public static function stop(): void
    {
        if (self::$proc) { proc_terminate(self::$proc); proc_close(self::$proc); self::$proc = null; }
    }

    private static function freePort(): int
    {
        $s = stream_socket_server('tcp://127.0.0.1:0');
        $name = stream_socket_get_name($s, false);
        fclose($s);
        return (int) substr($name, strrpos($name, ':') + 1);
    }
}

/** Tiny HTTP client with its own cookie jar. */
final class Client
{
    private string $cookie = '';

    public function __construct(private ?string $base = null) {}

    public function req(string $method, string $url, mixed $body = null, array $o = []): array
    {
        $ch = curl_init(($this->base ?? TestServer::$base) . $url);
        $h = ($o['csrf'] ?? true) ? ['X-Requested-With: kindred'] : [];
        foreach ($o['headers'] ?? [] as $k => $v) $h[] = "$k: $v";
        if ($this->cookie) $h[] = 'Cookie: ' . $this->cookie;
        if (isset($o['form'])) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $o['form']);
        } elseif ($body !== null) {
            $h[] = 'Content-Type: application/json';
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
        }
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $h, CURLOPT_HEADER => true, CURLOPT_TIMEOUT => 20,
        ]);
        $raw = curl_exec($ch);
        if ($raw === false) throw new RuntimeException('HTTP error: ' . curl_error($ch));
        $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $hs = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $headers = substr($raw, 0, $hs);
        $text = substr($raw, $hs);
        foreach (explode("\r\n", $headers) as $line) {
            if (stripos($line, 'Set-Cookie: kindred_sid=') === 0) {
                $c = explode(';', substr($line, 12))[0];
                $this->cookie = str_ends_with($c, '=deleted') || str_ends_with($c, '=') ? '' : $c;
            }
        }
        return ['status' => $status, 'body' => json_decode($text, true), 'text' => $text, 'headers' => $headers];
    }

    public function get(string $u, array $o = []): array { return $this->req('GET', "/api$u", null, $o); }
    public function post(string $u, mixed $b = [], array $o = []): array { return $this->req('POST', "/api$u", $b, $o); }
    public function patch(string $u, mixed $b = [], array $o = []): array { return $this->req('PATCH', "/api$u", $b, $o); }
    public function put(string $u, mixed $b = [], array $o = []): array { return $this->req('PUT', "/api$u", $b, $o); }
    public function del(string $u, mixed $b = null, array $o = []): array { return $this->req('DELETE', "/api$u", $b, $o); }
    public function raw(string $m, string $u, array $o = []): array { return $this->req($m, '/' . ltrim($u, '/'), null, $o); }
}

// ── Assertions ──
final class Fail extends Exception {}
function ok(mixed $cond, string $msg = 'assertion failed'): void { if (!$cond) throw new Fail($msg); }
function eq(mixed $actual, mixed $expected, string $msg = ''): void
{
    if ($actual !== $expected) throw new Fail(($msg ? "$msg: " : '') . 'expected ' . json_encode($expected) . ', got ' . json_encode($actual));
}
function st(array $r, int $status, string $msg = ''): void
{
    if ($r['status'] !== $status) throw new Fail(($msg ? "$msg: " : '') . "expected HTTP $status, got {$r['status']} " . substr($r['text'], 0, 300));
}

$results = [];
function test(string $name, callable $fn): void
{
    global $results;
    try {
        $fn();
        $results[] = true;
        echo "  ✓ $name\n";
    } catch (Throwable $e) {
        $results[] = false;
        echo "  ✗ $name\n      " . str_replace("\n", "\n      ", $e->getMessage()) . ($e instanceof Fail ? '' : ' (' . basename($e->getFile()) . ':' . $e->getLine() . ')') . "\n";
    }
}

$iso = static fn (int $secondsFromNow) => gmdate('Y-m-d\TH:i:s.000\Z', time() + $secondsFromNow);
$daysAgo = static fn (int $n) => $iso(-$n * 86400);
$ymdIn = static fn (int $n) => '1990-' . (new DateTimeImmutable("+$n days", new DateTimeZone('Africa/Kigali')))->format('m-d');
$PNG = hex2bin('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082');
$tmpFile = static function (string $bytes, string $name): CURLFile {
    $p = tempnam(sys_get_temp_dir(), 'kt');
    file_put_contents($p, $bytes);
    return new CURLFile($p, 'image/png', $name);
};

// ── Run ──
Migrator::migrate(true);
TestServer::start();
echo "Testing against database $testDb\n\n";

$A = new Client();
$B = new Client();
$aUser = $family = $friend = $memory = null;
$cats = [];
$byKind = static fn (string $k) => array_values(array_filter($GLOBALS['cats'], static fn ($c) => $c['kind'] === $k))[0];

test('1. A user can register, sign out and sign in', function () use ($A, $B, &$aUser) {
    $r = $A->post('/auth/register', ['name' => 'Amina Test', 'email' => 'Amina@Example.com', 'password' => 'correct-horse-1', 'timezone' => 'Africa/Kigali']);
    st($r, 201);
    eq($r['body']['user']['email'], 'amina@example.com');
    ok(!array_key_exists('password_hash', $r['body']['user']), 'password hash must never be returned');
    $aUser = $r['body']['user'];
    st($A->post('/auth/register', ['name' => 'Dup', 'email' => 'amina@example.com', 'password' => 'whatever-123']), 409);
    st($A->post('/auth/logout'), 200);
    st($A->get('/dashboard'), 401);
    st($A->post('/auth/login', ['email' => 'amina@example.com', 'password' => 'wrong-password']), 401);
    st($A->post('/auth/login', ['email' => 'AMINA@example.com', 'password' => 'correct-horse-1']), 200);
    eq($A->get('/auth/me')['body']['user']['id'], $aUser['id']);
    st($B->post('/auth/register', ['name' => 'Bruno Other', 'email' => 'bruno@example.com', 'password' => 'another-pass-2']), 201);
});

test('Onboarding saves groups, people, availability and preferences', function () use ($A) {
    $r = $A->post('/account/onboarding', [
        'groups' => ['family', 'friends'], 'people' => [['name' => 'Onboard Person', 'kind' => 'friends']],
        'availability' => ['evenings', 'weekends'], 'preferences' => ['gentle_reminders' => true, 'games_enabled' => false],
    ]);
    st($r, 200);
    eq($r['body']['user']['onboarding_completed'], 1);
    ok(count($A->get('/availability')['body']['slots']) >= 5, 'availability saved');
    eq($A->get('/auth/me')['body']['preferences']['games_enabled'], 0);
});

test('2. A user can add a family member', function () use ($A, &$cats, &$family, $byKind, $ymdIn) {
    $cats = $A->get('/categories')['body']['categories'];
    eq(count($cats), 6);
    $r = $A->post('/contacts', ['name' => 'Mama Grace', 'category_ids' => [$byKind('family')['id']], 'phone' => '+250 788 123 456', 'birthday' => $ymdIn(3)]);
    st($r, 201);
    $family = $r['body']['contact'];
    eq(array_column($family['categories'], 'kind'), ['family']);
    eq($family['effective_frequency'], 7);
});

test('3. A user can add a friend (quick add with just a name)', function () use ($A, &$friend, $byKind) {
    $r = $A->post('/contacts', ['name' => 'Daniel', 'category_ids' => [$byKind('friends')['id']]]);
    st($r, 201);
    $friend = $r['body']['contact'];
    $r = $A->post('/contacts', ['name' => 'No Group Person']);
    eq($r['body']['contact']['categories'][0]['kind'], 'other', 'defaults to Other');
});

test('4. A user can update a person (details, groups, rhythm, birthday sync)', function () use ($A, &$friend, $byKind) {
    $r = $A->patch("/contacts/{$friend['id']}", ['email' => 'daniel@example.com', 'category_ids' => [$byKind('friends')['id'], $byKind('family')['id']], 'preferred_contact_frequency' => 14, 'interests' => 'football, photography', 'birthday' => '1995-01-15']);
    st($r, 200);
    eq(count($r['body']['contact']['categories']), 2);
    eq($r['body']['contact']['effective_frequency'], 14);
    eq($r['body']['contact']['name'], 'Daniel', 'partial update keeps other fields');
    $dates = $A->get("/contacts/{$friend['id']}")['body']['important_dates'];
    eq(count(array_filter($dates, static fn ($d) => $d['date_type'] === 'birthday')), 1);
    st($A->patch("/contacts/{$friend['id']}", ['birthday' => null]), 200);
    eq(count($A->get("/contacts/{$friend['id']}")['body']['important_dates']), 0, 'clearing birthday removes the date');
    $r = $A->get("/contacts/{$friend['id']}");
    eq($r['body']['contact']['email'], 'daniel@example.com', 'partial update did not wipe email');
});

test('5. A user can record a conversation', function () use ($A, &$friend, $daysAgo, $iso) {
    $r = $A->post('/interactions', ['contact_id' => $friend['id'], 'interaction_type' => 'call', 'interaction_date' => $daysAgo(40), 'initiated_by' => 'me', 'is_meaningful' => true, 'description' => 'Talked about his new job']);
    st($r, 201);
    ok(str_ends_with($r['body']['interaction']['interaction_date'], 'Z'), 'dates are returned as ISO UTC');
    foreach ([50, 60] as $n) st($A->post('/interactions', ['contact_id' => $friend['id'], 'interaction_type' => 'message', 'interaction_date' => $daysAgo($n), 'initiated_by' => 'me']), 201);
    $r = $A->get("/contacts/{$friend['id']}");
    eq(count($r['body']['interactions']), 3);
    ok(preg_match('/initiated most of your recent recorded conversations/', $r['body']['insights']['insights'][0]['text'] ?? ''), 'initiation insight');
    $id = $r['body']['interactions'][0]['id'];
    $u = $A->patch("/interactions/$id", ['description' => 'Edited']);
    st($u, 200);
    eq($u['body']['interaction']['interaction_type'], 'call', 'partial interaction update keeps type');
    st($A->post('/interactions', ['contact_id' => $friend['id'], 'interaction_type' => 'call', 'interaction_date' => $iso(5 * 86400)]), 400, 'future dates are rejected');
});

test('6. The dashboard suggests someone to reconnect with, and dismissing works', function () use ($A, &$friend) {
    st($A->get('/dashboard'), 200);
    $all = $A->get('/suggestions')['body']['suggestions'];
    $rec = null;
    foreach ($all as $s) if ($s['type'] === 'reconnect' && $s['contact']['id'] === $friend['id']) $rec = $s;
    ok($rec, 'expected a reconnect suggestion for Daniel, got ' . json_encode(array_column($all, 'key')));
    eq($rec['source'], 'suggestion');
    ok(preg_match('/Last recorded conversation/', $rec['basis']), 'basis explains why');
    st($A->post('/suggestions/respond', ['key' => $rec['key'], 'action' => 'dismissed']), 200);
    ok(!in_array($rec['key'], array_column($A->get('/suggestions')['body']['suggestions'], 'key'), true), 'dismissed suggestion is hidden');
    $r = $A->post('/suggestions/pause', ['days' => 3]);
    ok($r['body']['paused_until'] ?? null, 'paused_until set');
    $p = $A->get('/suggestions')['body'];
    eq($p['paused'], true);
    ok(!in_array('reconnect', array_column($p['suggestions'], 'type'), true), 'no reconnect while paused');
    $A->post('/suggestions/pause', ['days' => 0]);
});

test('7. A user can create, postpone and complete a reminder', function () use ($A, &$family, $iso) {
    $r = $A->post('/reminders', ['contact_id' => $family['id'], 'title' => 'Call Mama', 'reminder_date' => $iso(-60), 'reminder_type' => 'call']);
    st($r, 201);
    $rem = $r['body']['reminder'];
    ok(in_array("reminder:{$rem['id']}", array_column($A->get('/suggestions')['body']['suggestions'], 'key'), true), 'due reminder appears in suggestions');
    $r = $A->post("/reminders/{$rem['id']}/postpone", ['days' => 1]);
    st($r, 200);
    ok(strtotime($r['body']['reminder']['reminder_date']) > time(), 'postponed into the future');
    $r = $A->patch("/reminders/{$rem['id']}", ['status' => 'done']);
    eq($r['body']['reminder']['status'], 'done');
    eq($r['body']['reminder']['title'], 'Call Mama', 'partial update keeps title');
    ok(!in_array($rem['id'], array_column($A->get('/reminders')['body']['reminders'], 'id'), true), 'done reminders leave the list');
});

test('8. A user can see an upcoming birthday', function () use ($A, &$family) {
    $r = $A->get('/dates?within_days=30');
    $b = null;
    foreach ($r['body']['dates'] as $d) if ($d['contact_id'] === $family['id'] && $d['date_type'] === 'birthday') $b = $d;
    ok($b, 'birthday listed');
    ok($b['next']['daysAway'] >= 2 && $b['next']['daysAway'] <= 4, "daysAway {$b['next']['daysAway']}");
    ok(in_array($b['id'], array_column($A->get('/dashboard')['body']['upcoming_dates'], 'id'), true), 'on dashboard');
    ok(in_array('birthday', array_column($A->get('/suggestions')['body']['suggestions'], 'type'), true), 'birthday suggestion');
});

test('9. A user can generate, save and rate conversation starters', function () use ($A, &$friend) {
    $seen = [];
    $personal = false;
    $exclude = [];
    for ($i = 0; $i < 12; $i++) {
        $q = http_build_query(['contact_id' => $friend['id'], 'depth' => 'light', 'exclude' => array_slice($exclude, -5)]);
        $r = $A->get("/starters?$q");
        st($r, 200);
        $seen[$r['body']['starter']['text']] = true;
        $exclude[] = $r['body']['starter']['text'];
        if ($r['body']['starter']['source'] === 'personal') $personal = true;
    }
    ok(count($seen) > 2, 'starters vary');
    ok($personal, 'personal starters use interests');
    $r = $A->get('/starters?kind=faith&depth=meaningful');
    ok(in_array($r['body']['starter']['kind'], ['faith', 'any'], true), 'faith or general starter');
    $s = $A->post('/starters/saved', ['text' => $r['body']['starter']['text'], 'is_useful' => true]);
    st($s, 201);
    eq(count($A->get('/starters/saved')['body']['starters']), 1);
    st($A->patch("/starters/saved/{$s['body']['starter']['id']}", ['is_useful' => false]), 200);
    st($A->patch('/starters/saved/999999', ['is_useful' => false]), 404, 'unknown saved starter');
});

test('10. A user can play a game (local deck, custom card, history, mood deck)', function () use ($A, $B, &$friend) {
    $r = $A->get('/games');
    ok(count($r['body']['games']) >= 25, 'at least 25 games');
    foreach (['family', 'friends', 'couples', 'colleagues', 'faith'] as $cat) ok(in_array($cat, array_column($r['body']['games'], 'category'), true), $cat);
    $types = array_column($r['body']['games'], 'game_type');
    foreach (['never_have_i_ever', 'most_likely', 'hot_seat', 'this_or_that', 'complete_sentence', 'two_truths', 'would_you_rather', 'trivia'] as $t) ok(in_array($t, $types, true), "format $t");
    ok(in_array('general', array_column($r['body']['games'], 'category'), true), 'games for everyone');
    eq(count($A->get('/games?category=general')['body']['games']) >= 7, true, 'category filter');
    $tot = $A->get('/games/this-or-that/deck?count=3')['body']['questions'];
    eq(count($tot[0]['options']), 2, 'this-or-that has two options');
    $r = $A->get('/games/bible-trivia/deck?count=5');
    eq(count($r['body']['questions']), 5);
    foreach ($r['body']['questions'] as $q) ok(in_array($q['correct_answer'], $q['options'], true), 'answer among options');
    st($A->post('/games/bible-trivia/questions', ['options' => ['Peter', 'John'], 'correct_answer' => 'Peter']), 400, 'question text is required');
    st($A->post('/games/bible-trivia/questions', ['text' => 'Custom: who walked on water with Jesus?', 'options' => ['Peter', 'John'], 'correct_answer' => 'Peter']), 201);
    eq(count($B->get('/games/bible-trivia')['body']['custom_questions']), 0, 'custom cards are private');
    ok(count($A->get('/games/mood?mood=deep&category=couples&count=5')['body']['questions']) >= 1, 'mood deck');
    eq(count($A->get('/games/friends-would-you-rather/deck?count=3')['body']['questions'][0]['options']), 2);
    st($A->post('/games/bible-trivia/plays', ['players' => ['Amina', 'Daniel'], 'questions_played' => 5, 'summary' => 'Amina 3, Daniel 2', 'contact_id' => $friend['id']]), 201);
    eq(count($A->get('/games/history')['body']['plays']), 1);
});

test('10b. Group game: code join as a guest, answer, reveal, score, finish', function () use ($A, $B) {
    $r = $A->post('/sessions', ['slug' => 'bible-trivia', 'count' => 2, 'host_plays' => true, 'host_name' => 'Amina']);
    st($r, 201);
    $s = $r['body']['state']['session'];
    ok(preg_match('/^[a-f0-9]{32,64}$/', $s['join_token']), 'join token for the QR code');
    $join = $s['join_token'];
    $guest = new Client();
    eq($guest->post('/public/sessions/lookup', ['code' => strtolower($s['code'])])['body']['token'] ?? null, $join);
    $r = $guest->post("/public/sessions/$join/join", ['display_name' => 'Youth Leader']);
    st($r, 201);
    $H = ['headers' => ['X-Participant-Token' => $r['body']['participant_token']]];
    $r = $guest->get("/public/sessions/$join/state", $H);
    eq($r['body']['state']['status'], 'lobby');
    ok(!str_contains($r['text'], 'amina@example.com'), 'no host account details leak');
    st($guest->get("/sessions/{$s['id']}"), 401, 'guests cannot use host endpoints');
    st($B->post("/sessions/{$s['id']}/control", ['action' => 'start']), 403, 'other users cannot control the session');
    st($A->post("/sessions/{$s['id']}/control", ['action' => 'start']), 200);
    $q = $guest->get("/public/sessions/$join/state", $H)['body']['state']['question'];
    ok(!array_key_exists('correct_answer', $q) || $q['correct_answer'] === null, 'answer hidden before reveal');
    eq($guest->get("/public/sessions/$join/state", $H)['body']['state']['question']['options'], $q['options'], 'option order is stable between polls');
    $correct = Db::value('SELECT correct_answer FROM questions WHERE id = ?', [$q['id']]);
    st($guest->post("/public/sessions/$join/answer", ['question_id' => $q['id'], 'answer' => $correct], $H), 200);
    st($guest->post("/public/sessions/$join/answer", ['question_id' => $q['id'], 'answer' => $correct], $H), 400, 'one answer per question');
    $A->post("/sessions/{$s['id']}/control", ['action' => 'reveal']);
    $st = $guest->get("/public/sessions/$join/state", $H)['body']['state'];
    eq($st['question']['correct_answer'], $correct);
    eq($st['me']['is_correct'], true);
    $yl = array_values(array_filter($st['participants'], static fn ($p) => $p['name'] === 'Youth Leader'))[0];
    eq($yl['score'], 1);
    $A->post("/sessions/{$s['id']}/control", ['action' => 'next']);
    $A->post("/sessions/{$s['id']}/control", ['action' => 'next']);
    eq($guest->get("/public/sessions/$join/state", $H)['body']['state']['status'], 'finished');
    st($guest->get("/public/sessions/$join/state", ['headers' => ['X-Participant-Token' => str_repeat('f', 64)]]), 401, 'bad participant tokens are rejected');
    st($guest->get('/public/sessions/0123456789abcdef0123456789abcdef/state', $H), 404);
    Db::exec('UPDATE game_sessions SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE id = ?', [$s['id']]);
    $hist = $A->get('/games/history')['body']['sessions'];
    eq($hist[0]['status'], 'finished', 'expired sessions show as finished');
});

test('11. A user can record a memory with a photo, and it drives a follow-up', function () use ($A, &$friend, &$memory, $PNG, $tmpFile) {
    $r = $A->post('/memories', null, ['form' => [
        'title' => 'Daniel was preparing for an important interview', 'memory_type' => 'plan', 'contact_id' => (string) $friend['id'],
        'memory_date' => gmdate('Y-m-d', time() - 5 * 86400), 'follow_up_date' => gmdate('Y-m-d', time() - 86400),
        'image' => $tmpFile($PNG, 'photo.png'),
    ]]);
    st($r, 201);
    $memory = $r['body']['memory'];
    ok(preg_match('#^media/\d+/[a-f0-9]{32}\.png$#', $memory['image_path']), 'image path ' . $memory['image_path']);
    st($A->raw('GET', $memory['image_path']), 200);
    $s = null;
    foreach ($A->get('/suggestions')['body']['suggestions'] as $x) if ($x['key'] === "followup:{$memory['id']}") $s = $x;
    ok($s, 'follow-up suggestion created');
    ok(preg_match('/important interview/', $s['title']), 'title mentions memory');
    // Update with multipart (POST + method override, as the browser does) and keep the photo
    $u = $A->req('POST', "/api/memories/{$memory['id']}", null, ['headers' => ['X-HTTP-Method-Override' => 'PATCH'], 'form' => ['description' => 'Went well', 'follow_up_done' => '1']]);
    st($u, 200);
    eq($u['body']['memory']['image_path'], $memory['image_path'], 'photo kept');
    eq($u['body']['memory']['memory_type'], 'plan', 'partial memory update keeps type');
    eq($u['body']['memory']['follow_up_done'], 1);
    $r = $A->post('/memories', null, ['form' => ['title' => 'Not an image', 'memory_date' => '2026-01-01', 'image' => $tmpFile('<script>alert(1)</script> padding padding', 'x.png')]]);
    st($r, 400, 'fake images are rejected by content, not by name');
});

test('12. A user cannot access another user’s private information', function () use ($A, $B, &$family, &$friend, &$memory, $daysAgo) {
    $checks = [
        ['get', "/contacts/{$family['id']}", null], ['patch', "/contacts/{$family['id']}", ['name' => 'Hacked']], ['del', "/contacts/{$family['id']}", null],
        ['patch', "/memories/{$memory['id']}", ['title' => 'Hacked']], ['del', "/memories/{$memory['id']}", null],
        ['post', "/contacts/{$family['id']}/archive", []],
    ];
    foreach ($checks as [$m, $u, $b]) st($B->$m($u, ...($b === null ? [] : [$b])), 404, strtoupper($m) . " $u for another user");
    st($B->post('/interactions', ['contact_id' => $family['id'], 'interaction_date' => $daysAgo(1)]), 404, 'cannot log against someone else’s contact');
    st($B->post('/reminders', ['contact_id' => $family['id'], 'title' => 'x', 'reminder_date' => $daysAgo(-1)]), 404);
    eq(count($B->get('/contacts')['body']['contacts']), 0);
    eq(count($B->get('/memories')['body']['memories']), 0);
    st($B->get("/starters?contact_id={$friend['id']}"), 404);
    st($B->raw('GET', $memory['image_path']), 404, 'private photos are not served to others');
    st((new Client())->raw('GET', $memory['image_path']), 404, 'or to guests');
    eq(count($B->get("/interactions?contact_id={$friend['id']}")['body']['interactions']), 0);
    eq($A->get("/contacts/{$family['id']}")['body']['contact']['name'], 'Mama Grace', 'data untouched');
});

test('16. Phone contacts sync automatically (create, link, update, keep Kindred edits, delete, isolation)', function () use ($A, $B) {
    $C = new Client();
    st($C->post('/auth/register', ['name' => 'Sync Tester', 'email' => 'sync@example.com', 'password' => 'sync-password-1', 'timezone' => 'Africa/Kigali']), 201);
    $dev = 'android-test-device-01';
    // Someone already added by hand: the phone entry with the same number links to them instead of duplicating.
    $manual = $C->post('/contacts', ['name' => 'Aline M.', 'phone' => '0788 123 456'])['body']['contact'];
    $r = $C->post('/contacts/sync', ['device_id' => $dev, 'platform' => 'android', 'device_name' => 'Pixel', 'upserts' => [
        ['ref' => '1', 'name' => 'Aline Mukamana', 'phones' => ['+250 788 123 456'], 'emails' => ['ALINE@example.com'], 'birthday' => '--03-14'],
        ['ref' => '2', 'name' => 'Eric Plumber', 'phones' => ['+250 722 000 111']],
        ['ref' => '3', 'name' => 'Grace', 'phones' => ['+250 733 444 555'], 'birthday' => '1995-07-02'],
        ['ref' => '4', 'name' => '   ', 'phones' => ['12345']],
    ]]);
    st($r, 200);
    eq([$r['body']['created'], $r['body']['linked'], $r['body']['skipped']], [2, 1, 1], 'created/linked/skipped');
    $links = array_column($r['body']['links'], 'contact_id', 'ref');
    eq($links['1'], $manual['id'], 'linked by phone number');
    $aline = $C->get("/contacts/{$manual['id']}")['body']['contact'];
    eq($aline['name'], 'Aline M.', 'existing name kept');
    eq($aline['email'], 'aline@example.com', 'missing email filled in');
    eq([$aline['birthday'], $aline['birthday_has_year']], ['2000-03-14', 0], 'birthday without year');
    $grace = $C->get("/contacts/{$links['3']}")['body']['contact'];
    eq([$grace['source'], $grace['phone_links']], ['phone', 1]);
    ok(array_filter($C->get('/dates')['body']['dates'], fn ($d) => $d['contact_id'] === $links['3'] && $d['date_type'] === 'birthday'), 'birthday mirrored into dates');
    eq(count($C->get('/contacts')['body']['contacts']), 3);

    // Re-sending the same entries changes nothing; a name change on the phone flows through…
    $r = $C->post('/contacts/sync', ['device_id' => $dev, 'upserts' => [['ref' => '2', 'name' => 'Eric Plumber', 'phones' => ['+250 722 000 111']], ['ref' => '3', 'name' => 'Grace Uwase', 'phones' => ['+250 733 444 555'], 'birthday' => '1995-07-02']]]);
    eq([$r['body']['unchanged'], $r['body']['updated']], [1, 1]);
    eq($C->get("/contacts/{$links['3']}")['body']['contact']['name'], 'Grace Uwase');
    // …but an edit made in Kindred wins over later phone changes to that field.
    $C->patch("/contacts/{$links['3']}", ['name' => 'Auntie Grace']);
    $C->post('/contacts/sync', ['device_id' => $dev, 'upserts' => [['ref' => '3', 'name' => 'Grace U.', 'phones' => ['+250 733 999 999'], 'birthday' => '1995-07-02']]]);
    $g = $C->get("/contacts/{$links['3']}")['body']['contact'];
    eq([$g['name'], $g['phone']], ['Auntie Grace', '+250 733 999 999'], 'Kindred name kept, phone number updated');

    // Unsorted synced people don't get reconnect nudges.
    $keys = array_column($C->get('/suggestions')['body']['suggestions'], 'key');
    ok(!in_array("reconnect:{$links['2']}", $keys, true), 'no nudge for an unsorted phone contact');

    // Deleting on the phone: untouched people go, people with history stay.
    $C->post('/interactions', ['contact_id' => $links['3'], 'interaction_date' => gmdate('Y-m-d\TH:i:s\Z', time() - 3600)]);
    $r = $C->post('/contacts/sync', ['device_id' => $dev, 'removed' => ['2', '3', 'unknown-ref']]);
    eq([$r['body']['removed'], $r['body']['kept']], [1, 1]);
    st($C->get("/contacts/{$links['2']}"), 404, 'untouched synced person removed');
    st($C->get("/contacts/{$links['3']}"), 200, 'person with a recorded conversation kept');

    // State for a reinstalled app, device list, other users can't see any of it, and disconnecting.
    eq(array_column($C->get("/contacts/sync?device_id=$dev")['body']['links'], 'ref'), ['1']);
    eq($C->get('/contacts/sync/devices')['body']['devices'][0]['contacts'], 1);
    eq($B->get("/contacts/sync?device_id=$dev")['body']['links'], [], 'another account sees nothing');
    st($B->post('/contacts/sync', ['device_id' => 'x']), 400, 'invalid device id rejected');
    st($C->post('/contacts/sync', ['device_id' => $dev, 'upserts' => array_fill(0, 251, ['ref' => 'a', 'name' => 'b'])]), 400, 'batch size limit');
    st((new Client())->post('/contacts/sync', ['device_id' => $dev]), 401, 'needs sign-in');
    eq($C->post('/contacts/sync/disconnect', ['device_id' => $dev, 'remove_people' => true])['body'], ['removed' => 0, 'kept' => 1]);
    eq($C->get('/contacts/sync/devices')['body']['devices'], []);
    st($C->get("/contacts/{$manual['id']}"), 200, 'hand-added person never removed');
});

test('Notifications are generated once (deduplicated) and can be read', function () use ($A, &$aUser) {
    Db::exec('UPDATE user_preferences SET quiet_start = NULL, quiet_end = NULL WHERE user_id = ?', [$aUser['id']]);
    Db::exec('DELETE FROM availability WHERE user_id = ?', [$aUser['id']]);
    Db::exec('DELETE FROM notifications WHERE user_id = ?', [$aUser['id']]); // the dashboard may already have created them
    $first = Notifications::runForUser($aUser['id']);
    $second = Notifications::runForUser($aUser['id']);
    ok($first >= 1, "expected notifications, got $first");
    eq($second, 0, 'no duplicates on re-run');
    $r = $A->get('/notifications');
    ok($r['body']['unread'] >= 1, 'unread count');
    ok(!str_starts_with($r['body']['notifications'][0]['link'] ?? 'x', '/'), 'links are relative');
    $A->post('/notifications/read-all');
    eq($A->get('/notifications')['body']['unread'], 0);
});

test('15a. Invalid input is rejected with clear field errors', function () use ($A) {
    $r = $A->post('/contacts', ['name' => '']);
    st($r, 400);
    ok(isset($r['body']['details']['fields']['name']), 'name error');
    eq($A->post('/contacts', ['name' => 'X', 'email' => 'not-an-email'])['body']['details']['fields']['email'] ?? null, 'Please enter a valid email address.');
    st($A->post('/contacts', ['name' => 'X', 'birthday' => '2026-02-30']), 400);
    st($A->post('/auth/register', ['name' => 'x', 'email' => 'x@example.com', 'password' => 'short']), 400);
    st($A->get('/contacts/abc'), 404);
    st($A->post('/contacts', ['name' => 'No CSRF header'], ['csrf' => false]), 403, 'requests without the app header are blocked');
    st($A->post('/contacts', ['name' => "Robert'); DROP TABLE contacts;--"]), 201, 'SQL-looking input is stored safely as text');
    eq(count($A->get('/contacts?q=' . rawurlencode("' OR 1=1 --"))['body']['contacts']), 0);
    st($A->req('POST', '/api/contacts', null, ['headers' => ['Content-Type' => 'application/json'], 'form' => '{bad json']), 400, 'malformed JSON');
});

test('Data export and archive', function () use ($A, &$family) {
    $r = $A->get('/account/export');
    st($r, 200);
    ok(count($r['body']['people']) >= 3 && count($r['body']['memories']) === 1, 'export contents');
    ok(!str_contains($r['text'], 'password_hash'), 'no password hash in export');
    eq($A->post("/contacts/{$family['id']}/archive", ['archived' => true])['body']['contact']['is_archived'], 1);
    ok(!in_array($family['id'], array_column($A->get('/contacts')['body']['contacts'], 'id'), true), 'hidden from list');
    ok(in_array($family['id'], array_column($A->get('/contacts?archived=1')['body']['contacts'], 'id'), true), 'in archive');
    $A->post("/contacts/{$family['id']}/archive", ['archived' => false]);
});

test('14. Data persists after restarting the server', function () use ($A, &$friend) {
    TestServer::stop();
    TestServer::start();
    $r = $A->get("/contacts/{$friend['id']}");
    st($r, 200, 'session survives restart (stored in MySQL)');
    eq($r['body']['contact']['email'], 'daniel@example.com');
    eq(count($r['body']['interactions']), 3);
});

test('15b. A failed database connection is handled gracefully (503, friendly message)', function () {
    $base = TestServer::start(['DB_PORT' => '1', 'DB_HOST' => '127.0.0.1', 'APP_DEBUG' => 'false', 'APP_ENV' => 'development']);
    $c = new Client($base);
    st($c->get('/health'), 503);
    $r = $c->post('/auth/login', ['email' => 'a@b.co', 'password' => 'x']);
    st($r, 503);
    ok(preg_match('/trouble reaching our database/', $r['body']['error'] ?? ''), 'friendly message');
    st($c->raw('GET', '/'), 200, 'pages still load');
    st($c->raw('GET', '/dashboard'), 200, 'clean URLs work');
    st($c->raw('GET', '/no-such-page'), 404);
});

test('A user can delete their account and all data', function () use ($B) {
    st($B->del('/account', ['password' => 'wrong']), 401);
    st($B->del('/account', ['password' => 'another-pass-2']), 200);
    st($B->post('/auth/login', ['email' => 'bruno@example.com', 'password' => 'another-pass-2']), 401);
});

TestServer::stop();
foreach ($GLOBALS['__extra_procs'] ?? [] as $p) { proc_terminate($p); proc_close($p); }
$failed = count(array_filter($results, static fn ($x) => !$x));
echo "\n" . (count($results) - $failed) . '/' . count($results) . " passed\n";
exit($failed ? 1 : 0);
