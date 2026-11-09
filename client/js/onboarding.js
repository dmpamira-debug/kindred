// Four short, skippable onboarding screens.
import { api } from './api.js';
import { icon, BRAND_MARK } from './icons.js';
import { $, $$, esc, toastError, busy } from './ui.js';
import { photo } from './photos.js';

const STEP_PHOTOS = ['community', 'family', 'friends-2', 'couples-2'];

const GROUPS = [
  { kind: 'family', label: 'Family', icon: 'family', example: 'e.g. Mum, my brother Eric' },
  { kind: 'friends', label: 'Friends', icon: 'circle', example: 'e.g. Daniel, Aline' },
  { kind: 'couples', label: 'Partner', icon: 'heart', example: 'e.g. their name' },
  { kind: 'colleagues', label: 'Colleagues', icon: 'briefcase', example: 'e.g. Sarah from work' },
  { kind: 'faith', label: 'Church friends', icon: 'church', example: 'e.g. Pastor Eric' },
];
const TIMES = [
  { id: 'mornings', label: 'Mornings', icon: 'sun' }, { id: 'afternoons', label: 'Afternoons', icon: 'clock' },
  { id: 'evenings', label: 'Evenings', icon: 'clock' }, { id: 'weekends', label: 'Weekends', icon: 'calendar' },
  { id: 'varies', label: 'My schedule changes', icon: 'sparkle' },
];
const PREFS = [
  { id: 'gentle_reminders', label: 'Gentle reminders', text: 'Suggestions to reach out to people you haven’t spoken to in a while.' },
  { id: 'birthday_reminders', label: 'Birthday reminders', text: 'A heads-up a few days before birthdays.' },
  { id: 'conversation_suggestions', label: 'Conversation suggestions', text: 'Ideas for what to say when you’re not sure how to start.' },
  { id: 'games_enabled', label: 'Games and activities', text: 'Conversation games, icebreakers and Bible trivia.' },
];

const state = {
  step: 0,
  groups: new Set(),
  people: [], // { name, kind }
  availability: new Set(),
  preferences: { gentle_reminders: true, birthday_reminders: true, conversation_suggestions: true, games_enabled: true },
};

let userName = '';

function progress() {
  return `<div class="onboard-progress" aria-label="Step ${state.step + 1} of 4">${[0, 1, 2, 3].map((i) => `<span class="${i <= state.step ? 'done' : ''}"></span>`).join('')}</div>`;
}

function foot({ back = true, skip = true, nextLabel = 'Continue' } = {}) {
  return `<div class="onboard-foot">
    <div>${back ? '<button class="btn btn-quiet" data-back>Back</button>' : ''}</div>
    <div class="btn-row">${skip ? '<button class="btn btn-secondary" data-skip>Skip</button>' : ''}<button class="btn btn-primary" data-next>${nextLabel}</button></div>
  </div>`;
}

const screens = [
  () => `${progress()}
    <h1>Life gets busy. Let’s make staying connected easier.</h1>
    <p class="lead">Hi ${esc(userName)}. Kindred helps you remember the people who matter and suggests good moments to reach out. Three quick questions and you’re ready.</p>
    <p class="muted">Everything you add stays private to you.</p>
    ${foot({ back: false, skip: false, nextLabel: 'Let’s begin' })}`,

  () => `${progress()}
    <h1>Who would you like to stay connected with?</h1>
    <p class="lead">Choose the groups that matter to you. You can add a few names now, or later.</p>
    <div class="choice-grid">${GROUPS.map((g) => `<button type="button" class="choice" data-group="${g.kind}" aria-pressed="${state.groups.has(g.kind)}">${icon(g.icon)}${g.label}</button>`).join('')}</div>
    <div id="names">${GROUPS.filter((g) => state.groups.has(g.kind)).map((g) => `
      <div class="field">
        <label for="add-${g.kind}">Add someone to ${esc(g.label)} <span class="muted">(optional)</span></label>
        <div class="btn-row" style="flex-wrap:nowrap"><input class="input" id="add-${g.kind}" data-add-input="${g.kind}" placeholder="${esc(g.example)}" maxlength="120">
        <button type="button" class="btn btn-secondary" data-add="${g.kind}">Add</button></div>
        <div class="chips" style="margin-top:8px">${state.people.map((p, i) => (p.kind === g.kind ? `<span class="chip">${esc(p.name)} <button type="button" class="icon-btn" style="width:28px;height:28px" data-remove="${i}" aria-label="Remove ${esc(p.name)}">${icon('x')}</button></span>` : '')).join('')}</div>
      </div>`).join('')}</div>
    ${foot()}`,

  () => `${progress()}
    <h1>When do you usually have time to connect with people?</h1>
    <p class="lead">Kindred will suggest reaching out around these times. Choose any that fit.</p>
    <div class="choice-grid">${TIMES.map((t) => `<button type="button" class="choice" data-time="${t.id}" aria-pressed="${state.availability.has(t.id)}">${icon(t.icon)}${t.label}</button>`).join('')}</div>
    <p class="muted">You can fine-tune exact times later under Reach out.</p>
    ${foot()}`,

  () => `${progress()}
    <h1>What would be helpful?</h1>
    <p class="lead">Turn on what you’d like. You can change these any time in Settings.</p>
    <div class="panel">${PREFS.map((p) => `
      <label class="switch"><span class="txt"><strong>${p.label}</strong><span>${p.text}</span></span>
      <input type="checkbox" data-pref="${p.id}" ${state.preferences[p.id] ? 'checked' : ''}></label>`).join('')}</div>
    ${foot({ skip: false, nextLabel: 'Start using Kindred' })}`,
];

