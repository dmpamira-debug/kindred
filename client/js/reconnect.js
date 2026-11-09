// Reconnect: all suggestions, reminders, important dates and availability.
import { api } from './api.js';
import { initShell } from './shell.js';
import { icon } from './icons.js';
import { photo } from './photos.js';
import { $, esc, ymdParts, inDays, fmtDateTime, loadingHtml, errorHtml, emptyHtml, toast, toastError, busy, attachMenu, confirmDialog, fmtYmd } from './ui.js';
import { noteHtml, wireNotes } from './suggestions.js';
import { reminderForm, dateForm, REMINDER_TYPES } from './forms.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

async function loadSuggestions() {
  const box = $('#sugg');
  box.innerHTML = loadingHtml();
  try {
    const d = await api.get('/suggestions');
    $('#pause-state').innerHTML = d.paused
      ? `<div class="banner">${icon('pause')} Suggestions are paused until ${esc(new Date(d.paused_until).toLocaleDateString())}. Your own reminders and important dates still show. <button class="btn btn-sm btn-secondary" data-resume>Resume now</button></div>`
      : '';
    box.innerHTML = d.suggestions.length
      ? `<div class="notes">${d.suggestions.map(noteHtml).join('')}</div>`
      : `<div class="panel">${emptyHtml({ iconName: 'check', title: 'All caught up', text: 'When it’s been a while since you connected with someone, they’ll appear here.' })}</div>`;
    wireNotes(box, d.suggestions);
  } catch (err) {
    box.innerHTML = errorHtml(err);
    $('#retry').onclick = loadSuggestions;
  }
}

async function loadReminders(status = 'pending') {
  const box = $('#rem-list');
  box.innerHTML = loadingHtml();
  try {
    const { reminders } = await api.get(`/reminders?status=${status}`);
    if (!reminders.length) {
      box.innerHTML = `<p class="muted">${status === 'pending' ? 'No reminders yet. Set one to call, message or meet someone.' : 'Nothing here yet.'}</p>`;
      return;
    }
    box.innerHTML = `<ul class="list">${reminders.map((r) => `<li data-id="${r.id}">
        ${icon(r.status === 'done' ? 'check' : 'bell')}
        <div class="grow"><span class="title">${esc(r.title)}</span><span class="meta">${esc(REMINDER_TYPES[r.reminder_type])}, ${esc(fmtDateTime(r.reminder_date))}${new Date(r.reminder_date) < new Date() && r.status === 'pending' ? ' (due)' : ''}</span></div>
        ${r.status === 'pending' ? `<button class="btn btn-secondary btn-sm" data-done="${r.id}">Done</button>
          <span class="menu-wrap"><button class="btn btn-quiet btn-sm" data-later="${r.id}" aria-label="Postpone or edit">${icon('more')}</button></span>`
          : `<button class="icon-btn" data-delrem="${r.id}" aria-label="Delete">${icon('trash')}</button>`}
      </li>`).join('')}</ul>`;
    box.querySelectorAll('[data-later]').forEach((b) => {
      const r = reminders.find((x) => x.id === Number(b.dataset.later));
      attachMenu(b, [
        { label: 'Postpone 1 day', icon: 'clock', onClick: () => postpone(r.id, 1) },
        { label: 'Postpone 1 week', icon: 'calendar', onClick: () => postpone(r.id, 7) },
        { label: 'Edit', icon: 'edit', onClick: () => reminderForm({ reminder: r, onSaved: () => loadReminders() }) },
        { label: 'Delete', icon: 'trash', onClick: async () => { await api.del(`/reminders/${r.id}`).catch(toastError); loadReminders(); } },
      ]);
    });
  } catch (err) {
    box.innerHTML = errorHtml(err, 'rem-retry');
    $('#rem-retry').onclick = () => loadReminders(status);
  }
}

async function postpone(rid, days) {
  try { await api.post(`/reminders/${rid}/postpone`, { days }); toast(days === 1 ? 'Moved to tomorrow' : 'Moved a week later'); loadReminders(); } catch (err) { toastError(err); }
}

