'use strict';
const db = require('../config/db');
const { notFound } = require('../utils/errors');

async function list(userId, { status = 'pending', contactId } = {}) {
  const where = ['r.user_id = ?'];
  const params = [userId];
  if (status !== 'all') { where.push('r.status = ?'); params.push(status); }
  if (contactId) { where.push('r.contact_id = ?'); params.push(contactId); }
  return db.query(
    `SELECT r.*, c.name AS contact_name, c.profile_picture AS contact_picture, c.avatar_seed AS contact_avatar_seed, c.phone AS contact_phone, c.email AS contact_email
       FROM reminders r LEFT JOIN contacts c ON c.id = r.contact_id
      WHERE ${where.join(' AND ')} ORDER BY ${status === 'pending' ? 'r.reminder_date ASC' : 'r.reminder_date DESC'} LIMIT 200`,
    params
  );
}

const get = (userId, id) => db.one(
  `SELECT r.*, c.name AS contact_name FROM reminders r LEFT JOIN contacts c ON c.id = r.contact_id
    WHERE r.id = ? AND r.user_id = ?`, [id, userId]
);

async function create(userId, data) {
  const res = await db.query(
    'INSERT INTO reminders (user_id, contact_id, title, reminder_date, reminder_type) VALUES (?, ?, ?, ?, ?)',
    [userId, data.contact_id || null, data.title, data.reminder_date, data.reminder_type]
  );
  return get(userId, res.insertId);
}

async function update(userId, id, data) {
  const row = await get(userId, id);
  if (!row) throw notFound('That reminder was not found.');
  const m = { ...row, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) };
  const rescheduled = data.reminder_date !== undefined;
  await db.query(
    `UPDATE reminders SET contact_id = ?, title = ?, reminder_date = ?, reminder_type = ?, status = ?,
        completed_at = ?, notified_at = ${rescheduled ? 'NULL' : 'notified_at'} WHERE id = ? AND user_id = ?`,
    [m.contact_id || null, m.title, m.reminder_date, m.reminder_type, m.status, m.status === 'done' ? new Date() : null, id, userId]
  );
  return get(userId, id);
}

async function remove(userId, id) {
  const res = await db.query('DELETE FROM reminders WHERE id = ? AND user_id = ?', [id, userId]);
  if (!res.affectedRows) throw notFound('That reminder was not found.');
}

module.exports = { list, get, create, update, remove };
