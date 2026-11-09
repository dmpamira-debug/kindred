'use strict';
const db = require('../config/db');
const { notFound, badRequest } = require('../utils/errors');

const list = (userId, { contactId } = {}) => db.query(
  `SELECT d.*, c.name AS contact_name, c.profile_picture AS contact_picture, c.avatar_seed AS contact_avatar_seed, c.birthday_has_year
     FROM important_dates d LEFT JOIN contacts c ON c.id = d.contact_id
    WHERE d.user_id = ? AND (c.id IS NULL OR c.is_archived = 0) ${contactId ? 'AND d.contact_id = ?' : ''}
    ORDER BY d.event_date`,
  contactId ? [userId, contactId] : [userId]
);

const get = (userId, id) => db.one('SELECT * FROM important_dates WHERE id = ? AND user_id = ?', [id, userId]);

async function create(userId, data) {
  const res = await db.query(
    `INSERT INTO important_dates (user_id, contact_id, title, date_type, event_date, recurring, reminder_enabled, reminder_days_before)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, data.contact_id || null, data.title, data.date_type, data.event_date, data.recurring ? 1 : 0, data.reminder_enabled ? 1 : 0, data.reminder_days_before]
  );
  return get(userId, res.insertId);
}

async function update(userId, id, data) {
  const row = await get(userId, id);
  if (!row) throw notFound('That date was not found.');
  if (row.date_type === 'birthday' && (data.event_date || data.date_type)) {
    throw badRequest("Birthdays are edited from the person's profile.");
  }
  const m = { ...row, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) };
  await db.query(
    'UPDATE important_dates SET contact_id = ?, title = ?, date_type = ?, event_date = ?, recurring = ?, reminder_enabled = ?, reminder_days_before = ? WHERE id = ? AND user_id = ?',
    [m.contact_id || null, m.title, m.date_type, m.event_date, m.recurring ? 1 : 0, m.reminder_enabled ? 1 : 0, m.reminder_days_before, id, userId]
  );
  return get(userId, id);
}

async function remove(userId, id) {
  const row = await get(userId, id);
  if (!row) throw notFound('That date was not found.');
  if (row.date_type === 'birthday' && row.contact_id) {
    // Removing a birthday date also clears it from the person so it doesn't come back.
    await db.query('UPDATE contacts SET birthday = NULL WHERE id = ? AND user_id = ?', [row.contact_id, userId]);
  }
  await db.query('DELETE FROM important_dates WHERE id = ? AND user_id = ?', [id, userId]);
}

module.exports = { list, get, create, update, remove };