async function loadDates() {
  const box = $('#dates-list');
  try {
    const { dates } = await api.get('/dates');
    box.innerHTML = dates.length ? `<ul class="list">${dates.slice(0, 30).map((d) => {
      const p = ymdParts(d.next.date);
      return `<li><span class="date-badge"><b>${p.day}</b><span>${p.month}</span></span>
        <div class="grow"><span class="title">${esc(d.title)}</span><span class="meta">${esc(inDays(d.next.daysAway))}${d.recurring ? ', every year' : `, ${esc(fmtYmd(d.event_date))}`}</span></div>
        ${d.contact_id ? `<a class="btn btn-quiet btn-sm" href="/pages/contact-profile.html?id=${d.contact_id}">View</a>` : ''}
        ${d.date_type !== 'birthday' ? `<button class="icon-btn" data-deldate="${d.id}" aria-label="Delete ${esc(d.title)}">${icon('trash')}</button>` : ''}</li>`;
    }).join('')}</ul>` : '<p class="muted">Birthdays you add to profiles, and anniversaries or events you save, will appear here.</p>';
  } catch (err) { box.innerHTML = errorHtml(err, 'dates-retry'); $('#dates-retry').onclick = loadDates; }
}

function rangeRow(day, s = { start_time: '18:00', end_time: '20:00', is_available: 1 }) {
  return `<div class="avail-range">
    <select class="select" data-k="is_available" aria-label="${DAYS[day]} type"><option value="1" ${s.is_available ? 'selected' : ''}>Usually free</option><option value="0" ${!s.is_available ? 'selected' : ''}>Usually busy</option></select>
    <input class="input" type="time" data-k="start_time" value="${s.start_time}" aria-label="${DAYS[day]} from">
    <span>to</span>
    <input class="input" type="time" data-k="end_time" value="${s.end_time}" aria-label="${DAYS[day]} until">
    <button type="button" class="icon-btn" data-rm-range aria-label="Remove this time">${icon('x')}</button></div>`;
}

async function loadAvailability() {
  const box = $('#avail');
  try {
    const { slots, schedule_varies: varies, calendars } = await api.get('/availability');
    box.innerHTML = `
      <label class="switch"><span class="txt"><strong>My schedule changes from week to week</strong><span>Kindred won’t time suggestions around fixed hours.</span></span><input type="checkbox" id="varies" ${varies ? 'checked' : ''}></label>
      <div id="days" ${varies ? 'hidden' : ''}>${DAYS.map((name, day) => `
        <div class="avail-day" data-day="${day}"><strong>${name}</strong>
          <div><div class="avail-ranges">${slots.filter((s) => s.day_of_week === day).map((s) => rangeRow(day, s)).join('')}</div>
          <button type="button" class="btn btn-quiet btn-sm" data-add-range="${day}">${icon('plus')}Add time</button></div></div>`).join('')}</div>
      <div class="btn-row" style="margin-top:var(--space-4)"><button class="btn btn-primary" id="save-avail">Save my availability</button></div>
      <hr>
      <h3>Calendar sync</h3>
      <p class="muted">Connecting a calendar would let Kindred avoid suggesting times when you’re busy. It is optional, and an empty calendar is never treated as free time.</p>
      <ul class="list">${calendars.map((c) => `<li>${icon('calendar')}<div class="grow"><span class="title">${esc(c.label)}</span><span class="meta">${esc(c.note)}</span></div><button class="btn btn-secondary btn-sm" disabled>Coming soon</button></li>`).join('')}</ul>`;
    $('#varies').onchange = (e) => { $('#days').hidden = e.target.checked; };
    box.onclick = (e) => {
      const add = e.target.closest('[data-add-range]');
      if (add) add.previousElementSibling.insertAdjacentHTML('beforeend', rangeRow(Number(add.dataset.addRange)));
      const rm = e.target.closest('[data-rm-range]');
      if (rm) rm.closest('.avail-range').remove();
    };
    $('#save-avail').onclick = async (e) => {
      const out = [];
      for (const dayEl of box.querySelectorAll('[data-day]')) {
        for (const r of dayEl.querySelectorAll('.avail-range')) {
          const get = (k) => r.querySelector(`[data-k="${k}"]`).value;
          if (get('start_time') >= get('end_time')) { toast(`${DAYS[dayEl.dataset.day]}: each time range must end after it starts.`, 'error'); return; }
          out.push({ day_of_week: Number(dayEl.dataset.day), start_time: get('start_time'), end_time: get('end_time'), is_available: get('is_available') === '1' });
        }
      }
      await busy(e.target, async () => {
        try { await api.put('/availability', { slots: out, schedule_varies: $('#varies').checked }); toast('Availability saved'); loadSuggestions(); } catch (err) { toastError(err); }
      });
    };
  } catch (err) { box.innerHTML = errorHtml(err, 'av-retry'); $('#av-retry').onclick = loadAvailability; }
}

