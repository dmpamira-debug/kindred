'use strict';
const db = require('../config/db');
const { conflict, notFound, badRequest } = require('../utils/errors');

async function list(userId) {
  return db.query(
    `SELECT rc.id, rc.name, rc.kind, rc.default_frequency_days, rc.is_default, rc.sort_order,
            (SELECT COUNT(*) FROM contact_category_assignments a JOIN contacts c ON c.id = a.contact_id
              WHERE a.category_id = rc.id AND c.is_archived = 0) AS member_count
       FROM relationship_categories rc WHERE rc.user_id = ? ORDER BY rc.sort_order, rc.name`,
    [userId]
  );
}

const get = (userId, id) => db.one('SELECT * FROM relationship_categories WHERE id = ? AND user_id = ?', [id, userId]);

async function create(userId, { name, kind = 'other', default_frequency_days = 30 }) {
  try {
    const res = await db.query(
      'INSERT INTO relationship_categories (user_id, name, kind, default_frequency_days, is_default, sort_order) VALUES (?, ?, ?, ?, 0, 100)',
      [userId, name, kind, default_frequency_days]
    );
    return get(userId, res.insertId);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('You already have a group with that name.');
    throw err;
  }
}

async function update(userId, id, { name, kind, default_frequency_days }) {
  const cat = await get(userId, id);
  if (!cat) throw notFound('Group not found.');
  try {
    await db.query(
      'UPDATE relationship_categories SET name = ?, kind = ?, default_frequency_days = ? WHERE id = ? AND user_id = ?',
      [name ?? cat.name, kind ?? cat.kind, default_frequency_days ?? cat.default_frequency_days, id, userId]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('You already have a group with that name.');
    throw err;
  }
  return get(userId, id);
}

async function remove(userId, id) {
  const cat = await get(userId, id);
  if (!cat) throw notFound('Group not found.');
  const [{ n }] = await db.query('SELECT COUNT(*) AS n FROM relationship_categories WHERE user_id = ?', [userId]);
  if (n <= 1) throw badRequest('You need at least one group.');
  await db.query('DELETE FROM relationship_categories WHERE id = ? AND user_id = ?', [id, userId]);
}

/** Keep only category ids that belong to this user. */
async function ownedIds(userId, ids) {
  if (!ids || !ids.length) return [];
  const rows = await db.queryText('SELECT id FROM relationship_categories WHERE user_id = ? AND id IN (?)', [userId, ids]);
  return rows.map((r) => r.id);
}

module.exports = { list, get, create, update, remove, ownedIds };
