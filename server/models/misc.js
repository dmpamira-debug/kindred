'use strict';
/** Small data-access helpers: availability, suggestion feedback, notifications, saved starters. */
const db = require('../config/db');
const { notFound } = require('../utils/errors');

const availability = {
  list: (userId) => db.query(
    `SELECT id, day_of_week, TIME_FORMAT(start_time, '%H:%i') AS start_time, TIME_FORMAT(end_time, '%H:%i') AS end_time, is_available
       FROM availability WHERE user_id = ? ORDER BY day_of_week, start_time`,
    [userId]
  ),
  async replace(userId, slots) {
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM availability WHERE user_id = ?', [userId]);
      for (const s of slots) {
        await tx.query(
          'INSERT INTO availability (user_id, day_of_week, start_time, end_time, is_available) VALUES (?, ?, ?, ?, ?)',
          [userId, s.day_of_week, s.start_time, s.end_time, s.is_available === false ? 0 : 1]
        );
      }
    });
    return availability.list(userId);
  },
};

const feedback = {
  async activeKeys(userId) {
    const rows = await db.query('SELECT suggestion_key FROM suggestion_feedback WHERE user_id = ? AND hidden_until > UTC_TIMESTAMP()', [userId]);
    return new Set(rows.map((r) => r.suggestion_key));
  },
  set: (userId, key, action, hiddenUntil) => db.query(
    `INSERT INTO suggestion_feedback (user_id, suggestion_key, action, hidden_until) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE action = VALUES(action), hidden_until = VALUES(hidden_until), created_at = CURRENT_TIMESTAMP`,
    [userId, key, action, hiddenUntil]
  ),
};

const notifications = {
  list: (userId, { unreadOnly = false, limit = 30 } = {}) => db.queryText(
    `SELECT id, title, message, notification_type, link, is_read, created_at FROM notifications
      WHERE user_id = ? ${unreadOnly ? 'AND is_read = 0' : ''} ORDER BY created_at DESC, id DESC LIMIT ?`,
    [userId, Math.min(limit, 100)]
  ),
  async unreadCount(userId) {
    const [{ n }] = await db.query('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', [userId]);
    return n;
  },
  /** Inserts once per dedupe key. Returns true if a new notification was created. */
  async create(userId, { title, message, type, link = null, dedupeKey = null }) {
    const res = await db.query(
      'INSERT IGNORE INTO notifications (user_id, title, message, notification_type, link, dedupe_key) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, title.slice(0, 150), message.slice(0, 500), type, link, dedupeKey]
    );
    return res.affectedRows > 0;
  },
  markRead: (userId, id) => db.query('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [id, userId]),
  markAllRead: (userId) => db.query('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [userId]),
  async countToday(userId, type) {
    const [{ n }] = await db.query(
      'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND notification_type = ? AND created_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY',
      [userId, type]
    );
    return n;
  },
  purgeOld: () => db.query('DELETE FROM notifications WHERE is_read = 1 AND created_at < UTC_TIMESTAMP() - INTERVAL 90 DAY'),
};

const savedStarters = {
  list: (userId) => db.query(
    `SELECT s.*, c.name AS contact_name FROM saved_starters s LEFT JOIN contacts c ON c.id = s.contact_id
      WHERE s.user_id = ? ORDER BY s.is_useful DESC, s.created_at DESC LIMIT 200`, [userId]
  ),
  async create(userId, { text, contact_id, is_useful }) {
    const res = await db.query(
      'INSERT INTO saved_starters (user_id, contact_id, text, is_useful) VALUES (?, ?, ?, ?)',
      [userId, contact_id || null, text, is_useful ? 1 : 0]
    );
    return db.one('SELECT * FROM saved_starters WHERE id = ?', [res.insertId]);
  },
  async update(userId, id, { is_useful }) {
    const res = await db.query('UPDATE saved_starters SET is_useful = ? WHERE id = ? AND user_id = ?', [is_useful ? 1 : 0, id, userId]);
    if (!res.affectedRows) throw notFound();
  },
  async remove(userId, id) {
    const res = await db.query('DELETE FROM saved_starters WHERE id = ? AND user_id = ?', [id, userId]);
    if (!res.affectedRows) throw notFound();
  },
};

module.exports = { availability, feedback, notifications, savedStarters };
