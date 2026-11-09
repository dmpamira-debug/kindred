'use strict';
/**
 * Neutral, private observations built ONLY from interactions the user recorded themselves.
 * No scores, no rankings, no claims about what happened outside the app.
 */
const db = require('../config/db');
const users = require('../models/users');
const contactsModel = require('../models/contacts');
const { dayjs, localDay, daysBetween, todayIn } = require('../utils/dates');

const WINDOW_DAYS = 180;
const firstName = (name) => String(name).trim().split(/\s+/).slice(0, 2).join(' ');

async function forContact(userId, contactId) {
  const contact = await contactsModel.mustGet(userId, contactId);
  const user = await users.findById(userId);
  const since = dayjs.utc().subtract(WINDOW_DAYS, 'day').toDate();
  const rows = await db.query(
    'SELECT interaction_type, initiated_by, is_meaningful, interaction_date FROM interactions WHERE user_id = ? AND contact_id = ? AND interaction_date >= ?',
    [userId, contactId, since]
  );
  const n = firstName(contact.name);
  const insights = [];
  const known = rows.filter((r) => ['me', 'them', 'mutual'].includes(r.initiated_by));
  if (known.length >= 3) {
    const me = known.filter((r) => r.initiated_by === 'me').length;
    const them = known.filter((r) => r.initiated_by === 'them').length;
    let text;
    if (me / known.length >= 0.7) text = `You have initiated most of your recent recorded conversations with ${n}.`;
    else if (them / known.length >= 0.7) text = `${n} has started most of your recent recorded conversations.`;
    else text = `You and ${n} have both initiated contact recently.`;
    insights.push({ kind: 'initiation', text, basis: `Based on ${known.length} conversations where you noted who reached out, in the last 6 months.` });
  }
  const today = todayIn(user.timezone);
  if (contact.last_met_at) {
    const days = daysBetween(localDay(contact.last_met_at, user.timezone), today);
    if (days >= 90) insights.push({ kind: 'in_person', text: `You have not recorded an in-person meeting with ${n} in several months.`, basis: 'Based on the meetings you recorded.' });
  } else if (rows.length >= 3) {
    insights.push({ kind: 'in_person', text: `You have not recorded an in-person meeting with ${n} yet.`, basis: 'Based on the meetings you recorded.' });
  }
  const meaningful = rows.filter((r) => r.is_meaningful).length;
  if (meaningful >= 2) {
    insights.push({ kind: 'meaningful', text: `You marked ${meaningful} recent conversations with ${n} as meaningful.`, basis: 'From your own notes.' });
  }
  return {
    insights,
    counts: { recorded_last_6_months: rows.length, with_known_initiator: known.length },
    note: 'These observations only reflect what you have recorded in the app.',
  };
}

async function overview(userId) {
  const user = await users.findById(userId);
  const tz = user.timezone;
  const since = dayjs.utc().subtract(WINDOW_DAYS, 'day').toDate();
  const rows = await db.query(
    'SELECT contact_id, interaction_type, interaction_date, is_meaningful FROM interactions WHERE user_id = ? AND interaction_date >= ?',
    [userId, since]
  );

  // Monthly counts for the last 6 months (local time).
  const months = [];
  const start = dayjs().tz ? dayjs().tz(tz).startOf('month') : dayjs().startOf('month');
  for (let i = 5; i >= 0; i -= 1) {
    const m = start.subtract(i, 'month');
    months.push({ key: m.format('YYYY-MM'), label: m.format('MMM'), count: 0, in_person: 0 });
  }
  const byKey = new Map(months.map((m) => [m.key, m]));
  const byType = { call: 0, message: 0, video: 0, in_person: 0, other: 0 };
  let weekend = 0;
  for (const r of rows) {
    const local = dayjs(r.interaction_date).tz(tz);
    const bucket = byKey.get(local.format('YYYY-MM'));
    if (bucket) {
      bucket.count += 1;
      if (r.interaction_type === 'in_person') bucket.in_person += 1;
    }
    byType[r.interaction_type] = (byType[r.interaction_type] || 0) + 1;
    if ([0, 6].includes(local.day())) weekend += 1;
  }

  const patterns = [];
  if (rows.length >= 10) {
    const share = weekend / rows.length;
    if (share > 0.5) patterns.push('You tend to record more of your conversations at weekends.');
    else if (share < 0.15) patterns.push('Most of your recorded conversations happen during the week.');
    const busiest = [...months].sort((a, b) => b.count - a.count)[0];
    const avg = rows.length / months.length;
    if (busiest.count >= avg * 1.6 && busiest.count >= 5) patterns.push(`You recorded more conversations than usual in ${dayjs(busiest.key + '-01').format('MMMM')}.`);
    const meaningful = rows.filter((r) => r.is_meaningful).length;
    if (meaningful) patterns.push(`You marked ${meaningful} conversations as meaningful in the last 6 months.`);
  }

  const last30 = dayjs.utc().subtract(30, 'day');
  const peopleRecently = new Set(rows.filter((r) => dayjs(r.interaction_date).isAfter(last30)).map((r) => r.contact_id)).size;

  return {
    months, by_type: byType, total_recorded: rows.length, people_last_30_days: peopleRecently, patterns,
    note: 'Insights are private and only reflect what you have recorded.',
  };
}

module.exports = { forContact, overview };
