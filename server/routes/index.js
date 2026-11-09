'use strict';
const express = require('express');
const { requireAuth, validate, idParam, authLimiter, joinLimiter, publicGameLimiter } = require('../middleware');
const { singleImage } = require('../middleware/upload');
const { schemas } = require('../utils/validators');
const db = require('../config/db');
const auth = require('../controllers/authController');
const circle = require('../controllers/circleController');
const connect = require('../controllers/connectController');
const games = require('../controllers/gameController');
const account = require('../controllers/accountController');

const v = validate;
const router = express.Router();

// ── Health ──
router.get('/health', async (_req, res) => {
  try {
    await db.ping();
    res.json({ ok: true, database: 'connected' });
  } catch (err) {
    res.status(503).json({ ok: false, database: 'unavailable', error: err.code || 'DB_ERROR' });
  }
});

// ── Auth ──
router.post('/auth/register', authLimiter, v(schemas.register), auth.register);
router.post('/auth/login', authLimiter, v(schemas.login), auth.login);
router.post('/auth/logout', auth.logout);
router.get('/auth/me', auth.me);

// ── Public game sessions (guests, no account) ──
router.post('/public/sessions/lookup', joinLimiter, v(schemas.lookupCode), games.lookup);
router.post('/public/sessions/:token/join', joinLimiter, v(schemas.joinSession), games.join);
router.get('/public/sessions/:token/state', publicGameLimiter, games.publicState);
router.post('/public/sessions/:token/answer', publicGameLimiter, v(schemas.answer), games.answer);

// Everything below requires a signed-in user.
router.use(requireAuth);

// ── Account & settings ──
router.get('/account', account.getAccount);
router.patch('/account', v(schemas.profile), account.updateProfile);
router.post('/account/avatar', singleImage('photo'), account.uploadAvatar);
router.delete('/account/avatar', account.removeAvatar);
router.post('/account/password', authLimiter, v(schemas.changePassword), account.changePassword);
router.patch('/account/preferences', v(schemas.preferences), account.updatePreferences);
router.post('/account/onboarding', v(schemas.onboarding), account.completeOnboarding);
router.get('/account/export', account.exportData);
router.delete('/account', authLimiter, v(schemas.deleteAccount), account.deleteAccount);

router.get('/notifications', account.listNotifications);
router.post('/notifications/read-all', account.readAllNotifications);
router.post('/notifications/:id/read', idParam, account.readNotification);

// ── Dashboard & insights ──
router.get('/dashboard', connect.dashboard);
router.get('/insights', connect.overviewInsights);

// ── Groups ──
router.get('/categories', circle.listCategories);
router.post('/categories', v(schemas.category), circle.createCategory);
router.patch('/categories/:id', idParam, v(schemas.categoryUpdate), circle.updateCategory);
router.delete('/categories/:id', idParam, circle.deleteCategory);

// ── People ──
router.get('/contacts', circle.listContacts);
router.post('/contacts', v(schemas.contact), circle.createContact);
router.post('/contacts/import', v(schemas.contactBulk), circle.bulkImport);
router.get('/contacts/:id', idParam, circle.getContact);
router.patch('/contacts/:id', idParam, v(schemas.contact.partial()), circle.updateContact);
router.post('/contacts/:id/archive', idParam, circle.archiveContact);
router.delete('/contacts/:id', idParam, circle.deleteContact);
router.post('/contacts/:id/photo', idParam, singleImage('photo'), circle.uploadContactPhoto);
router.delete('/contacts/:id/photo', idParam, circle.removeContactPhoto);

// ── Interactions ──
router.get('/interactions', circle.listInteractions);
router.post('/interactions', v(schemas.interaction), circle.createInteraction);
router.patch('/interactions/:id', idParam, v(schemas.interactionUpdate), circle.updateInteraction);
router.delete('/interactions/:id', idParam, circle.deleteInteraction);

// ── Important dates ──
router.get('/dates', circle.listDates);
router.post('/dates', v(schemas.importantDate), circle.createDate);
router.patch('/dates/:id', idParam, v(schemas.importantDateUpdate), circle.updateDate);
router.delete('/dates/:id', idParam, circle.deleteDate);

// ── Reconnect ──
router.get('/suggestions', connect.listSuggestions);
router.post('/suggestions/respond', v(schemas.suggestionResponse), connect.respondSuggestion);
router.post('/suggestions/pause', v(schemas.pause), connect.pauseSuggestions);
router.get('/reminders', connect.listReminders);
router.post('/reminders', v(schemas.reminder), connect.createReminder);
router.patch('/reminders/:id', idParam, v(schemas.reminderUpdate), connect.updateReminder);
router.post('/reminders/:id/postpone', idParam, v(schemas.postpone), connect.postponeReminder);
router.delete('/reminders/:id', idParam, connect.deleteReminder);
router.get('/availability', connect.getAvailability);
router.put('/availability', v(schemas.availability), connect.setAvailability);

// ── Memories ──
router.get('/memories', connect.listMemories);
router.post('/memories', singleImage('image'), v(schemas.memory), connect.createMemory);
router.patch('/memories/:id', idParam, singleImage('image'), v(schemas.memory.partial()), connect.updateMemory);
router.delete('/memories/:id', idParam, connect.deleteMemory);

// ── Conversation starters ──
router.get('/starters', v(schemas.starterQuery, 'query'), connect.getStarter);
router.get('/starters/saved', connect.listSavedStarters);
router.post('/starters/saved', v(schemas.savedStarter), connect.saveStarter);
router.patch('/starters/saved/:id', idParam, connect.updateSavedStarter);
router.delete('/starters/saved/:id', idParam, connect.deleteSavedStarter);

// ── Games ──
router.get('/games', games.listGames);
router.get('/games/history', games.history);
router.get('/games/mood', v(schemas.moodQuery, 'query'), games.moodDeck);
router.delete('/games/questions/:id', idParam, games.deleteQuestion);
router.get('/games/:slug', games.getGame);
router.get('/games/:slug/deck', v(schemas.deckQuery, 'query'), games.deck);
router.post('/games/:slug/questions', v(schemas.customQuestion), games.addQuestion);
router.post('/games/:slug/plays', v(schemas.gamePlay), games.recordPlay);

router.post('/sessions', v(schemas.createSession), games.createSession);
router.get('/sessions/:id', idParam, games.hostState);
router.post('/sessions/:id/control', idParam, v(schemas.sessionControl), games.control);
router.delete('/sessions/:id/participants/:participantId', idParam, games.removeParticipant);

module.exports = router;
