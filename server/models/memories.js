'use strict';
const db = require('../config/db');
const { notFound } = require('../utils/errors');

async function list(userId, { contactId, categoryId, search, limit = 100 } = {}) {
  const where = ['m.user_id = ?'];
  const params = [userId];
  if (contactId) { where.push('m.contact_id = ?'); params.push(contactId); }
  if (categoryId) { where.push('m.category_id = ?'); params.push(categoryId); }
  if (search) {
    where.push('(m.title LIKE ? OR m.description LIKE ?)');
    const like = `%${search.replace(/[%_\\]/g, '\\$&')}%`;
    params.push(like, like);
  }
  return db.queryText(
    `SELECT m.*, c.name AS contact_name, c.profile_picture AS contact_picture, c.avatar_seed AS contact_avatar_seed, rc.name AS category_name
       FROM memories m LEFT JOIN contacts c ON c.id = m.contact_id
       LEFT JOIN relationship_categories rc ON rc.id = m.category_id
      WHERE ${where.join(' AND ')} ORDER BY m.memory_date DESC, m.id DESC LIMIT ?`,
    [...params, Math.min(Number(limit) || 100, 500)]
  );
}

const get = (userId, id) => db.one(
  `SELECT m.*, c.name AS contact_name FROM memories m LEFT JOIN contacts c ON c.id = m.contact_id
    WHERE m.id = ? AND m.user_id = ?`, [id, userId]
);

const FIELDS = ['contact_id', 'category_id', 'memory_type', 'title', 'description', 'notes', 'memory_date', 'follow_up_date', 'follow_up_done', 'image_path'];

async function create(userId, data) {
  const keys = FIELDS.filter((k) => data[k] !== undefined);
  const res = await db.query(
    `INSERT INTO memories (user_id, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`,
    [userId, ...keys.map((k) => data[k])]
  );
  return get(userId, res.insertId);
}

async function update(userId, id, data) {
  if (!(await get(userId, id))) throw notFound('That memory was not found.');
  const keys = FIELDS.filter((k) => data[k] !== undefined);
  if (keys.length) {
    await db.query(`UPDATE memories SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND user_id = ?`, [...keys.map((k) => data[k]), id, userId]);
  }
  return get(userId, id);
}

async function remove(userId, id) {
  const row = await get(userId, id);
  if (!row) throw notFound('That memory was not found.');
  await db.query('DELETE FROM memories WHERE id = ? AND user_id = ?', [id, userId]);
  return row;
}

module.exports = { list, get, create, update, remove };