async function init() {
  $('#app').innerHTML = `
    <div class="page-banner scrim-bottom">${photo('family-2', { eager: true })}<p class="banner-text"><strong>Stay close</strong><span>Who to reach out to, reminders and dates</span></p></div>
    <header class="page-head">
      <div><h1>Reach out</h1><p>Who to reach out to, your reminders, and dates coming up.</p></div>
      <div class="page-actions">
        <span class="menu-wrap" id="pause"><button class="btn btn-secondary" id="pause-btn">${icon('pause')}Pause suggestions</button></span>
        <button class="btn btn-primary" data-new-rem>${icon('bell')}Set a reminder</button>
      </div>
    </header>
    <div id="pause-state"></div>
    <div class="grid-2">
      <div class="stack">
        <section aria-labelledby="s-h"><h2 id="s-h">People to reach out to</h2><div id="sugg"></div></section>
        <section class="panel" id="availability" aria-labelledby="av-h"><h2 id="av-h">When you usually have time</h2><div id="avail">${loadingHtml()}</div></section>
      </div>
      <div class="stack">
        <section class="panel" id="reminders" aria-labelledby="r-h">
          <div class="panel-head"><h2 id="r-h">Your reminders</h2>
            <div class="chips" role="group" aria-label="Show"><button class="chip" aria-pressed="true" data-rs="pending">Upcoming</button><button class="chip" aria-pressed="false" data-rs="done">Done</button></div></div>
          <div id="rem-list"></div>
        </section>
        <section class="panel" id="dates" aria-labelledby="d-h">
          <div class="panel-head"><h2 id="d-h">Important dates</h2><button class="btn btn-quiet btn-sm" data-new-date>${icon('plus')}Add</button></div>
          <div id="dates-list">${loadingHtml()}</div>
        </section>
      </div>
    </div>`;
  attachMenu($('#pause-btn'), [
    { label: 'Pause for 3 days', icon: 'pause', onClick: () => pause(3) },
    { label: 'Pause for a week', icon: 'pause', onClick: () => pause(7) },
    { label: 'Pause for a month', icon: 'pause', onClick: () => pause(30) },
    { label: 'Resume suggestions', icon: 'play', onClick: () => pause(0) },
  ]);
  $('#app').addEventListener('click', async (e) => {
    if (e.target.closest('[data-new-rem]')) reminderForm({ onSaved: () => { loadReminders(); loadSuggestions(); } });
    if (e.target.closest('[data-new-date]')) dateForm({ onSaved: () => { loadDates(); loadSuggestions(); } });
    if (e.target.closest('[data-resume]')) pause(0);
    const rs = e.target.closest('[data-rs]');
    if (rs) { document.querySelectorAll('[data-rs]').forEach((x) => x.setAttribute('aria-pressed', String(x === rs))); loadReminders(rs.dataset.rs); }
    const done = e.target.closest('[data-done]');
    if (done) { await api.patch(`/reminders/${done.dataset.done}`, { status: 'done' }).catch(toastError); toast('Reminder done'); loadReminders(); loadSuggestions(); }
    const dr = e.target.closest('[data-delrem]');
    if (dr) { await api.del(`/reminders/${dr.dataset.delrem}`).catch(toastError); loadReminders('done'); }
    const dd = e.target.closest('[data-deldate]');
    if (dd && (await confirmDialog({ title: 'Delete this date?', message: 'Reminders for it will stop.', confirmText: 'Delete', danger: true }))) {
      await api.del(`/dates/${dd.dataset.deldate}`).catch(toastError); loadDates();
    }
  });
  loadSuggestions(); loadReminders(); loadDates(); loadAvailability();
  if (location.hash) setTimeout(() => { const t = document.querySelector(location.hash); if (t) t.scrollIntoView(); }, 400);
}

async function pause(days) {
  try {
    await api.post('/suggestions/pause', { days });
    toast(days ? `Suggestions paused for ${days} days` : 'Suggestions resumed');
    loadSuggestions();
  } catch (err) { toastError(err); }
}

initShell({ active: 'reconnect' }).then(init).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