let lastStep = 0;
function render() {
  const root = $('#onboard');
  const dir = state.step === lastStep ? '' : state.step > lastStep ? 'from-right' : 'from-left';
  lastStep = state.step;
  root.innerHTML = screens[state.step]();
  // Crossfade to this step's photo.
  const holder = $('#onboard-photo');
  if (holder) {
    const old = holder.querySelector('.slide.is-active');
    holder.insertAdjacentHTML('beforeend', `<div class="slide">${photo(STEP_PHOTOS[state.step] || 'hero', { eager: true, sizes: '(min-width: 900px) 45vw, 100vw' })}</div>`);
    const fresh = holder.lastElementChild;
    requestAnimationFrame(() => { fresh.classList.add('is-active'); if (old) old.classList.remove('is-active'); });
    if (old) setTimeout(() => old.remove(), 1700);
  }
  if (dir) { root.classList.remove('from-right', 'from-left'); void root.offsetWidth; root.classList.add(dir); }
  const h1 = $('h1', root);
  if (h1) { h1.tabIndex = -1; h1.focus(); }
}

async function finish(button) {
  await busy(button, async () => {
    try {
      await api.post('/account/onboarding', {
        groups: [...state.groups], people: state.people,
        availability: [...state.availability], preferences: state.preferences,
      });
      location.href = '/pages/dashboard.html';
    } catch (err) { toastError(err); }
  });
}

function addPerson(kind) {
  const input = $(`[data-add-input="${kind}"]`);
  const name = input.value.trim();
  if (!name) return input.focus();
  state.people.push({ name, kind });
  render();
  $(`[data-add-input="${kind}"]`).focus();
}

(async () => {
  const me = await api.get('/auth/me').catch(() => ({ user: null }));
  if (!me.user) { location.replace('/login.html'); return; }
  if (me.user.onboarding_completed) { location.replace('/pages/dashboard.html'); return; }
  userName = me.user.name.split(' ')[0];
  $('#app').outerHTML = `<div class="onboard-photo scrim-bottom" id="onboard-photo" aria-hidden="true"></div><main class="onboard" id="main"><div style="margin-bottom:var(--space-5)">${BRAND_MARK}</div><div id="onboard"></div></main>`;
  render();
  const root = $('#onboard');
  root.addEventListener('click', (e) => {
    const t = e.target;
    const g = t.closest('[data-group]');
    if (g) { state.groups.has(g.dataset.group) ? state.groups.delete(g.dataset.group) : state.groups.add(g.dataset.group); render(); $(`[data-group="${g.dataset.group}"]`).focus(); return; }
    const tm = t.closest('[data-time]');
    if (tm) {
      const id = tm.dataset.time;
      if (state.availability.has(id)) state.availability.delete(id);
      else {
        if (id === 'varies') state.availability.clear();
        else state.availability.delete('varies');
        state.availability.add(id);
      }
      render(); $(`[data-time="${id}"]`).focus(); return;
    }
    if (t.closest('[data-add]')) return addPerson(t.closest('[data-add]').dataset.add);
    if (t.closest('[data-remove]')) { state.people.splice(Number(t.closest('[data-remove]').dataset.remove), 1); render(); return; }
    if (t.closest('[data-back]')) { state.step -= 1; render(); return; }
    if (t.closest('[data-skip]') || t.closest('[data-next]')) {
      if (t.closest('[data-skip]') && state.step === 1) { state.groups.clear(); state.people = []; }
      if (t.closest('[data-skip]') && state.step === 2) state.availability.clear();
      if (state.step === 3) return finish(t.closest('button'));
      state.step += 1; render();
    }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset.addInput) { e.preventDefault(); addPerson(e.target.dataset.addInput); }
  });
  root.addEventListener('change', (e) => {
    if (e.target.dataset.pref) state.preferences[e.target.dataset.pref] = e.target.checked;
  });
  void $$;
})();
