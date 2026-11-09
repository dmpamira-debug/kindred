'use strict';
/**
 * Rules-based reconnection engine.
 *
 * Every suggestion is GENERATED (source: 'suggestion') and carries a `basis` sentence that explains which
 * user-recorded facts it was derived from, so the UI can clearly separate facts from suggestions.
 * The engine never contacts anyone; it only proposes.
 */
const db = require('../config/db');
const users = require('../models/users');
const contactsModel = require('../models/contacts');
const datesModel = require('../models/importantDates');
const { feedback } = require('../models/misc');
const availabilityService = require('./availabilityService');
const { dayjs, todayIn, nowIn, daysBetween, nextOccurrence, localDay, agoPhrase, frequencyLabel } = require('../utils/dates');

const DATE_WINDOW_DAYS = 14;

function contactRef(c) {
  if (!c) return null;
  return {
    id: c.id, name: c.name, profile_picture: c.profile_picture, avatar_seed: c.avatar_seed, phone: c.phone, email: c.email,
    preferred_contact_method: c.preferred_contact_method,
  };
}

const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
// Use the name as the user wrote it ("Mama Grace", "Pastor Eric"); first names alone often lose meaning.
const firstName = (name) => String(name).trim().split(/\s+/).slice(0, 2).join(' ');

function reconnectTitle(c, daysSince, hasHistory, seed) {
  const n = firstName(c.name);
  if (!hasHistory) return `You haven't recorded a conversation with ${n} yet. Would you like to say hello?`;
  const options = [
    `You haven't spoken to ${n} in a while.`,
    `It might be a nice time to check in with ${n}.`,
    `Perhaps today would be a good day to reach out to ${n}.`,
  ];
  if (daysSince >= 21 && daysSince < 60) options.push(`You haven't checked in with ${n} for about ${Math.round(daysSince / 7)} weeks.`);
  return options[seed % options.length];
}

function dateTitle(d, occ) {
  const who = d.contact_name ? firstName(d.contact_name) : null;
  const what = d.date_type === 'birthday' ? `${who}'s birthday` : d.title;
  const turning = d.date_type === 'birthday' && occ.years && d.birthday_has_year ? ` (turning ${occ.years})` : '';
  if (occ.daysAway === 0) return `${what} is today${turning}.`;
  if (occ.daysAway === 1) return `${what} is tomorrow${turning}.`;
  return `${what} is coming up in ${occ.daysAway} days${turning}.`;
}

/**
 * Build all current suggestions for a user.
 * @returns {Promise<{ suggestions: object[], paused: boolean, availability: object }>}
 */
