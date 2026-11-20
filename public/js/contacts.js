// My Circle: private directory of people.
import { api, qs } from './api.js';
import { initShell } from './shell.js';
import { icon } from './icons.js';
import {
  $, esc, avatar, ago, inDays, daysUntilYmd, loadingHtml, errorHtml, emptyHtml, openModal, toast, toastError, busy, params, formData, showErrors, FREQUENCIES, KIND_LABELS, confirmDialog,
} from './ui.js';
import { quickAddPerson, getCategories } from './forms.js';

const state = { categoryId: params().get('group') ? Number(params().get('group')) : null, q: '', archived: false, categories: [], sort: (() => { try { return localStorage.getItem('kindred-circle-sort') || 'name'; } catch { return 'name'; } })() };

const SORTS = {
  name: ['Name (A–Z)', (a, b) => a.name.localeCompare(b.name)],
  recent: ['Recently talked', (a, b) => new Date(b.last_interaction_at || 0) - new Date(a.last_interaction_at || 0)],
  longest: ['Longest since you talked', (a, b) => new Date(a.last_interaction_at || 0) - new Date(b.last_interaction_at || 0)],
  birthday: ['Upcoming birthdays', (a, b) => (daysUntilYmd(a.birthday) ?? 999) - (daysUntilYmd(b.birthday) ?? 999)],
  close: ['Close to you first', (a, b) => (b.is_priority - a.is_priority) || a.name.localeCompare(b.name)],
};

function personCard(c, i) {
  const kind = (c.categories[0] && c.categories[0].kind) || 'other';
  const bday = daysUntilYmd(c.birthday);
  return `<a class="person-card" href="contact-profile.html?id=${c.id}" style="animation-delay:${Math.min(i, 12) * 25}ms">
    <span class="pc-cover pc-${esc(kind)}" aria-hidden="true"></span>
    <span class="pc-avatar" style="view-transition-name:person-${c.id}">${avatar(c.name, c.profile_picture, 'lg', c.avatar_seed)}</span>
    <span class="pc-body">
      <span class="name">${esc(c.name)}${c.is_priority ? `<span class="pc-star">${icon('starFill', 'Close to you')}</span>` : ''}</span>
      <span class="pc-tags">${c.categories.length ? c.categories.slice(0, 2).map((x) => `<span class="tag">${esc(x.name)}</span>`).join('') : '<span class="tag">No group</span>'}</span>
      <span class="meta">${icon('chat')}${c.last_interaction_at ? `Talked ${esc(ago(c.last_interaction_at))}` : 'No conversations saved yet'}</span>
      ${bday !== null && bday <= 30 ? `<span class="meta is-soon">${icon('cake')}${bday === 0 ? 'Birthday today' : `Birthday ${esc(inDays(bday).toLowerCase())}`}</span>` : ''}
    </span>
  </a>`;
}

async function loadPeople() {
  const list = $('#people');
  list.innerHTML = loadingHtml();
  try {
    const { contacts } = await api.get(`/contacts${qs({ category_id: state.categoryId, q: state.q, archived: state.archived ? 1 : '' })}`);
    $('#count').textContent = `${contacts.length} ${contacts.length === 1 ? 'person' : 'people'}${state.archived ? ' in the archive' : ''}`;
    if (!contacts.length) {
      list.innerHTML = state.q || state.categoryId || state.archived
        ? emptyHtml({ iconName: 'search', title: state.archived ? 'No archived people' : 'Nobody here yet', text: state.archived ? 'People you archive are kept here, out of your suggestions.' : 'Try another group or search.' })
        : emptyHtml({ iconName: 'circle', title: 'Your circle is empty', text: 'Add the people you care about. Just a name is enough to start.', action: '<button class="btn btn-primary" data-add>Add someone</button>' });
      return;
    }
    const sorted = [...contacts].sort((SORTS[state.sort] || SORTS.name)[1]);
    list.innerHTML = `<div class="people-grid">${sorted.map(personCard).join('')}</div>`;
  } catch (err) {
    list.innerHTML = errorHtml(err);
    $('#retry').addEventListener('click', loadPeople);
  }
}

async function renderChips() {
  state.categories = await getCategories(true);
  $('#group-chips').innerHTML = `
    <button class="chip" aria-pressed="${!state.categoryId}" data-cat="">Everyone</button>
    ${state.categories.map((c) => `<button class="chip" aria-pressed="${state.categoryId === c.id}" data-cat="${c.id}">${esc(c.name)} <span class="count">${c.member_count}</span></button>`).join('')}
    <button class="chip chip-ghost" data-manage>${icon('edit')}Manage groups</button>`;
}

