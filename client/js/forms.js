// Shared dialogs used across pages: add person, record a conversation, reminders, memories, dates, reach out.
import { api, qs } from './api.js';
import { icon } from './icons.js';
import {
  avatarUrl, randomSeed, nameSeed,
  $, $$, esc, openModal, formData, showErrors, busy, toast, toastError, avatar, toLocalInput, todayYmd,
  INTERACTION_TYPES, INITIATORS, KIND_LABELS, micButton, wireMics, contactLinks, linkButton, loadingHtml, emptyHtml,
} from './ui.js';

let categoryCache = null;
export async function getCategories(force = false) {
  if (!categoryCache || force) categoryCache = (await api.get('/categories')).categories;
  return categoryCache;
}
export async function getContacts() {
  return (await api.get('/contacts')).contacts;
}

function categoryChecks(categories, selected = []) {
  return `<fieldset class="field" style="border:0;padding:0;margin:0 0 var(--space-4)"><legend class="label" style="font-weight:700;margin-bottom:8px">Relationship</legend>
    <div class="chips">${categories.map((c) => `
      <label class="chip"><input type="checkbox" name="category_ids" value="${c.id}" data-multi ${selected.includes(c.id) ? 'checked' : ''} style="accent-color:var(--primary)"> ${esc(c.name)}</label>`).join('')}
    </div><p class="hint">Choose one or more. You can change this later.</p></fieldset>`;
}