async function build(userId) {
  const user = await users.findById(userId);
  const tz = user.timezone;
  const prefs = await users.getPreferences(userId);
  const today = todayIn(tz);
  const now = new Date();
  const paused = Boolean(prefs.paused_until && new Date(prefs.paused_until) > now);
  const hidden = await feedback.activeKeys(userId);
  const window = await availabilityService.todayWindow(userId, tz, prefs);

  const allContacts = await contactsModel.list(userId);
  const byId = new Map(allContacts.map((c) => [c.id, c]));
  const out = [];

  // 1. The user's own reminders that are due today or overdue (these are user-created, not generated).
  const endOfToday = nowIn(tz).endOf('day').utc().toDate();
  const due = await db.query(
    `SELECT r.* FROM reminders r LEFT JOIN contacts c ON c.id = r.contact_id
      WHERE r.user_id = ? AND r.status = 'pending' AND r.reminder_date <= ? AND (c.id IS NULL OR c.is_archived = 0)
      ORDER BY r.reminder_date`, [userId, endOfToday]
  );
  for (const r of due) {
    const overdueDays = daysBetween(localDay(r.reminder_date, tz), today);
    out.push({
      key: `reminder:${r.id}`, type: 'reminder', source: 'reminder', reminder_id: r.id,
      title: r.title, contact: contactRef(byId.get(r.contact_id)),
      basis: overdueDays > 0 ? `A reminder you set for ${agoPhrase(overdueDays)}.` : 'A reminder you set for today.',
      score: 100 + Math.min(overdueDays, 10),
    });
  }

  // 2. Upcoming birthdays and important dates.
  const dates = await datesModel.list(userId);
  for (const d of dates) {
    if (d.date_type === 'birthday' && !prefs.birthday_reminders) continue;
    const occ = nextOccurrence(d.event_date, d.recurring, today, d.birthday_has_year !== 0);
    if (!occ || occ.daysAway < 0 || occ.daysAway > DATE_WINDOW_DAYS) continue;
    const key = `date:${d.id}:${occ.date}`;
    if (hidden.has(key)) continue;
    out.push({
      key, type: d.date_type === 'birthday' ? 'birthday' : 'date', source: 'suggestion', date_id: d.id,
      title: dateTitle(d, occ), contact: contactRef(byId.get(d.contact_id)),
      occurs_on: occ.date, days_away: occ.daysAway,
      basis: d.date_type === 'birthday' ? 'From the birthday saved on their profile.' : 'From an important date you saved.',
      score: 90 - occ.daysAway * 4,
    });
  }

  // 3. Follow-ups on things people mentioned (memories with a follow-up date).
  const followups = await db.query(
    `SELECT m.* FROM memories m JOIN contacts c ON c.id = m.contact_id
      WHERE m.user_id = ? AND m.follow_up_done = 0 AND m.follow_up_date IS NOT NULL AND m.follow_up_date <= ? AND c.is_archived = 0
      ORDER BY m.follow_up_date`, [userId, today]
  );
  for (const m of followups) {
    const key = `followup:${m.id}`;
    if (hidden.has(key)) continue;
    const c = byId.get(m.contact_id);
    const n = firstName(c.name);
    out.push({
      key, type: 'followup', source: 'suggestion', memory_id: m.id, contact: contactRef(c),
      title: `You noted: "${m.title.replace(/[.!]+$/, '')}". It could be a nice moment to ask ${n} how things went.`,
      basis: `From a memory you recorded on ${dayjs(m.memory_date).format('D MMM')}.`,
      score: 75,
    });
  }

  if (!paused && prefs.gentle_reminders) {
    // 4. Reconnect suggestions based on the user's chosen rhythm for each person.
    const lastByContact = new Map();
    for (const c of allContacts) {
      const hasHistory = Boolean(c.last_interaction_at);
      const lastDay = hasHistory ? localDay(c.last_interaction_at, tz) : localDay(c.created_at, tz);
      const daysSince = daysBetween(lastDay, today);
      lastByContact.set(c.id, hasHistory ? daysSince : null);
      const freq = c.effective_frequency;
      const key = `reconnect:${c.id}`;
      if (hidden.has(key)) continue;
      const threshold = hasHistory ? freq : Math.min(freq, 7);
      if (daysSince < threshold) continue;
      const ratio = daysSince / freq;
      out.push({
        key, type: 'reconnect', source: 'suggestion', contact: contactRef(c),
        title: reconnectTitle(c, daysSince, hasHistory, c.id + daysSince),
        basis: hasHistory
          ? `Last recorded conversation ${agoPhrase(daysSince)}. You'd like to stay in touch ${frequencyLabel(freq)}.`
          : `Added to your circle ${agoPhrase(daysSince)}. You'd like to stay in touch ${frequencyLabel(freq)}.`,
        days_since: hasHistory ? daysSince : null,
        score: (hasHistory ? 40 : 30) + Math.min(ratio, 4) * 10 + (c.is_priority ? 12 : 0),
      });
    }

    // 5. A whole group that hasn't been in touch recently (at most one such suggestion).
    const cats = await db.query(
      `SELECT rc.id, rc.name, rc.kind FROM relationship_categories rc WHERE rc.user_id = ? AND rc.kind <> 'other' ORDER BY rc.sort_order`, [userId]
    );
    for (const cat of cats) {
      const members = allContacts.filter((c) => c.categories.some((x) => x.id === cat.id));
      if (members.length < 2) continue;
      const allQuiet = members.every((c) => lastByContact.get(c.id) !== null && lastByContact.get(c.id) >= 30);
      const key = `group:${cat.id}`;
      if (!allQuiet || hidden.has(key)) continue;
      out.push({
        key, type: 'group', source: 'suggestion', category: { id: cat.id, name: cat.name, kind: cat.kind },
        title: `You haven't spent time with your ${cat.name.toLowerCase()} recently. Maybe plan something together?`,
        basis: `No recorded conversations with anyone in "${cat.name}" for over a month.`,
        score: 35,
      });
      break;
    }
  }

  out.sort((a, b) => b.score - a.score);

  // Gently attach the user's usual free time to the most relevant person-focused suggestion.
  if (window.phrase) {
    const first = out.find((s) => s.type === 'reconnect' || s.type === 'followup');
    if (first) first.time_hint = window.phrase;
  }
  return { suggestions: out, paused, paused_until: prefs.paused_until, availability: window, prefs };
}

/** Records the user's response to a generated suggestion. */
async function respond(userId, key, action, { days } = {}) {
  const m = /^(reconnect|date|followup|group|reminder):(\d+)(?::(\d{4}-\d{2}-\d{2}))?$/.exec(key);
  if (!m) return false;
  const [, type, idStr, occDate] = m;
  const id = Number(idStr);
  const now = dayjs.utc();

  if (type === 'reminder') {
    const reminders = require('../models/reminders');
    if (action === 'done') await reminders.update(userId, id, { status: 'done' });
    else if (action === 'dismissed') await reminders.update(userId, id, { status: 'dismissed' });
    else await reminders.update(userId, id, { reminder_date: now.add(days || 1, 'day').toDate() });
    return true;
  }
  if (type === 'followup' && (action === 'done' || action === 'dismissed')) {
    await db.query('UPDATE memories SET follow_up_done = 1 WHERE id = ? AND user_id = ?', [id, userId]);
    return true;
  }

  let until;
  if (action === 'snoozed') until = now.add(Math.max(1, Math.min(days || 1, 60)), 'day');
  else if (type === 'date') until = dayjs.utc(occDate).add(2, 'day');
  else if (type === 'reconnect') {
    const c = await contactsModel.get(userId, id);
    until = now.add(Math.max(3, Math.round((c ? c.effective_frequency : 14) / 2)), 'day');
  } else until = now.add(14, 'day');
  await feedback.set(userId, key, action, until.toDate());
  return true;
}

module.exports = { build, respond, firstName, lowerFirst };
