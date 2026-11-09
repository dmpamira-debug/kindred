'use strict';
const db = require('../config/db');
const { notFound } = require('../utils/errors');

async function list(userId, { contactId, limit = 50, since } = {}) {
  const where = ['i.user_id = ?'];
  const params = [userId];
  if (contactId) { where.push('i.contact_id = ?'); params.push(contactId); }
  if (since) { where.push('i.interaction_date >= ?'); params.push(since); }
  return db.queryText(
    `SELECT i.*, c.name AS contact_name, c.profile_picture AS contact_picture, c.avatar_seed AS contact_avatar_seed
       FROM interactions i JOIN contacts c ON c.id = i.contact_id
      WHERE ${where.join(' AND ')} ORDER BY i.interaction_date DESC, i.id DESC LIMIT ?`,
    [...params, Math.min(Number(limit) || 50, 500)]
  );
}

async function create(userId, data) {
  const res = await db.query(
    `INSERT INTO interactions (user_id, contact_id, interaction_type, interaction_date, initiated_by, is_meaningful, description)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, data.contact_id, data.interaction_type, data.interaction_date, data.initiated_by, data.is_meaningful ? 1 : 0, data.description || null]
  );
  return db.one('SELECT * FROM interactions WHERE id = ?', [res.insertId]);
}

async function update(userId, id, data) {
  const row = await db.one('SELECT * FROM interactions WHERE id = ? AND user_id = ?', [id, userId]);
  if (!row) throw notFound('That record was not found.');
  const merged = { ...row, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) };
  await db.query(
    'UPDATE interactions SET interaction_type = ?, interaction_date = ?, initiated_by = ?, is_meaningful = ?, description = ? WHERE id = ? AND user_id = ?',
    [merged.interaction_type, merged.interaction_date, merged.initiated_by, merged.is_meaningful ? 1 : 0, merged.description || null, id, userId]
  );
  return db.one('SELECT * FROM interactions WHERE id = ?', [id]);
}

async function remove(userId, id) {
  const res = await db.query('DELETE FROM interactions WHERE id = ? AND user_id = ?', [id, userId]);
  if (!res.affectedRows) throw notFound('That record was not found.');
}

module.exports = { list, create, update, remove };
