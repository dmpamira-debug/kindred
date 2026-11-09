'use strict';
/** A small express-session store backed by the app's own MySQL pool (table: http_sessions). */
const session = require('express-session');
const db = require('./db');

class MySQLSessionStore extends session.Store {
  constructor({ ttlMs = 1000 * 60 * 60 * 24 * 30 } = {}) {
    super();
    this.ttlMs = ttlMs;
  }

  expiry(sess) {
    const ms = sess?.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + this.ttlMs;
    return new Date(ms);
  }

  get(sid, cb) {
    db.one('SELECT data FROM http_sessions WHERE sid = ? AND expires_at > UTC_TIMESTAMP()', [sid])
      .then((row) => cb(null, row ? JSON.parse(row.data) : null))
      .catch(cb);
  }

  set(sid, sess, cb = () => {}) {
    db.query(
      `INSERT INTO http_sessions (sid, user_id, data, expires_at) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), data = VALUES(data), expires_at = VALUES(expires_at)`,
      [sid, sess.userId || null, JSON.stringify(sess), this.expiry(sess)]
    ).then(() => cb(null)).catch(cb);
  }

  touch(sid, sess, cb = () => {}) {
    db.query('UPDATE http_sessions SET expires_at = ? WHERE sid = ?', [this.expiry(sess), sid])
      .then(() => cb(null)).catch(cb);
  }

  destroy(sid, cb = () => {}) {
    db.query('DELETE FROM http_sessions WHERE sid = ?', [sid]).then(() => cb(null)).catch(cb);
  }

  static async destroyAllForUser(userId, exceptSid = null) {
    await db.query('DELETE FROM http_sessions WHERE user_id = ? AND sid <> ?', [userId, exceptSid || '']);
  }

  static async purgeExpired() {
    await db.query('DELETE FROM http_sessions WHERE expires_at <= UTC_TIMESTAMP()');
  }
}

module.exports = MySQLSessionStore;
