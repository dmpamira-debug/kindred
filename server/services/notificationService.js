'use strict';
/**
 * Creates gentle notifications from reminders, dates, follow-ups and reconnect suggestions.
 * Delivery channels: in-app (implemented). Email and browser push are prepared as channel stubs.
 * Every notification has a dedupe key, so running this repeatedly never creates duplicates.
 */
const db = require('../config/db');
const users = require('../models/users');
const { notifications } = require('../models/misc');
const suggestionEngine = require('./suggestionEngine');
const { inQuietHours, todayIn, dayjs } = require('../utils/dates');

const channels = {
  inApp: { enabled: () => true, async deliver() { /* stored in the notifications table already */ } },
  // Prepared for later: set SMTP_* and implement with a mail transport (e.g. nodemailer).
  email: { enabled: () => Boolean(process.env.SMTP_HOST), async deliver() { /* not implemented in this version */ } },
  // Prepared for later: set VAPID keys and store push subscriptions per user (e.g. web-push).
  push: { enabled: () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY), async deliver() { /* not implemented */ } },
};

async function notify(userId, payload) {
  const created = await notifications.create(userId, payload);
  if (created) {
    for (const ch of Object.values(channels)) if (ch.enabled()) await ch.deliver(userId, payload);
  }
  return created;
}

async function runForUser(userId) {
  const user = await users.findById(userId);
  if (!user) return 0;
  const prefs = await users.getPreferences(userId);
  if (!prefs.notifications_enabled) return 0;
  if (inQuietHours(prefs, user.timezone)) return 0;

  let created = 0;
  const { suggestions, availability } = await suggestionEngine.build(userId);

  for (const s of suggestions) {
    if (s.type === 'reminder' && prefs.notify_reminders) {
      const r = await db.one('SELECT id, reminder_date, notified_at FROM reminders WHERE id = ?', [s.reminder_id]);
      if (r && !r.notified_at && new Date(r.reminder_date) <= new Date()) {
        if (await notify(userId, {
          title: 'Reminder', message: s.title, type: 'reminder',
          link: s.contact ? `/pages/contact-profile.html?id=${s.contact.id}` : '/pages/reconnect.html',
          dedupeKey: `reminder:${r.id}:${dayjs(r.reminder_date).unix()}`,
        })) created += 1;
        await db.query('UPDATE reminders SET notified_at = UTC_TIMESTAMP() WHERE id = ?', [r.id]);
      }
    } else if ((s.type === 'birthday' || s.type === 'date') && prefs.notify_dates) {
      const d = await db.one('SELECT reminder_enabled, reminder_days_before FROM important_dates WHERE id = ?', [s.date_id]);
      if (d && d.reminder_enabled && s.days_away <= d.reminder_days_before) {
        if (await notify(userId, {
          title: s.type === 'birthday' ? 'Birthday coming up' : 'Important date', message: s.title, type: 'date',
          link: s.contact ? `/pages/contact-profile.html?id=${s.contact.id}` : '/pages/reconnect.html',
          dedupeKey: `${s.key}:${s.days_away === 0 ? 'day' : 'before'}`,
        })) created += 1;
      }
    } else if (s.type === 'followup' && prefs.notify_followups) {
      if (await notify(userId, {
        title: 'A gentle follow-up', message: s.title, type: 'followup',
        link: `/pages/contact-profile.html?id=${s.contact.id}`, dedupeKey: s.key,
      })) created += 1;
    }
  }

  // At most one reconnect digest per local day, and only during the user's usual free time if they set it.
  const reconnects = suggestions.filter((s) => s.type === 'reconnect');
  const timingOk = availability.status === 'unknown' || availability.status === 'now';
  if (prefs.notify_reconnect && prefs.gentle_reminders && reconnects.length && timingOk) {
    const names = reconnects.slice(0, 3).map((s) => suggestionEngine.firstName(s.contact.name));
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
    if (await notify(userId, {
      title: 'Someone you might reconnect with',
      message: `${availability.phrase ? `${availability.phrase} ` : ''}Would you like to reach out to ${list}?`,
      type: 'reconnect', link: '/pages/reconnect.html', dedupeKey: `reconnect:${todayIn(user.timezone)}`,
    })) created += 1;
  }
  return created;
}

async function runAll() {
  const rows = await db.query(
    `SELECT u.id FROM users u JOIN user_preferences p ON p.user_id = u.id
      WHERE p.notifications_enabled = 1 AND u.onboarding_completed = 1`
  );
  let total = 0;
  for (const r of rows) {
    try { total += await runForUser(r.id); } catch (err) { console.error('[notifications] user', r.id, err.message); }
  }
  return total;
}

async function notifyGameInvite(userId, { sessionTitle, link }) {
  const prefs = await users.getPreferences(userId);
  if (!prefs.notifications_enabled || !prefs.notify_games) return false;
  return notify(userId, { title: 'Game invitation', message: `You're invited to play ${sessionTitle}.`, type: 'game', link });
}

module.exports = { runForUser, runAll, notify, notifyGameInvite, channels };
