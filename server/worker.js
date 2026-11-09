'use strict';
/** Run background reminders on their own (set SCHEDULER_ENABLED=false on web servers when using this). */
require('./config/env');
const scheduler = require('./services/scheduler');
const db = require('./config/db');

scheduler.start({ keepAlive: true });
console.log('[worker] started');

const shutdown = () => {
  scheduler.stop();
  db.close().finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
