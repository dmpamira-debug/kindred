// Renders generated suggestions ("notes") and handles their actions. Shared by Home and Reconnect.
import { api } from './api.js';
import { icon } from './icons.js';
import { esc, avatar, attachMenu, toast, toastError, $$ } from './ui.js';
import { logInteraction, reachOut } from './forms.js';

export function noteHtml(s) {
  const lead = s.contact
    ? `<a href="/pages/contact-profile.html?id=${s.contact.id}" aria-label="Open ${esc(s.contact.name)}’s page">${avatar(s.contact.name, s.contact.profile_picture, '', s.contact.avatar_seed)}</a>`
    : `<span class="note-icon">${icon(s.type === 'birthday' ? 'cake' : s.type === 'group' ? 'users' : s.type === 'reminder' ? 'bell' : 'calendar')}</span>`;
  const isDate = s.type === 'birthday' || s.type === 'date';
  const isReminder = s.type === 'reminder';
  // At most three clear buttons: the main action, "done", and "not now".
  const main = s.contact && !isReminder
    ? `<button class="btn btn-primary btn-sm" data-act="reach">${icon(isDate ? 'cake' : 'message')}${isDate ? 'Send wishes' : 'Message or call'}</button>`
    : s.type === 'group' ? `<a class="btn btn-primary btn-sm" href="/pages/games.html?category=${esc(s.category.kind)}#games">${icon('dice')}Find something to do</a>` : '';
  const done = isReminder ? `<button class="btn btn-primary btn-sm" data-act="done">${icon('check')}Done</button>`
    : s.type === 'reconnect' || s.type === 'followup' ? `<button class="btn btn-secondary btn-sm" data-act="log">${icon('check')}We already talked</button>` : '';
  return `<article class="note ${isDate ? 'is-date' : ''} ${isReminder ? 'is-reminder' : ''}" data-key="${esc(s.key)}">
    ${lead}
    <div>
      <p class="note-title">${esc(s.title)}</p>
      <p class="why-line"><b>${isReminder ? 'Your reminder.' : 'Why you see this:'}</b> ${esc(s.basis)}</p>
      ${s.time_hint ? `<span class="note-time">${icon('clock')}${esc(s.time_hint)}</span>` : ''}
      <div class="note-actions">${main}${done}
        <span class="menu-wrap"><button class="btn btn-quiet btn-sm" data-act="later">Not now</button></span>
      </div>
    </div>
  </article>`;
}

function removeNote(el, onChange) {
  el.classList.add('is-leaving');
  setTimeout(() => { el.remove(); if (onChange) onChange(); }, 250);
}

/** Wires actions for every note inside container. suggestions = the array rendered. */
export function wireNotes(container, suggestions, { onChange } = {}) {
  const byKey = new Map(suggestions.map((s) => [s.key, s]));
  const respond = async (el, action, days) => {
    try {
      await api.post('/suggestions/respond', { key: el.dataset.key, action, ...(days ? { days } : {}) });
      removeNote(el, onChange);
    } catch (err) { toastError(err); }
  };
  $$('.note', container).forEach((el) => {
    const s = byKey.get(el.dataset.key);
    const later = el.querySelector('[data-act="later"]');
    if (later) {
      attachMenu(later, [
        { label: 'Remind me tomorrow', icon: 'clock', onClick: () => respond(el, 'snoozed', 1).then(() => toast('We’ll bring this back tomorrow')) },
        { label: 'Remind me in 3 days', icon: 'clock', onClick: () => respond(el, 'snoozed', 3).then(() => toast('We’ll bring this back in 3 days')) },
        { label: 'Remind me next week', icon: 'calendar', onClick: () => respond(el, 'snoozed', 7).then(() => toast('We’ll bring this back next week')) },
        { label: s.type === 'reminder' ? 'Cancel this reminder' : 'Don’t suggest this', icon: 'x', onClick: () => respond(el, 'dismissed').then(() => toast('Removed')) },
      ]);
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.dataset.act === 'later') return;
      const act = b.dataset.act;
      if (act === 'dismiss') respond(el, 'dismissed');
      else if (act === 'done') respond(el, 'done').then(() => toast('Marked as done'));
      else if (act === 'log') {
        logInteraction({ contact: s.contact, onSaved: () => respond(el, 'done') });
      } else if (act === 'reach') {
        const text = s.type === 'birthday' ? `Happy birthday, ${s.contact.name.split(' ')[0]}! Thinking of you today.` : '';
        reachOut(s.contact, { text, onLogged: () => respond(el, 'done') });
      }
    });
  });
}
