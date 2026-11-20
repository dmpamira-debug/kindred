<?php
declare(strict_types=1);

/** Every API endpoint. Paths are relative to /api. */

use App\Controllers\AccountController as Account;
use App\Controllers\AuthController as Auth;
use App\Controllers\CircleController as Circle;
use App\Controllers\ConnectController as Connect;
use App\Controllers\GameController as Game;
use App\Core\Db;
use App\Core\Router;
use App\Core\V;
use App\Schemas as S;

return static function (Router $r): void {
    $auth = ['auth' => true];
    $with = static fn (array $schema, array $extra = []) => ['auth' => true, 'body' => $schema] + $extra;

    // ── Health ──
    $r->get('/health', static function () {
        try {
            Db::value('SELECT 1');
            return [200, ['ok' => true, 'database' => 'connected']];
        } catch (\Throwable $e) {
            return [503, ['ok' => false, 'database' => 'unavailable']];
        }
    });

    // ── Auth ──
    $r->post('/auth/register', [Auth::class, 'register'], ['limit' => 'auth', 'body' => S::register()]);
    $r->post('/auth/login', [Auth::class, 'login'], ['limit' => 'auth', 'body' => S::login()]);
    $r->post('/auth/logout', [Auth::class, 'logout']);
    $r->get('/auth/me', [Auth::class, 'me']);

    // ── Public game sessions (guests, no account) ──
    $r->post('/public/sessions/lookup', [Game::class, 'lookup'], ['limit' => 'join', 'body' => S::lookupCode()]);
    $r->post('/public/sessions/{token}/join', [Game::class, 'join'], ['limit' => 'join', 'body' => S::joinSession()]);
    $r->get('/public/sessions/{token}/state', [Game::class, 'publicState'], ['limit' => 'game']);
    $r->post('/public/sessions/{token}/answer', [Game::class, 'answer'], ['limit' => 'game', 'body' => S::answer()]);

    // ── Account & settings ──
    $r->get('/account', [Account::class, 'show'], $auth);
    $r->patch('/account', [Account::class, 'update'], $with(S::profile()));
    $r->post('/account/avatar', [Account::class, 'uploadAvatar'], $auth);
    $r->delete('/account/avatar', [Account::class, 'removeAvatar'], $auth);
    $r->post('/account/password', [Account::class, 'changePassword'], $with(S::changePassword(), ['limit' => 'auth']));
    $r->patch('/account/preferences', [Account::class, 'preferences'], $with(S::preferences()));
    $r->post('/account/onboarding', [Account::class, 'onboarding'], $with(S::onboarding()));
    $r->get('/account/export', [Account::class, 'export'], $auth);
    $r->delete('/account', [Account::class, 'delete'], $with(S::deleteAccount(), ['limit' => 'auth']));

    $r->get('/notifications', [Account::class, 'notifications'], $auth);
    $r->post('/notifications/read-all', [Account::class, 'readAllNotifications'], $auth);
    $r->post('/notifications/{id}/read', [Account::class, 'readNotification'], $auth);

    // ── Dashboard & insights ──
    $r->get('/dashboard', [Connect::class, 'dashboard'], $auth);
    $r->get('/insights', [Connect::class, 'overviewInsights'], $auth);

    // ── Groups ──
    $r->get('/categories', [Circle::class, 'listCategories'], $auth);
    $r->post('/categories', [Circle::class, 'createCategory'], $with(S::category()));
    $r->patch('/categories/{id}', [Circle::class, 'updateCategory'], $with(V::partial(S::category())));
    $r->delete('/categories/{id}', [Circle::class, 'deleteCategory'], $auth);

    // ── People ──
    $r->get('/contacts', [Circle::class, 'listContacts'], $auth);
    $r->post('/contacts', [Circle::class, 'createContact'], $with(S::contact()));
    $r->post('/contacts/import', [Circle::class, 'bulkImport'], $with(S::contactBulk()));
    // Automatic address-book sync from the mobile app (registered before /contacts/{id}).
    $r->post('/contacts/sync', [Circle::class, 'phoneSync'], $with(S::phoneSync()));
    $r->get('/contacts/sync', [Circle::class, 'phoneSyncState'], $auth);
    $r->get('/contacts/sync/devices', [Circle::class, 'phoneDevices'], $auth);
    $r->post('/contacts/sync/disconnect', [Circle::class, 'phoneDisconnect'], $with(S::phoneDisconnect()));
    $r->get('/contacts/{id}', [Circle::class, 'getContact'], $auth);
    $r->patch('/contacts/{id}', [Circle::class, 'updateContact'], $with(V::partial(S::contact())));
    $r->post('/contacts/{id}/archive', [Circle::class, 'archiveContact'], $with(S::archive()));
    $r->delete('/contacts/{id}', [Circle::class, 'deleteContact'], $auth);
    $r->post('/contacts/{id}/photo', [Circle::class, 'uploadContactPhoto'], $auth);
    $r->delete('/contacts/{id}/photo', [Circle::class, 'removeContactPhoto'], $auth);

    // ── Interactions ──
    $r->get('/interactions', [Circle::class, 'listInteractions'], $auth);
    $r->post('/interactions', [Circle::class, 'createInteraction'], $with(S::interaction()));
    $r->patch('/interactions/{id}', [Circle::class, 'updateInteraction'], $with(S::interactionUpdate()));
    $r->delete('/interactions/{id}', [Circle::class, 'deleteInteraction'], $auth);

    // ── Important dates ──
    $r->get('/dates', [Circle::class, 'listDates'], $auth);
    $r->post('/dates', [Circle::class, 'createDate'], $with(S::importantDate()));
    $r->patch('/dates/{id}', [Circle::class, 'updateDate'], $with(V::partial(S::importantDate())));
    $r->delete('/dates/{id}', [Circle::class, 'deleteDate'], $auth);

    // ── Reconnect ──
    $r->get('/suggestions', [Connect::class, 'listSuggestions'], $auth);
    $r->post('/suggestions/respond', [Connect::class, 'respondSuggestion'], $with(S::suggestionResponse()));
    $r->post('/suggestions/pause', [Connect::class, 'pauseSuggestions'], $with(S::pause()));
    $r->get('/reminders', [Connect::class, 'listReminders'], $auth);
    $r->post('/reminders', [Connect::class, 'createReminder'], $with(S::reminder()));
    $r->patch('/reminders/{id}', [Connect::class, 'updateReminder'], $with(S::reminderUpdate()));
    $r->post('/reminders/{id}/postpone', [Connect::class, 'postponeReminder'], $with(S::postpone()));
    $r->delete('/reminders/{id}', [Connect::class, 'deleteReminder'], $auth);
    $r->get('/availability', [Connect::class, 'getAvailability'], $auth);
    $r->put('/availability', [Connect::class, 'setAvailability'], $with(S::availability()));

    // ── Memories (multipart when a photo is attached) ──
    $r->get('/memories', [Connect::class, 'listMemories'], $auth);
    $r->post('/memories', [Connect::class, 'createMemory'], $with(S::memory()));
    $r->patch('/memories/{id}', [Connect::class, 'updateMemory'], $with(V::partial(S::memory())));
    $r->delete('/memories/{id}', [Connect::class, 'deleteMemory'], $auth);

    // ── Conversation starters ──
    $r->get('/starters', [Connect::class, 'getStarter'], ['auth' => true, 'query' => S::starterQuery()]);
    $r->get('/starters/saved', [Connect::class, 'listSavedStarters'], $auth);
    $r->post('/starters/saved', [Connect::class, 'saveStarter'], $with(S::savedStarter()));
    $r->patch('/starters/saved/{id}', [Connect::class, 'updateSavedStarter'], $with(S::useful()));
    $r->delete('/starters/saved/{id}', [Connect::class, 'deleteSavedStarter'], $auth);

    // ── Games ──
    $r->get('/games', [Game::class, 'listGames'], $auth);
    $r->get('/games/history', [Game::class, 'history'], $auth);
    $r->get('/games/mood', [Game::class, 'moodDeck'], ['auth' => true, 'query' => S::moodQuery()]);
    $r->delete('/games/questions/{id}', [Game::class, 'deleteQuestion'], $auth);
    $r->get('/games/{slug}', [Game::class, 'getGame'], $auth);
    $r->get('/games/{slug}/deck', [Game::class, 'deck'], ['auth' => true, 'query' => S::deckQuery()]);
    $r->post('/games/{slug}/questions', [Game::class, 'addQuestion'], $with(S::customQuestion()));
    $r->post('/games/{slug}/plays', [Game::class, 'recordPlay'], $with(S::gamePlay()));

    $r->post('/sessions', [Game::class, 'createSession'], $with(S::createSession()));
    $r->get('/sessions/{id}', [Game::class, 'hostState'], $auth);
    $r->post('/sessions/{id}/control', [Game::class, 'control'], $with(S::sessionControl()));
    $r->delete('/sessions/{id}/participants/{participantId}', [Game::class, 'removeParticipant'], $auth);
};