async function personOptions(selectedId) {
  const contacts = await getContacts();
  return `<option value="">Choose a person…</option>${contacts.map((c) => `<option value="${c.id}" ${c.id === Number(selectedId) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
}

/** Quick add: name + relationship (+ optional phone). Everything else can be added later. */
export async function quickAddPerson({ onSaved, presetCategoryId } = {}) {
  const categories = await getCategories();
  openModal({
    title: 'Add a person',
    body: `<form id="qa-form" novalidate>
      <div class="field"><label for="qa-name">Their name</label><input class="input" id="qa-name" name="name" required maxlength="120" autocomplete="off" autofocus></div>
      ${categoryChecks(categories, presetCategoryId ? [Number(presetCategoryId)] : [])}
      <div class="field"><label for="qa-phone">Phone number <span class="muted">(optional)</span></label>
        <input class="input" id="qa-phone" name="phone" type="tel" inputmode="tel" placeholder="+250 7…" maxlength="40">
        <p class="hint">Include the country code to open WhatsApp from Kindred.</p></div>
      <details class="more"><summary>Add more details</summary>
        <div class="field"><label for="qa-email">Email</label><input class="input" id="qa-email" name="email" type="email" maxlength="190"></div>
        <div class="field"><label for="qa-bday">Birthday</label><input class="input" id="qa-bday" name="birthday" type="date"></div>
      </details>
    </form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" form="qa-form" type="submit">Save</button>',
    onMount(d, close) {
      const form = $('#qa-form', d);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = formData(form);
        if (!data.name.trim()) return showErrors(form, { details: { fields: { name: 'Please enter their name.' } } });
        await busy(d.querySelector('button[type=submit]'), async () => {
          try {
            const { contact } = await api.post('/contacts', data);
            toast(`${contact.name} added to your circle`);
            close();
            if (onSaved) onSaved(contact);
          } catch (err) { showErrors(form, err); }
        });
      });
    },
  });
}

/** Record a conversation / meeting. All fields optional except the person. */
export async function logInteraction({ contact, onSaved, defaults = {} } = {}) {
  const people = contact ? '' : await personOptions();
  openModal({
    title: contact ? `I talked to ${contact.name}` : 'I talked to someone',
    body: `<form id="li-form" novalidate>
      ${contact ? `<input type="hidden" name="contact_id" value="${contact.id}">` : `<div class="field"><label for="li-person">Who did you connect with?</label><select class="select" id="li-person" name="contact_id" required>${people}</select></div>`}
      <fieldset class="field" style="border:0;padding:0"><legend class="label" style="font-weight:700;margin-bottom:8px">How?</legend>
        <div class="chips">${Object.entries(INTERACTION_TYPES).map(([k, v]) => `<label class="chip"><input type="radio" name="interaction_type" value="${k}" ${k === (defaults.type || 'message') ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div></fieldset>
      <div class="field"><label for="li-date">When?</label><input class="input" id="li-date" type="datetime-local" name="interaction_date" value="${toLocalInput()}" max="${toLocalInput(new Date(Date.now() + 3600000))}"></div>
      <div class="field"><label for="li-init">Who reached out? <span class="muted">(optional)</span></label>
        <select class="select" id="li-init" name="initiated_by">${Object.entries(INITIATORS).map(([k, v]) => `<option value="${k}" ${k === 'unknown' ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        <p class="hint">Private. Only used to show you gentle patterns over time.</p></div>
      <label class="check"><input type="checkbox" name="is_meaningful"><span><strong>This was a meaningful conversation</strong></span></label>
      <div class="field"><label for="li-desc">Notes <span class="muted">(optional, private)</span></label>
        <div class="with-mic"><textarea class="textarea" id="li-desc" name="description" maxlength="2000" placeholder="What did you talk about?"></textarea>${micButton('li-desc')}</div></div>
    </form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" form="li-form" type="submit">Save</button>',
    onMount(d, close) {
      wireMics(d);
      const form = $('#li-form', d);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = formData(form);
        if (!data.contact_id) return showErrors(form, { details: { fields: { contact_id: 'Please choose a person.' } } });
        data.interaction_date = data.interaction_date ? new Date(data.interaction_date).toISOString() : new Date().toISOString();
        await busy(d.querySelector('button[type=submit]'), async () => {
          try {
            const { interaction } = await api.post('/interactions', data);
            toast('Saved. Nice work staying in touch.');
            close();
            if (onSaved) onSaved(interaction);
          } catch (err) { showErrors(form, err); }
        });
      });
    },
  });
}

export const REMINDER_TYPES = { call: 'Call', message: 'Send a message', meet: 'Meet up', check_in: 'Check in', follow_up: 'Follow up', other: 'Other' };

export async function reminderForm({ contact, reminder, onSaved } = {}) {
  const people = await personOptions(reminder ? reminder.contact_id : contact && contact.id);
  const when = reminder ? toLocalInput(new Date(reminder.reminder_date)) : toLocalInput(new Date(Date.now() + 86400000));
  openModal({
    title: reminder ? 'Edit reminder' : 'Set a reminder',
    body: `<form id="rm-form" novalidate>
      <div class="field"><label for="rm-type">What would you like to do?</label>
        <select class="select" id="rm-type" name="reminder_type">${Object.entries(REMINDER_TYPES).map(([k, v]) => `<option value="${k}" ${k === (reminder ? reminder.reminder_type : 'call') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label for="rm-person">With <span class="muted">(optional)</span></label><select class="select" id="rm-person" name="contact_id">${people}</select></div>
      <div class="field"><label for="rm-title">Reminder</label><input class="input" id="rm-title" name="title" maxlength="200" value="${esc(reminder ? reminder.title : '')}" placeholder="e.g. Ask how the interview went"></div>
      <div class="field"><label for="rm-when">When</label><input class="input" id="rm-when" type="datetime-local" name="reminder_date" value="${when}"></div>
    </form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" form="rm-form" type="submit">Save reminder</button>',
    onMount(d, close) {
      const form = $('#rm-form', d);
      const title = $('#rm-title', d);
      const autoTitle = () => {
        if (title.dataset.touched) return;
        const sel = $('#rm-person', d);
        const name = sel.value ? sel.options[sel.selectedIndex].text : '';
        const templates = { call: 'Call {n}', message: 'Send {n} a message', meet: 'Meet up with {n}', check_in: 'Check in with {n}', follow_up: 'Follow up with {n}', other: '{n}' };
        title.value = name ? templates[$('#rm-type', d).value].replace('{n}', name) : '';
      };
      title.addEventListener('input', () => { title.dataset.touched = '1'; });
      $('#rm-person', d).addEventListener('change', autoTitle);
      $('#rm-type', d).addEventListener('change', autoTitle);
      if (!reminder) autoTitle();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = formData(form);
        if (!data.title.trim()) return showErrors(form, { details: { fields: { title: 'Please describe the reminder.' } } });
        data.reminder_date = new Date(data.reminder_date).toISOString();
        await busy(d.querySelector('button[type=submit]'), async () => {
          try {
            const res = reminder ? await api.patch(`/reminders/${reminder.id}`, data) : await api.post('/reminders', data);
            toast(reminder ? 'Reminder updated' : 'Reminder set');
            close();
            if (onSaved) onSaved(res.reminder);
          } catch (err) { showErrors(form, err); }
        });
      });
    },
  });
}

export const MEMORY_TYPES = {
  experience: 'Shared experience', conversation: 'Conversation', meeting: 'Meeting', event: 'Event', achievement: 'Achievement',
  gift: 'Gift', milestone: 'Milestone', plan: 'Something they were planning', other: 'Other',
};

export async function memoryForm({ contact, memory, onSaved } = {}) {
  const [people, categories] = await Promise.all([personOptions(memory ? memory.contact_id : contact && contact.id), getCategories()]);
  const m = memory || {};
  openModal({
    title: memory ? 'Edit memory' : 'Record a memory',
    wide: true,
    body: `<form id="mem-form" novalidate class="form-grid">
      <div class="field span-2"><label for="mem-title">What happened?</label>
        <div class="with-mic"><input class="input" id="mem-title" name="title" maxlength="200" value="${esc(m.title || '')}" placeholder="e.g. Daniel told me he was preparing for an important interview">${micButton('mem-title')}</div></div>
      <div class="field"><label for="mem-person">Who was it with?</label><select class="select" id="mem-person" name="contact_id">${people}</select></div>
      <div class="field"><label for="mem-group">Or a whole group</label><select class="select" id="mem-group" name="category_id"><option value="">No group</option>${categories.map((c) => `<option value="${c.id}" ${c.id === m.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="mem-type">Kind of memory</label><select class="select" id="mem-type" name="memory_type">${Object.entries(MEMORY_TYPES).map(([k, v]) => `<option value="${k}" ${k === (m.memory_type || 'experience') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label for="mem-date">Date</label><input class="input" id="mem-date" type="date" name="memory_date" value="${esc(m.memory_date || todayYmd())}" max="${todayYmd()}"></div>
      <div class="field span-2"><label for="mem-desc">Description <span class="muted">(optional)</span></label>
        <div class="with-mic"><textarea class="textarea" id="mem-desc" name="description" maxlength="5000">${esc(m.description || '')}</textarea>${micButton('mem-desc')}</div></div>
      <div class="field span-2"><label for="mem-follow">Remind me to check in about this <span class="muted">(optional)</span></label>
        <input class="input" id="mem-follow" type="date" name="follow_up_date" value="${esc(m.follow_up_date || '')}" min="${todayYmd()}">
        <p class="hint">Kindred will gently suggest asking how it went on this day.</p></div>
      <div class="field span-2"><label for="mem-photo">Photo <span class="muted">(optional, private)</span></label>
        <input class="input" id="mem-photo" type="file" name="image" accept="image/jpeg,image/png,image/webp,image/gif">
        ${m.image_path ? `<label class="check"><input type="checkbox" name="remove_image"><span>Remove the current photo</span></label>` : ''}</div>
      <details class="more span-2"><summary>Private notes</summary>
        <div class="field"><label for="mem-notes" class="sr-only">Private notes</label><textarea class="textarea" id="mem-notes" name="notes" maxlength="5000">${esc(m.notes || '')}</textarea></div></details>
    </form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" form="mem-form" type="submit">Save memory</button>',
    onMount(d, close) {
      wireMics(d);
      const form = $('#mem-form', d);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = formData(form);
        if (!data.title.trim()) return showErrors(form, { details: { fields: { title: 'Please describe the memory.' } } });
        const fd = new FormData();
        for (const [k, v] of Object.entries(data)) fd.append(k, typeof v === 'boolean' ? String(v) : v ?? '');
        const file = $('#mem-photo', d).files[0];
        if (file) {
          if (file.size > 3 * 1024 * 1024) return showErrors(form, { details: { fields: { image: 'Photos must be smaller than 3 MB.' } } });
          fd.append('image', file);
        }
        await busy(d.querySelector('button[type=submit]'), async () => {
          try {
            const res = memory ? await api.upload(`/memories/${memory.id}`, fd, 'PATCH') : await api.upload('/memories', fd);
            toast('Memory saved');
            close();
            if (onSaved) onSaved(res.memory);
          } catch (err) { showErrors(form, err); }
        });
      });
    },
  });
}

export async function dateForm({ contact, onSaved } = {}) {
  const people = await personOptions(contact && contact.id);
  openModal({
    title: 'Add an important date',
    body: `<form id="dt-form" novalidate>
      <div class="field"><label for="dt-title">What is it?</label><input class="input" id="dt-title" name="title" maxlength="150" placeholder="e.g. Wedding anniversary, graduation"></div>
      <div class="field"><label for="dt-type">Type</label><select class="select" id="dt-type" name="date_type"><option value="anniversary">Anniversary</option><option value="event" selected>Event</option><option value="other">Other</option></select></div>
      <div class="field"><label for="dt-person">Person <span class="muted">(optional)</span></label><select class="select" id="dt-person" name="contact_id">${people}</select></div>
      <div class="field"><label for="dt-date">Date</label><input class="input" id="dt-date" type="date" name="event_date"></div>
      <label class="check"><input type="checkbox" name="recurring" checked><span><strong>Repeats every year</strong></span></label>
      <label class="check"><input type="checkbox" name="reminder_enabled" checked><span><strong>Remind me beforehand</strong></span></label>
      <div class="field"><label for="dt-before">Days before</label><select class="select" id="dt-before" name="reminder_days_before">${[0, 1, 2, 3, 5, 7, 14].map((n) => `<option value="${n}" ${n === 3 ? 'selected' : ''}>${n === 0 ? 'On the day' : `${n} day${n > 1 ? 's' : ''} before`}</option>`).join('')}</select></div>
    </form>
    <p class="hint">Birthdays are added on each person’s profile.</p>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" form="dt-form" type="submit">Save date</button>',
    onMount(d, close) {
      const form = $('#dt-form', d);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = formData(form);
        await busy(d.querySelector('button[type=submit]'), async () => {
          try {
            const { date } = await api.post('/dates', data);
            toast('Date saved');
            close();
            if (onSaved) onSaved(date);
          } catch (err) { showErrors(form, err); }
        });
      });
    },
  });
}

/** "Reach out" sheet: opens the user's own apps with an optional prepared message, then offers to record it. */
export function reachOut(contact, { text = '', onLogged } = {}) {
  const links = contactLinks(contact, text);
  openModal({
    title: `Reach out to ${contact.name}`,
    body: `${text ? `<p class="muted">Prepared message (you can edit it in your app before sending):</p><blockquote class="panel" style="margin:0 0 var(--space-4)">${esc(text)}</blockquote>` : ''}
      ${links.length ? `<div class="btn-row">${links.map((l) => linkButton(l, 'btn btn-secondary')).join('')}</div>
        <p class="hint" style="margin-top:var(--space-3)">These open your phone, WhatsApp or email app. Kindred never sends messages for you.</p>`
      : `<p>No phone number or email saved yet. <a href="/pages/contact-profile.html?id=${contact.id}">Add one on their profile</a>.</p>`}
      <hr><p>Already talked?</p>`,
    footer: '<button class="btn btn-secondary" data-close>Close</button><button class="btn btn-primary" data-log>Record the conversation</button>',
    onMount(d, close) {
      d.querySelector('[data-log]').addEventListener('click', () => { close(); setTimeout(() => logInteraction({ contact, onSaved: onLogged }), 50); });
    },
  });
}

/** Choose a person first, then do something with them. */
export async function pickPerson({ title = 'Choose someone', onPick }) {
  const { dialog, close } = openModal({
    title,
    body: `<div class="field"><label for="pp-q" class="sr-only">Search</label><input class="input" id="pp-q" type="search" placeholder="Search your circle" autocomplete="off"></div><div id="pp-list">${loadingHtml()}</div>`,
  });
  let contacts;
  try { contacts = await getContacts(); } catch (err) { toastError(err); close(); return; }
  const list = $('#pp-list', dialog);
  const render = (q = '') => {
    const shown = contacts.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
    list.innerHTML = shown.length
      ? `<ul class="list">${shown.map((c) => `<li><button type="button" class="btn btn-quiet btn-block" style="justify-content:flex-start;min-height:56px" data-id="${c.id}">${avatar(c.name, c.profile_picture, 'sm', c.avatar_seed)} ${esc(c.name)}</button></li>`).join('')}</ul>`
      : emptyHtml({ iconName: 'circle', title: contacts.length ? 'Nobody matches that search' : 'Your circle is empty', text: contacts.length ? '' : 'Add someone first.' });
  };
  render();
  $('#pp-q', dialog).addEventListener('input', (e) => render(e.target.value));
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    const c = contacts.find((x) => x.id === Number(b.dataset.id));
    close();
    setTimeout(() => onPick(c), 50);
  });
}