function manageGroups() {
  const row = (c) => `<li data-id="${c.id}">
      <div class="grow"><span class="title">${esc(c.name)}</span><span class="meta">${esc(KIND_LABELS[c.kind])}, suggested rhythm: ${esc((FREQUENCIES.find(([d]) => d === c.default_frequency_days) || [0, `every ${c.default_frequency_days} days`])[1].toLowerCase())}</span></div>
      <button class="btn btn-quiet btn-sm" data-edit="${c.id}">Edit</button></li>`;
  const freqOptions = (sel) => FREQUENCIES.map(([d, l]) => `<option value="${d}" ${d === sel ? 'selected' : ''}>${l}</option>`).join('');
  const kindOptions = (sel) => Object.entries(KIND_LABELS).map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${l}</option>`).join('');
  const groupForm = (c = {}) => `<form id="grp-form" novalidate>
      <div class="field"><label for="g-name">Group name</label><input class="input" id="g-name" name="name" maxlength="60" value="${esc(c.name || '')}" placeholder="e.g. University friends"></div>
      <div class="field"><label for="g-kind">Type of relationship</label><select class="select" id="g-kind" name="kind">${kindOptions(c.kind || 'friends')}</select><p class="hint">Used to pick conversation ideas and games.</p></div>
      <div class="field"><label for="g-freq">How often would you like to stay in touch?</label><select class="select" id="g-freq" name="default_frequency_days">${freqOptions(c.default_frequency_days || 30)}</select><p class="hint">A default. You can set a different rhythm for each person.</p></div>
    </form>`;

  const open = () => openModal({
    title: 'Your groups',
    body: `<ul class="list" id="grp-list">${state.categories.map(row).join('')}</ul>`,
    footer: '<button class="btn btn-secondary" data-close>Done</button><button class="btn btn-primary" data-new>' + icon('plus') + 'New group</button>',
    onMount(d, close) {
      d.addEventListener('click', (e) => {
        const ed = e.target.closest('[data-edit]');
        if (e.target.closest('[data-new]')) { close(); setTimeout(() => editGroup(), 50); }
        if (ed) { close(); setTimeout(() => editGroup(state.categories.find((c) => c.id === Number(ed.dataset.edit))), 50); }
      });
    },
  });

  const editGroup = (c) => openModal({
    title: c ? `Edit ${c.name}` : 'New group',
    body: groupForm(c),
    footer: `${c ? '<button class="btn btn-danger" data-del style="margin-right:auto">Delete group</button>' : ''}<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" form="grp-form" type="submit">Save</button>`,
    onMount(d, close) {
      const form = $('#grp-form', d);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await busy(d.querySelector('[type=submit]'), async () => {
          try {
            if (c) await api.patch(`/categories/${c.id}`, formData(form));
            else await api.post('/categories', formData(form));
            toast('Group saved');
            close();
            await renderChips();
          } catch (err) { showErrors(form, err); }
        });
      });
      const del = d.querySelector('[data-del]');
      if (del) del.addEventListener('click', async () => {
        if (!(await confirmDialog({ title: `Delete “${c.name}”?`, message: 'People in this group stay in your circle.', confirmText: 'Delete group', danger: true }))) return;
        try {
          await api.del(`/categories/${c.id}`);
          toast('Group deleted');
          close();
          if (state.categoryId === c.id) state.categoryId = null;
          await renderChips();
          loadPeople();
        } catch (err) { toastError(err); }
      });
    },
  });
  open();
}

// ── Importing contacts (explicit, user-selected) ──
function parseVcf(text) {
  const cards = text.split(/END:VCARD/i);
  const out = [];
  for (const card of cards) {
    const unfolded = card.replace(/\r?\n[ \t]/g, '');
    const get = (key) => {
      const m = unfolded.match(new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'im'));
      return m ? m[1].trim().replace(/\\,/g, ',').replace(/\\;/g, ';') : '';
    };
    let name = get('FN');
    if (!name) { const n = get('N').split(';'); name = [n[1], n[0]].filter(Boolean).join(' '); }
    if (!name) continue;
    let bday = get('BDAY').replace(/[^\d-]/g, '');
    if (/^\d{8}$/.test(bday)) bday = `${bday.slice(0, 4)}-${bday.slice(4, 6)}-${bday.slice(6)}`;
    out.push({ name: name.slice(0, 120), phone: get('TEL').slice(0, 40), email: get('EMAIL').slice(0, 190), birthday: /^\d{4}-\d{2}-\d{2}$/.test(bday) ? bday : '' });
  }
  return out;
}

