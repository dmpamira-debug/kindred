'use strict';
/**
 * Availability = the user's manually set "usual free time" (+ usually-busy blocks), optionally merged later with
 * calendar busy times. The app never assumes someone is socially available just because a calendar is empty:
 * calendar data can only REMOVE availability, never add it.
 */
const { availability } = require('../models/misc');
const calendar = require('./integrations/calendar');
const { nowIn, timeToMinutes } = require('../utils/dates');

// Presets used by onboarding: label -> [start, end]
const PRESETS = {
  mornings: ['07:00', '10:00'],
  afternoons: ['12:00', '15:00'],
  evenings: ['18:00', '21:00'],
};
const WEEKDAYS = [1, 2, 3, 4, 5];
const WEEKEND = [0, 6];

/** Build slots from simple onboarding choices like ['evenings', 'weekends']. */
function slotsFromPresets(choices) {
  const slots = [];
  const daily = choices.filter((c) => PRESETS[c]);
  for (const c of daily) {
    for (const d of WEEKDAYS) slots.push({ day_of_week: d, start_time: PRESETS[c][0], end_time: PRESETS[c][1], is_available: true });
  }
  if (choices.includes('weekends')) {
    for (const d of WEEKEND) slots.push({ day_of_week: d, start_time: '10:00', end_time: '20:00', is_available: true });
  } else {
    for (const c of daily) {
      for (const d of WEEKEND) slots.push({ day_of_week: d, start_time: PRESETS[c][0], end_time: PRESETS[c][1], is_available: true });
    }
  }
  return slots;
}

function periodName(minutes) {
  if (minutes < 12 * 60) return 'this morning';
  if (minutes < 17 * 60) return 'this afternoon';
  return 'this evening';
}

/**
 * Describes whether the user usually has free time now or later today.
 * Returns { status: 'now' | 'later' | 'none' | 'unknown', phrase }.
 */
async function todayWindow(userId, tz, prefs) {
  if (prefs && prefs.schedule_varies) return { status: 'unknown', phrase: null };
  const slots = await availability.list(userId);
  if (!slots.length) return { status: 'unknown', phrase: null };

  const now = nowIn(tz);
  const dow = now.day();
  const mins = now.hour() * 60 + now.minute();
  const today = slots.filter((s) => s.day_of_week === dow);
  const busy = today.filter((s) => !s.is_available);
  const free = today.filter((s) => s.is_available);
  const isBusyAt = (m) => busy.some((b) => m >= timeToMinutes(b.start_time) && m < timeToMinutes(b.end_time));

  const externalBusy = await calendar.getBusyBlocks(userId, now.startOf('day').toDate(), now.endOf('day').toDate());
  void externalBusy; // Reserved: once a provider is connected, subtract these blocks here.

  for (const s of free) {
    const start = timeToMinutes(s.start_time);
    const end = timeToMinutes(s.end_time);
    if (mins >= start && mins < end && !isBusyAt(mins)) {
      return { status: 'now', phrase: `You usually have some free time ${periodName(mins)}.` };
    }
  }
  const later = free.map((s) => timeToMinutes(s.start_time)).filter((start) => start > mins && !isBusyAt(start)).sort((a, b) => a - b);
  if (later.length) return { status: 'later', phrase: `You might have some time ${periodName(later[0])}.` };
  return { status: 'none', phrase: null };
}

module.exports = { slotsFromPresets, todayWindow, PRESETS };