export { KIND_LABELS, icon, qs, $$ };

/**
 * Choose a picture: an illustrated face (tap to pick) or a photo from the device.
 * opts: { title, name, picture, seed, saveSeed(seed|null), uploadPhoto(FormData), removePhoto() }
 */
export function pictureDialog(opts) {
  const current = opts.seed || nameSeed(opts.name);
  let seeds = [current, ...Array.from({ length: 11 }, randomSeed)];
  const grid = () => seeds.map((sd) => `<button type="button" class="pick ${sd === current && !opts.picture ? 'is-current' : ''}" data-seed="${sd}" aria-label="Use this picture">
      <img class="art" src="${avatarUrl(sd)}" alt="" decoding="async"></button>`).join('');
  openModal({
    title: opts.title || 'Choose a picture',
    body: `<p class="muted" style="margin-top:0">Pick a drawing, or use a real photo.</p>
      <div class="pick-grid" id="pick-grid">${grid()}</div>
      <div class="btn-row" style="margin:var(--space-3) 0 var(--space-4)"><button type="button" class="btn btn-secondary btn-sm" data-more-pics>${icon('sparkle')}Show other drawings</button></div>
      <label class="btn btn-primary btn-block" for="pick-file">${icon('camera')}Upload a photo</label>
      <input type="file" id="pick-file" class="sr-only" accept="image/jpeg,image/png,image/webp,image/gif">
      <p class="hint" style="margin-top:8px">JPG, PNG, WebP or GIF up to 3 MB. Photos are private to you.</p>
      ${opts.picture ? '<button type="button" class="btn btn-quiet btn-block" data-rm-photo>Remove the photo</button>' : ''}`,
    onMount(d, close) {
      d.querySelector('[data-more-pics]').onclick = () => {
        seeds = Array.from({ length: 12 }, randomSeed);
        const g = d.querySelector('#pick-grid');
        g.classList.remove('shuffle'); void g.offsetWidth; g.classList.add('shuffle');
        g.innerHTML = grid();
      };
      d.querySelector('#pick-grid').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-seed]');
        if (!b) return;
        try { await opts.saveSeed(b.dataset.seed); toast('Picture updated'); close(); } catch (err) { toastError(err); }
      });
      d.querySelector('#pick-file').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        if (f.size > 3 * 1024 * 1024) { toast('Photos must be smaller than 3 MB.', 'error'); return; }
        const fd = new FormData();
        fd.append('photo', f);
        try { await opts.uploadPhoto(fd); toast('Photo updated'); close(); } catch (err) { toastError(err); }
      };
      const rm = d.querySelector('[data-rm-photo]');
      if (rm) rm.onclick = async () => { try { await opts.removePhoto(); toast('Photo removed'); close(); } catch (err) { toastError(err); } };
    },
  });
}
