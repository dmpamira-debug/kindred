'use strict';
/** Reconnect (suggestions, reminders, availability), memories, conversation starters, dashboard and insights. */
const db = require('../config/db');
const users = require('../models/users');
const contactsModel = require('../models/contacts');
const memories = require('../models/memories');
const reminders = require('../models/reminders');
const importantDates = require('../models/importantDates');
const { availability, savedStarters, notifications } = require('../models/misc');
const suggestionEngine = require('../services/suggestionEngine');
const notificationService = require('../services/notificationService');
const starterService = require('../services/starterService');
const insights = require('../services/insightsService');
const availabilityService = require('../services/availabilityService');
const calendar = require('../services/integrations/calendar');
const { saveImage, deleteImage } = require('../middleware/upload');
const { badRequest, notFound } = require('../utils/errors');
const { nowIn, todayIn, nextOccurrence, dayjs } = require('../utils/dates');

// ── Dashboard ──
function greeting(hour) {
  if (hour < 5) return 'Hello';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

async function dashboard(req, res) {
  const userId = req.userId;
  // Generate any due in-app notifications right away (the scheduler also does this in the background).
  await notificationService.runForUser(userId).catch((err) => console.error('[dashboard] notify', err.message));
  const user = await users.findById(userId);
  const { suggestions, paused, paused_until: pausedUntil, availability: window, prefs } = await suggestionEngine.build(userId);
  const today = todayIn(user.timezone);
  const contacts = await contactsModel.list(userId);
  const dates = (await importantDates.list(userId))
    .map((d) => ({ ...d, next: nextOccurrence(d.event_date, d.recurring, today, d.birthday_has_year !== 0) }))
    .filter((d) => d.next && d.next.daysAway >= 0 && d.next.daysAway <= 30)
    .sort((a, b) => a.next.daysAway - b.next.daysAway);
  const [{ n: contactedRecently }] = await db.query(
    'SELECT COUNT(DISTINCT contact_id) AS n FROM interactions WHERE user_id = ? AND interaction_date >= UTC_TIMESTAMP() - INTERVAL 30 DAY', [userId]
  );
  const recentMemories = await memories.list(userId, { limit: 3 });
  const upcomingReminders = (await reminders.list(userId, { status: 'pending' })).slice(0, 5);

  res.json({
    greeting: `${greeting(nowIn(user.timezone).hour())}, ${user.name.split(' ')[0]}!`,
    tagline: 'Let’s make time for the people who matter.',
    availability_hint: paused ? null : window.phrase,
    paused, paused_until: pausedUntil,
    onboarding_completed: Boolean(user.onboarding_completed),
    suggestions: suggestions.slice(0, prefs.max_daily_suggestions + suggestions.filter((s) => s.type === 'reminder').length),
    total_suggestions: suggestions.length,
    upcoming_dates: dates.slice(0, 6),
    overview: {
      circle_size: contacts.length,
      contacted_last_30_days: contactedRecently,
      upcoming_birthdays: dates.filter((d) => d.date_type === 'birthday').length,
      reconnect_suggestions: suggestions.filter((s) => s.type === 'reconnect').length,
    },
    recent_memories: recentMemories,
    upcoming_reminders: upcomingReminders,
    unread_notifications: await notifications.unreadCount(userId),
    games_enabled: Boolean(prefs.games_enabled),
    conversation_suggestions: Boolean(prefs.conversation_suggestions),
  });
}

// ── Suggestions ──
async function listSuggestions(req, res) {
  const data = await suggestionEngine.build(req.userId);
  res.json({ suggestions: data.suggestions, paused: data.paused, paused_until: data.paused_until, availability_hint: data.availability.phrase });
}

async function respondSuggestion(req, res) {
  const ok = await suggestionEngine.respond(req.userId, req.body.key, req.body.action, { days: req.body.days });
  if (!ok) throw badRequest('That suggestion could not be updated.');
  res.json({ ok: true });
}

async function pauseSuggestions(req, res) {
  const days = req.body.days;
  const until = days > 0 ? dayjs.utc().add(days, 'day').toDate() : null;
  const prefs = await users.updatePreferences(req.userId, { paused_until: until });
  res.json({ paused_until: prefs.paused_until });
}

// ── Reminders ──
async function listReminders(req, res) {
  const status = ['pending', 'done', 'dismissed', 'all'].includes(req.query.status) ? req.query.status : 'pending';
  res.json({ reminders: await reminders.list(req.userId, { status }) });
}
async function createReminder(req, res) {
  if (req.body.contact_id && !(await contactsModel.owns(req.userId, req.body.contact_id))) throw notFound('That person is not in your circle.');
  res.status(201).json({ reminder: await reminders.create(req.userId, req.body) });
}
async function updateReminder(req, res) {
  if (req.body.contact_id && !(await contactsModel.owns(req.userId, req.body.contact_id))) throw notFound('That person is not in your circle.');
  res.json({ reminder: await reminders.update(req.userId, Number(req.params.id), req.body) });
}
async function postponeReminder(req, res) {
  const r = await reminders.get(req.userId, Number(req.params.id));
  if (!r) throw notFound('That reminder was not found.');
  const base = new Date(r.reminder_date) > new Date() ? dayjs(r.reminder_date) : dayjs();
  res.json({ reminder: await reminders.update(req.userId, r.id, { reminder_date: base.add(req.body.days, 'day').toDate(), status: 'pending' }) });
}
async function deleteReminder(req, res) {
  await reminders.remove(req.userId, Number(req.params.id));
  res.json({ ok: true });
}

// ── Availability ──
async function getAvailability(req, res) {
  const prefs = await users.getPreferences(req.userId);
  res.json({ slots: await availability.list(req.userId), schedule_varies: Boolean(prefs.schedule_varies), calendars: calendar.status() });
}
async function setAvailability(req, res) {
  const slots = await availability.replace(req.userId, req.body.slots);
  if (req.body.schedule_varies !== undefined) await users.updatePreferences(req.userId, { schedule_varies: req.body.schedule_varies });
  const prefs = await users.getPreferences(req.userId);
  res.json({ slots, schedule_varies: Boolean(prefs.schedule_varies) });
}

// ── Memories ──
async function listMemories(req, res) {
  res.json({
    memories: await memories.list(req.userId, {
      contactId: req.query.contact_id ? Number(req.query.contact_id) : null,
      categoryId: req.query.category_id ? Number(req.query.category_id) : null,
      search: typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '',
    }),
  });
}

async function assertMemoryRefs(userId, body) {
  if (body.contact_id && !(await contactsModel.owns(userId, body.contact_id))) throw notFound('That person is not in your circle.');
  if (body.category_id) {
    const cat = await db.one('SELECT id FROM relationship_categories WHERE id = ? AND user_id = ?', [body.category_id, userId]);
    if (!cat) throw notFound('That group was not found.');
  }
}

async function createMemory(req, res) {
  await assertMemoryRefs(req.userId, req.body);
  const { remove_image: _ignored, ...data } = req.body;
  if (req.file) data.image_path = await saveImage(req.file, req.userId);
  res.status(201).json({ memory: await memories.create(req.userId, data) });
}

async function updateMemory(req, res) {
  const id = Number(req.params.id);
  const current = await memories.get(req.userId, id);
  if (!current) throw notFound('That memory was not found.');
  await assertMemoryRefs(req.userId, req.body);
  const { remove_image: removeImage, ...data } = req.body;
  if (req.file) data.image_path = await saveImage(req.file, req.userId);
  else if (removeImage) data.image_path = null;
  const memory = await memories.update(req.userId, id, data);
  if (data.image_path !== undefined && current.image_path && current.image_path !== data.image_path) await deleteImage(current.image_path, req.userId);
  res.json({ memory });
}

async function deleteMemory(req, res) {
  const row = await memories.remove(req.userId, Number(req.params.id));
  await deleteImage(row.image_path, req.userId);
  res.json({ ok: true });
}

// ── Insights ──
const overviewInsights = async (req, res) => res.json(await insights.overview(req.userId));

// ── Conversation starters ──
async function getStarter(req, res) {
  const q = req.validQuery;
  res.json({ starter: await starterService.getStarter(req.userId, { contactId: q.contact_id, kind: q.kind === 'any' ? null : q.kind, depth: q.depth, exclude: q.exclude }) });
}
const listSavedStarters = async (req, res) => res.json({ starters: await savedStarters.list(req.userId) });
async function saveStarter(req, res) {
  if (req.body.contact_id && !(await contactsModel.owns(req.userId, req.body.contact_id))) throw notFound('That person is not in your circle.');
  res.status(201).json({ starter: await savedStarters.create(req.userId, req.body) });
}
async function updateSavedStarter(req, res) {
  await savedStarters.update(req.userId, Number(req.params.id), { is_useful: Boolean(req.body && req.body.is_useful) });
  res.json({ ok: true });
}
async function deleteSavedStarter(req, res) {
  await savedStarters.remove(req.userId, Number(req.params.id));
  res.json({ ok: true });
}

module.exports = {
  dashboard, listSuggestions, respondSuggestion, pauseSuggestions,
  listReminders, createReminder, updateReminder, postponeReminder, deleteReminder,
  getAvailability, setAvailability, availabilitySlotsFromPresets: availabilityService.slotsFromPresets,
  listMemories, createMemory, updateMemory, deleteMemory, overviewInsights,
  getStarter, listSavedStarters, saveStarter, updateSavedStarter, deleteSavedStarter,
};
