'use strict';
const db = require('../config/db');
const categories = require('./categories');
const { notFound } = require('../utils/errors');

const SUMMARY_SELECT = `
  SELECT c.id, c.name, c.profile_picture, c.avatar_seed, c.phone, c.email, c.birthday, c.birthday_has_year,
         c.preferred_contact_method, c.preferred_contact_frequency, c.is_priority, c.is_archived,
         c.notes, c.interests, c.conversation_topics, c.created_at, c.updated_at,
         (SELECT MAX(i.interaction_date) FROM interactions i WHERE i.contact_id = c.id) AS last_interaction_at,
         (SELECT MAX(i.interaction_date) FROM interactions i WHERE i.contact_id = c.id AND i.interaction_type = 'in_person') AS last_met_at,
         (SELECT MIN(rc.default_frequency_days) FROM contact_category_assignments a
            JOIN relationship_categories rc ON rc.id = a.category_id WHERE a.contact_id = c.id) AS category_frequency
    FROM contacts c`;

async function attachCategories(userId, contacts) {
  if (!contacts.length) return contacts;
  const rows = await db.queryText(
    `SELECT a.contact_id, rc.id, rc.name, rc.kind FROM contact_category_assignments a
       JOIN relationship_categories rc ON rc.id = a.category_id
      WHERE rc.user_id = ? AND a.contact_id IN (?) ORDER BY rc.sort_order, rc.name`,
    [userId, contacts.map((c) => c.id)]
  );
  const byContact = new Map();
  for (const r of rows) {
    if (!byContact.has(r.contact_id)) byContact.set(r.contact_id, []);
    byContact.get(r.contact_id).push({ id: r.id, name: r.name, kind: r.kind });
  }
  for (const c of contacts) {
    c.categories = byContact.get(c.id) || [];
    c.effective_frequency = c.preferred_contact_frequency || c.category_frequency || 30;
  }
  return contacts;
}

async function list(userId, { categoryId, search, archived = false } = {}) {
  const where = ['c.user_id = ?', 'c.is_archived = ?'];
  const params = [userId, archived ? 1 : 0];
  if (categoryId) {
    where.push('EXISTS (SELECT 1 FROM contact_category_assignments a WHERE a.contact_id = c.id AND a.category_id = ?)');
    params.push(categoryId);
  }
  if (search) {
    where.push('(c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)');
    const like = `%${search.replace(/[%_\\]/g, '\\$&')}%`;
    params.push(like, like, like);
  }
  const rows = await db.query(`${SUMMARY_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.is_priority DESC, c.name`, params);
  return attachCategories(userId, rows);
}

async function get(userId, id) {
  const rows = await db.query(`${SUMMARY_SELECT} WHERE c.user_id = ? AND c.id = ?`, [userId, id]);
  if (!rows.length) return null;
  const [contact] = await attachCategories(userId, rows);
  return contact;
}

async function mustGet(userId, id) {
  const c = await get(userId, id);
  if (!c) throw notFound('That person is not in your circle.');
  return c;
}

/** Checks ownership without loading everything. */
async function owns(userId, id) {
  if (!id) return false;
  return !!(await db.one('SELECT id FROM contacts WHERE id = ? AND user_id = ?', [id, userId]));
}

const FIELDS = ['name', 'phone', 'email', 'birthday', 'birthday_has_year', 'preferred_contact_method',
  'preferred_contact_frequency', 'is_priority', 'notes', 'interests', 'conversation_topics', 'profile_picture', 'avatar_seed', 'is_archived'];

async function syncBirthday(tx, userId, contactId, name, birthday, hasYear) {
  const existing = (await tx.query(
    "SELECT id FROM important_dates WHERE contact_id = ? AND user_id = ? AND date_type = 'birthday' LIMIT 1", [contactId, userId]
  ))[0];
  if (!birthday) {
    if (existing) await tx.query('DELETE FROM important_dates WHERE id = ?', [existing.id]);
    return;
  }
  const title = `${name}'s birthday`;
  if (existing) {
    await tx.query('UPDATE important_dates SET title = ?, event_date = ?, recurring = 1 WHERE id = ?', [title, birthday, existing.id]);
  } else {
    await tx.query(
      "INSERT INTO important_dates (user_id, contact_id, title, date_type, event_date, recurring, reminder_enabled, reminder_days_before) VALUES (?, ?, ?, 'birthday', ?, 1, 1, 3)",
      [userId, contactId, title, birthday]
    );
  }
  void hasYear;
}

async function setCategories(tx, contactId, categoryIds) {
  await tx.query('DELETE FROM contact_category_assignments WHERE contact_id = ?', [contactId]);
  for (const catId of categoryIds) {
    await tx.query('INSERT INTO contact_category_assignments (contact_id, category_id) VALUES (?, ?)', [contactId, catId]);
  }
}

async function create(userId, data) {
  const catIds = await categories.ownedIds(userId, data.category_ids || []);
  const id = await db.transaction(async (tx) => {
    const keys = FIELDS.filter((k) => data[k] !== undefined);
    const res = await tx.query(
      `INSERT INTO contacts (user_id, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`,
      [userId, ...keys.map((k) => data[k])]
    );
    await setCategories(tx, res.insertId, catIds);
    await syncBirthday(tx, userId, res.insertId, data.name, data.birthday || null, data.birthday_has_year);
    return res.insertId;
  });
  return get(userId, id);
}

async function update(userId, id, data) {
  const current = await mustGet(userId, id);
  await db.transaction(async (tx) => {
    const keys = FIELDS.filter((k) => data[k] !== undefined);
    if (keys.length) {
      await tx.query(
        `UPDATE contacts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND user_id = ?`,
        [...keys.map((k) => data[k]), id, userId]
      );
    }
    if (data.category_ids !== undefined) {
      await setCategories(tx, id, await categories.ownedIds(userId, data.category_ids));
    }
    if (data.birthday !== undefined || data.name !== undefined) {
      const birthday = data.birthday !== undefined ? data.birthday : current.birthday;
      await syncBirthday(tx, userId, id, data.name ?? current.name, birthday, data.birthday_has_year ?? current.birthday_has_year);
    }
  });
  return get(userId, id);
}

async function remove(userId, id) {
  const c = await mustGet(userId, id);
  await db.query('DELETE FROM contacts WHERE id = ? AND user_id = ?', [id, userId]);
  return c;
}

module.exports = { list, get, mustGet, owns, create, update, remove };
