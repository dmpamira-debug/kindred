'use strict';
const config = require('./config/env');
const db = require('./config/db');
const { createApp } = require('./app');
const scheduler = require('./services/scheduler');

async function main() {
  try {
    await db.ping();
  } catch (err) {
    console.error(`\n[startup] Could not connect to MySQL at ${config.db.host}:${config.db.port} (${err.code || err.message}).`);
    console.error('[startup] Start MySQL (e.g. in the XAMPP control panel), check .env, then run `npm run db:migrate`.');
    console.error('[startup] The server will start anyway and recover automatically once the database is reachable.\n');
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Kindred is listening on port ${server.address().port} (${config.env}) — open ${config.appUrl}`);
  });
  if (config.schedulerEnabled) scheduler.start();

  const shutdown = () => {
    console.log('Shutting down...');
    scheduler.stop();
    server.close(() => db.close().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
