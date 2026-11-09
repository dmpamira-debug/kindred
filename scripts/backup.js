'use strict';
/** Dumps the database to backups/<name>-<timestamp>.sql using mysqldump (bundled with XAMPP and MySQL). */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const config = require('../server/config/env');

const dir = path.join(__dirname, '..', 'backups');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `${config.db.database}-${new Date().toISOString().replace(/[:.]/g, '-')}.sql`);
const bin = process.env.MYSQLDUMP_PATH || 'mysqldump';
const args = ['-h', config.db.host, '-P', String(config.db.port), '-u', config.db.user,
  '--single-transaction', '--routines', '--default-character-set=utf8mb4', config.db.database];
const out = fs.createWriteStream(file);
const child = spawn(bin, args, { env: { ...process.env, MYSQL_PWD: config.db.password } });
child.stdout.pipe(out);
child.stderr.on('data', (d) => process.stderr.write(d));
child.on('error', () => {
  console.error(`Could not run "${bin}". Add MySQL's bin folder to PATH or set MYSQLDUMP_PATH (XAMPP: C:\\xampp\\mysql\\bin\\mysqldump.exe).`);
  process.exit(1);
});
child.on('close', (code) => {
  if (code === 0) console.log(`Backup written to ${file}`);
  else { fs.rmSync(file, { force: true }); process.exit(code); }
});
