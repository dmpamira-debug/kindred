'use strict';
/**
 * Migration runner.
 *   node server/database/migrate.js           -> create database if needed, apply pending migrations, seed app content
 *   node server/database/migrate.js --reset   -> DROP the database and rebuild it (development only)
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../config/env');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function splitStatements(sql) {
  // Strip line comments, then split on semicolons that end a line.
  const cleaned = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return cleaned
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function assertSafeDbName(name) {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`Unsafe database name: ${name}`);
}

async function migrate({ reset = false, log = console.log } = {}) {
  const { database, ...server } = config.db;
  assertSafeDbName(database);

  const admin = await mysql.createConnection({ ...server, multipleStatements: false });
  try {
    if (reset) {
      if (config.isProd) throw new Error('Refusing to reset the database in production.');
      log(`Dropping database ${database}...`);
      await admin.query(`DROP DATABASE IF EXISTS \`${database}\``);
    }
    await admin.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await admin.end();
  }

  const conn = await mysql.createConnection({ ...config.db, timezone: 'Z' });
  try {
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(100) PRIMARY KEY,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`);
    const [doneRows] = await conn.query('SELECT version FROM schema_migrations');
    const done = new Set(doneRows.map((r) => r.version));

    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    let applied = 0;
    for (const file of files) {
      if (done.has(file)) continue;
      log(`Applying ${file}...`);
      const statements = splitStatements(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
      // MySQL DDL auto-commits, so each migration should be written to be re-runnable or small.
      for (const stmt of statements) await conn.query(stmt);
      await conn.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
      applied += 1;
    }
    log(applied ? `Applied ${applied} migration(s).` : 'Database schema is up to date.');
  } finally {
    await conn.end();
  }

  // Application content (games, questions, conversation starters) is idempotent and always synced.
  const { seedContent } = require('./seeds/content');
  const counts = await seedContent();
  log(`Content ready: ${counts.games} games, ${counts.questions} questions, ${counts.starters} conversation starters.`);
}

module.exports = { migrate, splitStatements };

if (require.main === module) {
  const reset = process.argv.includes('--reset');
  migrate({ reset })
    .then(() => require('../config/db').close())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('\nMigration failed:', err.code || '', err.message);
      if (err.code === 'ECONNREFUSED') console.error('Is MySQL running? Check DB_HOST / DB_PORT in .env (XAMPP: start MySQL in the control panel).');
      if (err.code === 'ER_ACCESS_DENIED_ERROR') console.error('Check DB_USER / DB_PASSWORD in .env.');
      process.exit(1);
    });
}
