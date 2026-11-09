'use strict';
const db = require('../config/db');

const DEFAULT_CATEGORIES = [
  { name: 'Family', kind: 'family', default_frequency_days: 7, sort_order: 10 },
  { name: 'Friends', kind: 'friends', default_frequency_days: 14, sort_order: 20 },
  { name: 'Partner', kind: 'couples', default_frequency_days: 3, sort_order: 30 },
  { name: 'Colleagues', kind: 'colleagues', default_frequency_days: 30, sort_order: 40 },
  { name: 'Church friends', kind: 'faith', default_frequency_days: 14, sort_order: 50 },
  { name: 'Other', kind: 'other', default_frequency_days: 60, sort_order: 60 },
];

const PUBLIC_FIELDS = 'id, name, email, profile_picture, avatar_seed, timezone, onboarding_completed, created_at';

async function create({ name, email, passwordHash, timezone }) {
  return db.transaction(async (tx) => {
    const res = await tx.query(
      'INSERT INTO users (name, email, password_hash, timezone) VALUES (?, ?, ?, ?)',
      [name, email, passwordHash, timezone]
    );
    const userId = res.insertId;
    await tx.query('INSERT INTO user_preferences (user_id) VALUES (?)', [userId]);
    for (const c of DEFAULT_CATEGORIES) {
      await tx.query(
        'INSERT INTO relationship_categories (user_id, name, kind, default_frequency_days, is_default, sort_order) VALUES (?, ?, ?, ?, 1, ?)',
        [userId, c.name, c.kind, c.default_frequency_days, c.sort_order]
      );
    }
    return userId;
  });
}

const findByEmail = (email) => db.one('SELECT * FROM users WHERE email = ?', [email]);
const findById = (id) => db.one(`SELECT ${PUBLIC_FIELDS} FROM users WHERE id = ?`, [id]);
const findWithHash = (id) => db.one('SELECT * FROM users WHERE id = ?', [id]);

async function update(id, fields) {
  const allowed = ['name', 'email', 'profile_picture', 'avatar_seed', 'timezone', 'onboarding_completed', 'password_hash'];
  const keys = Object.keys(fields).filter((k) => allowed.includes(k) && fields[k] !== undefined);
  if (!keys.length) return;
  await db.query(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => fields[k]), id]);
}

const remove = (id) => db.query('DELETE FROM users WHERE id = ?', [id]);

const PREF_FIELDS = [
  'gentle_reminders', 'birthday_reminders', 'conversation_suggestions', 'games_enabled', 'notifications_enabled',
  'notify_reconnect', 'notify_dates', 'notify_reminders', 'notify_followups', 'notify_games', 'quiet_start', 'quiet_end',
  'paused_until', 'max_daily_suggestions', 'schedule_varies', 'large_text', 'ai_consent',
];

async function getPreferences(userId) {
  let prefs = await db.one('SELECT * FROM user_preferences WHERE user_id = ?', [userId]);
  if (!prefs) {
    await db.query('INSERT IGNORE INTO user_preferences (user_id) VALUES (?)', [userId]);
    prefs = await db.one('SELECT * FROM user_preferences WHERE user_id = ?', [userId]);
  }
  return prefs;
}

async function updatePreferences(userId, fields) {
  const keys = Object.keys(fields).filter((k) => PREF_FIELDS.includes(k) && fields[k] !== undefined);
  if (!keys.length) return getPreferences(userId);
  await db.query(
    `UPDATE user_preferences SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE user_id = ?`,
    [...keys.map((k) => (typeof fields[k] === 'boolean' ? Number(fields[k]) : fields[k])), userId]
  );
  return getPreferences(userId);
}

module.exports = { DEFAULT_CATEGORIES, create, findByEmail, findById, findWithHash, update, remove, getPreferences, updatePreferences };
