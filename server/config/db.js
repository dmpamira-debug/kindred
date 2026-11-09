'use strict';
const mysql = require('mysql2/promise');
const config = require('./env');

let pool;

function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      ...config.db,
      waitForConnections: true,
      queueLimit: 0,
      timezone: 'Z', // all DATETIMEs are stored and read as UTC
      dateStrings: ['DATE'], // keep calendar dates as 'YYYY-MM-DD' strings (no timezone shifting)
      charset: 'utf8mb4',
      enableKeepAlive: true,
    });
  }
  return pool;
}

/** Run a parameterized query and return rows (SELECT) or the result header (INSERT/UPDATE/DELETE). */
async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

/** Same as query but uses the text protocol (needed for IN (?) array expansion and LIMIT with placeholders). */
async function queryText(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function transaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const tx = {
      query: async (sql, params = []) => (await conn.execute(sql, params))[0],
      queryText: async (sql, params = []) => (await conn.query(sql, params))[0],
    };
    const result = await fn(tx);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function ping() {
  await query('SELECT 1');
  return true;
}

async function close() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

/** JSON columns come back as objects on MySQL 8 and as strings on MariaDB; normalise both. */
function parseJson(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

module.exports = { getPool, query, queryText, one, transaction, ping, close, parseJson };
