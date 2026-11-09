'use strict';
/**
 * Background jobs. Runs inside the web server by default (SCHEDULER_ENABLED=true), or as a separate process with
 * `npm run worker`. If you run several web servers, enable the scheduler in only one process.
 *
 * Built on a plain timer instead of a cron library: it checks once a minute whether each job is due, based on
 * when the job last ran. When the computer sleeps (laptops, Windows/XAMPP) or the process is paused, the next
 * check simply runs anything that is overdue — once — instead of logging "missed execution" warnings.
 * Jobs never overlap: a job that is still running is skipped until it finishes.
 */
const db = require('../config/db');
const notificationService = require('./notificationService');
const { notifications } = require('../models/misc');
const MySQLSessionStore = require('../config/sessionStore');

const MINUTE = 60 * 1000;
const CHECK_EVERY_MS = MINUTE;

async function notificationsTick() {
  const n = await notificationService.runAll();
  if (n) console.log(`[scheduler] created ${n} notification(s)`);
}

async function cleanupTick() {
  await db.query("UPDATE game_sessions SET status = 'finished' WHERE status <> 'finished' AND expires_at <= UTC_TIMESTAMP()");
  await db.query('DELETE FROM game_sessions WHERE expires_at <= UTC_TIMESTAMP() - INTERVAL 30 DAY');
  await db.query('DELETE FROM suggestion_feedback WHERE hidden_until <= UTC_TIMESTAMP() - INTERVAL 30 DAY');
  await MySQLSessionStore.purgeExpired();
  await notifications.purgeOld();
}

const jobs = [
  { name: 'notifications', everyMs: 15 * MINUTE, run: notificationsTick, lastRun: 0, running: false },
  { name: 'cleanup', everyMs: 60 * MINUTE, run: cleanupTick, lastRun: 0, running: false },
];

let timer = null;

async function runJob(job) {
  if (job.running) return;
  job.running = true;
  job.lastRun = Date.now();
  try {
    await job.run();
  } catch (err) {
    // Database down or a transient error: log briefly and try again at the next due time.
    console.error(`[scheduler] ${job.name} failed:`, err.code || err.message);
  } finally {
    job.running = false;
  }
}

function check() {
  const now = Date.now();
  for (const job of jobs) {
    if (now - job.lastRun >= job.everyMs) runJob(job);
  }
}

function start({ keepAlive = false } = {}) {
  if (timer) return;
  // First run shortly after start-up (gives the database pool a moment), then a light check every minute.
  for (const job of jobs) job.lastRun = Date.now() - job.everyMs + 20 * 1000;
  timer = setInterval(check, CHECK_EVERY_MS);
  if (!keepAlive) timer.unref(); // inside the web server, the timer never keeps the process alive on its own
  const first = setTimeout(check, 21 * 1000);
  if (!keepAlive) first.unref();
  console.log('[scheduler] background reminders running every 15 minutes');
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { start, stop, notificationsTick, cleanupTick, check, jobs };