function importReview(people) {
  if (!people.length) { toast('We couldn’t find any contacts in that file.', 'error'); return; }
  openModal({
    title: 'Choose who to add',
    wide: true,
    body: `<p class="muted">Only the people you tick are saved to your private circle. Nothing else from your contacts is uploaded.</p>
      <div class="field"><label for="imp-group">Add them to</label><select class="select" id="imp-group">${state.categories.map((c) => `<option value="${c.id}" ${c.kind === 'other' ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" id="imp-all"><span><strong>Select everyone (${people.length})</strong></span></label>
      <ul class="list" style="max-height:45vh;overflow:auto">${people.map((p, i) => `<li><label class="check" style="width:100%"><input type="checkbox" data-i="${i}"><span><strong>${esc(p.name)}</strong><span>${esc([p.phone, p.email].filter(Boolean).join(', '))}</span></span></label></li>`).join('')}</ul>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" data-go>Add selected</button>',
    onMount(d, close) {
      d.querySelector('#imp-all').addEventListener('change', (e) => d.querySelectorAll('[data-i]').forEach((c) => { c.checked = e.target.checked; }));
      d.querySelector('[data-go]').addEventListener('click', async (e) => {
        const chosen = Array.from(d.querySelectorAll('[data-i]:checked')).map((c) => people[Number(c.dataset.i)]);
        if (!chosen.length) { toast('Tick at least one person.', 'error'); return; }
        await busy(e.target.closest('button'), async () => {
          try {
            const r = await api.post('/contacts/import', { contacts: chosen, category_id: Number(d.querySelector('#imp-group').value) });
            toast(`Added ${r.created} ${r.created === 1 ? 'person' : 'people'}${r.skipped ? ` (${r.skipped} already in your circle)` : ''}`);
            close();
            await renderChips();
            loadPeople();
          } catch (err) { toastError(err); }
        });
      });
    },
  });
}

function importDialog() {
  const pickerSupported = 'contacts' in navigator && 'ContactsManager' in window;
  openModal({
    title: 'Import contacts',
    body: `<p>Bring people in from your phone or computer. You choose exactly who to add.</p>
      ${pickerSupported ? `<button class="btn btn-primary btn-block" data-picker>${icon('circle')}Choose from this phone’s contacts</button><p class="hint" style="margin:8px 0 16px">Your browser will ask for permission first.</p>` : ''}
      <div class="field"><label for="vcf">Upload a contacts file (.vcf)</label><input class="input" id="vcf" type="file" accept=".vcf,text/vcard,text/x-vcard">
      <p class="hint">Export a vCard from Google Contacts, iPhone/iCloud or Outlook. The file is read on your device.</p></div>`,
    footer: '<button class="btn btn-secondary" data-close>Close</button>',
    onMount(d, close) {
      d.querySelector('#vcf').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        if (f.size > 5 * 1024 * 1024) { toast('That file is too large (max 5 MB).', 'error'); return; }
        const people = parseVcf(await f.text());
        close();
        setTimeout(() => importReview(people), 50);
      });
      const pick = d.querySelector('[data-picker]');
      if (pick) pick.addEventListener('click', async () => {
        try {
          const res = await navigator.contacts.select(['name', 'tel', 'email'], { multiple: true });
          const people = res.map((c) => ({ name: (c.name && c.name[0]) || '', phone: (c.tel && c.tel[0]) || '', email: (c.email && c.email[0]) || '', birthday: '' })).filter((p) => p.name);
          close();
          setTimeout(() => importReview(people), 50);
        } catch { toast('Contact access was not granted.', 'error'); }
      });
    },
  });
}

async function init() {
  const app = $('#app');
  app.innerHTML = `
    <header class="page-head circle-head">
      <div><p class="eyebrow">${icon('circle')}Only you can see this</p><h1>My Circle</h1><p>The people you want to stay close to — family, friends, partner, colleagues and everyone in between.</p></div>
      <div class="page-actions">
        <button class="btn btn-secondary" data-import>${icon('upload')}Import</button>
        <button class="btn btn-primary" data-add>${icon('plus')}Add a person</button>
      </div>
    </header>
    <div class="circle-tools">
      <div class="field"><label for="search" class="sr-only">Search your circle</label>
        <input class="input search" id="search" type="search" placeholder="Search by name, phone or email" autocomplete="off"></div>
      <div class="field"><label for="sort" class="sr-only">Sort people</label>
        <select class="select" id="sort">${Object.entries(SORTS).map(([k, [label]]) => `<option value="${k}" ${state.sort === k ? 'selected' : ''}>Sort: ${label}</option>`).join('')}</select></div>
    </div>
    <div class="chips scroll" id="group-chips" role="group" aria-label="Filter by group"></div>
    <div class="circle-meta"><span class="muted" id="count" aria-live="polite"></span>
      <label class="check"><input type="checkbox" id="archived"><span>Show archived</span></label></div>
    <div id="people"></div>`;
  await renderChips();
  loadPeople();

  let t;
  $('#search').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim(); loadPeople(); }, 250); });
  $('#archived').addEventListener('change', (e) => { state.archived = e.target.checked; loadPeople(); });
  $('#sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    try { localStorage.setItem('kindred-circle-sort', state.sort); } catch { /* storage unavailable */ }
    loadPeople();
  });
  app.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (chip) {
      state.categoryId = chip.dataset.cat ? Number(chip.dataset.cat) : null;
      document.querySelectorAll('[data-cat]').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
      loadPeople();
    }
    if (e.target.closest('[data-manage]')) manageGroups();
    if (e.target.closest('[data-import]')) importDialog();
    if (e.target.closest('[data-add]')) quickAddPerson({ presetCategoryId: state.categoryId, onSaved: async () => { await renderChips(); loadPeople(); } });
  });
}

initShell({ active: 'circle' }).then(init).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
