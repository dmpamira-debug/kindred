'use strict';
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');

dayjs.extend(utc);
dayjs.extend(timezone);

function isValidTimezone(tz) {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function safeTz(tz) {
  return tz && isValidTimezone(tz) ? tz : 'UTC';
}

/** "Now" in the user's timezone. */
function nowIn(tz) {
  return dayjs().tz(safeTz(tz));
}

/** Today's calendar date (YYYY-MM-DD) in the user's timezone. */
function todayIn(tz) {
  return nowIn(tz).format('YYYY-MM-DD');
}

/** Whole calendar days from `fromYmd` to `toYmd` (both YYYY-MM-DD). */
function daysBetween(fromYmd, toYmd) {
  return dayjs.utc(toYmd).diff(dayjs.utc(fromYmd), 'day');
}

function isLeap(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Next occurrence of a date on or after `todayYmd`.
 * Recurring dates roll forward to this or next year (29 Feb falls on 28 Feb in non-leap years).
 * Returns { date, daysAway, years } where `years` is the anniversary count (null when unknown).
 */
function nextOccurrence(eventYmd, recurring, todayYmd, hasYear = true) {
  if (!eventYmd) return null;
  const [ey, em, ed] = eventYmd.split('-').map(Number);
  if (!recurring) {
    const daysAway = daysBetween(todayYmd, eventYmd);
    return { date: eventYmd, daysAway, years: null };
  }
  const ty = Number(todayYmd.slice(0, 4));
  const build = (year) => {
    const day = em === 2 && ed === 29 && !isLeap(year) ? 28 : ed;
    return `${year}-${String(em).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };
  let candidate = build(ty);
  if (candidate < todayYmd) candidate = build(ty + 1);
  const occYear = Number(candidate.slice(0, 4));
  return { date: candidate, daysAway: daysBetween(todayYmd, candidate), years: hasYear && ey > 1900 ? occYear - ey : null };
}

/** Converts a DB DATETIME (JS Date in UTC) to the user's local calendar day. */
function localDay(date, tz) {
  return dayjs(date).tz(safeTz(tz)).format('YYYY-MM-DD');
}

/** Minutes since local midnight for an "HH:MM[:SS]" string. */
function timeToMinutes(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
}

/** True when local time falls within quiet hours (handles ranges that cross midnight). */
function inQuietHours(prefs, tz) {
  if (!prefs || !prefs.quiet_start || !prefs.quiet_end) return false;
  const now = nowIn(tz);
  const mins = now.hour() * 60 + now.minute();
  const start = timeToMinutes(prefs.quiet_start);
  const end = timeToMinutes(prefs.quiet_end);
  if (start === end) return false;
  return start < end ? mins >= start && mins < end : mins >= start || mins < end;
}

/** Friendly relative phrase for a number of days ago. */
function agoPhrase(days) {
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'about a week ago';
  if (days < 30) return `about ${Math.round(days / 7)} weeks ago`;
  if (days < 60) return 'about a month ago';
  if (days < 365) return `about ${Math.round(days / 30)} months ago`;
  return 'over a year ago';
}

function frequencyLabel(days) {
  if (!days) return 'no set rhythm';
  if (days <= 4) return 'every few days';
  if (days <= 7) return 'weekly';
  if (days <= 14) return 'every two weeks';
  if (days <= 31) return 'monthly';
  if (days <= 100) return 'every few months';
  return `every ${days} days`;
}

module.exports = {
  dayjs, isValidTimezone, safeTz, nowIn, todayIn, daysBetween, nextOccurrence, localDay,
  timeToMinutes, inQuietHours, agoPhrase, frequencyLabel,
};
