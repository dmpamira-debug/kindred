'use strict';
/** Profile, preferences, onboarding, notifications, data export and account deletion. */
const fs = require('fs/promises');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const config = require('../config/env');
const users = require('../models/users');
const categories = require('../models/categories');
const contactsModel = require('../models/contacts');
const { availability, notifications } = require('../models/misc');
const availabilityService = require('../services/availabilityService');
const MySQLSessionStore = require('../config/sessionStore');
const { saveImage, deleteImage } = require('../middleware/upload');
const { unauthorized, conflict, badRequest } = require('../utils/errors');
const { ROUNDS } = require('./authController');

async function getAccount(req, res) {
  res.json({ user: await users.findById(req.userId), preferences: await users.getPreferences(req.userId) });
}

async function updateProfile(req, res) {
  if (req.body.email) {
    const other = await users.findByEmail(req.body.email);
    if (other && other.id !== req.userId) throw conflict('Another account already uses that email.');
  }
  await users.update(req.userId, req.body);
  res.json({ user: await users.findById(req.userId) });
}

async function uploadAvatar(req, res) {
  if (!req.file) throw badRequest('Please choose a photo.');
  const current = await users.findById(req.userId);
  const p = await saveImage(req.file, req.userId);
  await users.update(req.userId, { profile_picture: p });
  await deleteImage(current.profile_picture, req.userId);
  res.json({ user: await users.findById(req.userId) });
}

async function removeAvatar(req, res) {
  const current = await users.findById(req.userId);
  await users.update(req.userId, { profile_picture: null });
  await deleteImage(current.profile_picture, req.userId);
  res.json({ user: await users.findById(req.userId) });
}

async function changePassword(req, res) {
  const user = await users.findWithHash(req.userId);
  if (!(await bcrypt.compare(req.body.current_password, user.password_hash))) throw unauthorized('Your current password is not correct.');
  await users.update(req.userId, { password_hash: await bcrypt.hash(req.body.new_password, ROUNDS) });
  await MySQLSessionStore.destroyAllForUser(req.userId, req.sessionID); // sign out other devices
  res.json({ ok: true });
}

async function updatePreferences(req, res) {
  res.json({ preferences: await users.updatePreferences(req.userId, req.body) });
}

/** Saves the short onboarding flow: groups, a few people, availability and preferences. */
async function completeOnboarding(req, res) {
  const { availability: avail, preferences, people } = req.body;
  const userId = req.userId;
  const cats = await categories.list(userId);
  const byKind = new Map(cats.map((c) => [c.kind, c]));
  for (const p of people) {
    const cat = byKind.get(p.kind) || byKind.get('other');
    await contactsModel.create(userId, { name: p.name, category_ids: cat ? [cat.id] : [] });
  }
  if (avail.length) {
    const varies = avail.includes('varies');
    await availability.replace(userId, varies ? [] : availabilityService.slotsFromPresets(avail));
    await users.updatePreferences(userId, { schedule_varies: varies });
  }
  await users.updatePreferences(userId, preferences);
  await users.update(userId, { onboarding_completed: 1 });
  res.json({ ok: true, user: await users.findById(userId) });
}

// ── Notifications ──
async function listNotifications(req, res) {
  res.json({ notifications: await notifications.list(req.userId, { limit: 30 }), unread: await notifications.unreadCount(req.userId) });
}
async function readNotification(req, res) {
  await notifications.markRead(req.userId, Number(req.params.id));
  res.json({ ok: true });
}
async function readAllNotifications(req, res) {
  await notifications.markAllRead(req.userId);
  res.json({ ok: true });
}

/** Everything we store about the user, as JSON (data portability). */
async function exportData(req, res) {
  const id = req.userId;
  const tables = {
    preferences: 'SELECT * FROM user_preferences WHERE user_id = ?',
    groups: 'SELECT id, name, kind, default_frequency_days FROM relationship_categories WHERE user_id = ?',
    people: 'SELECT * FROM contacts WHERE user_id = ?',
    group_assignments: 'SELECT a.contact_id, a.category_id FROM contact_category_assignments a JOIN contacts c ON c.id = a.contact_id WHERE c.user_id = ?',
    interactions: 'SELECT * FROM interactions WHERE user_id = ?',
    important_dates: 'SELECT * FROM important_dates WHERE user_id = ?',
    memories: 'SELECT * FROM memories WHERE user_id = ?',
    reminders: 'SELECT * FROM reminders WHERE user_id = ?',
    availability: 'SELECT * FROM availability WHERE user_id = ?',
    saved_starters: 'SELECT * FROM saved_starters WHERE user_id = ?',
    custom_questions: 'SELECT id, game_id, question_text, answer_options, correct_answer FROM questions WHERE owner_user_id = ?',
    game_history: 'SELECT * FROM game_plays WHERE user_id = ?',
  };
  const out = { exported_at: new Date().toISOString(), account: await users.findById(id) };
  for (const [key, sql] of Object.entries(tables)) out[key] = await db.query(sql, [id]);
  res.setHeader('Content-Disposition', 'attachment; filename="my-kindred-data.json"');
  res.json(out);
}

async function deleteAccount(req, res, next) {
  const user = await users.findWithHash(req.userId);
  if (!(await bcrypt.compare(req.body.password, user.password_hash))) throw unauthorized('That password is not correct.');
  await users.remove(req.userId); // cascades to all of the user's data
  await MySQLSessionStore.destroyAllForUser(req.userId);
  await fs.rm(path.join(config.uploadDir, String(req.userId)), { recursive: true, force: true });
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('kindred.sid');
    res.json({ ok: true });
  });
}

module.exports = {
  getAccount, updateProfile, uploadAvatar, removeAvatar, changePassword, updatePreferences, completeOnboarding,
  listNotifications, readNotification, readAllNotifications, exportData, deleteAccount,
};
