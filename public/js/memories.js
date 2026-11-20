// Memories: a personal collection (grid or timeline), filters, a memory opened like a post, and gentle patterns.
import { api, qs } from './api.js';
import { initShell } from './shell.js';
import { icon } from './icons.js';
import { $, $$, esc, avatar, fmtYmd, params, loadingHtml, errorHtml, emptyHtml, illustration, toast, toastError, confirmDialog, openModal, INTERACTION_TYPES } from './ui.js';
import { memoryForm, getContacts, MEMORY_TYPES } from './forms.js';

const MEMORY_ICONS = { conversation: 'chat', meeting: 'users', event: 'calendar', experience: 'sparkle', achievement: 'star', gift: 'gift', milestone: 'star', plan: 'calendar', other: 'memory' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const saved = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const state = { contactId: '', type: '', q: '', view: saved('kindred-mem-view', 'grid'), memories: [], all: [] };

const filtered = () => state.all.filter((m) => !state.type || m.memory_type === state.type);
const followHtml = (m) => (m.follow_up_date && !m.follow_up_done ? `<span class="tag tag-accent">${icon('bell')}Follow up ${esc(fmtYmd(m.follow_up_date, { year: false }))}</span>` : '');

function cardHtml(m, i) {
  return `<button type="button" class="mem-card ${m.image_path ? 'has-photo' : `is-text t-${esc(m.memory_type)}`}" data-open="${m.id}" style="animation-delay:${Math.min(i, 12) * 30}ms"
      aria-label="${esc(m.title)}, ${esc(fmtYmd(m.memory_date))}${m.contact_name ? `, with ${esc(m.contact_name)}` : ''}">
    ${m.image_path ? `<span class="mem-media"><img class="photo" src="${esc(m.image_path)}" alt="" loading="lazy" decoding="async"></span>` : `<span class="mem-icon">${icon(MEMORY_ICONS[m.memory_type] || 'memory')}</span>`}
    <span class="mem-body">
      <span class="mem-type">${esc(MEMORY_TYPES[m.memory_type] || 'Memory')}</span>
      <strong>${esc(m.title)}</strong>
      ${m.description && !m.image_path ? `<span class="mem-desc">${esc(m.description)}</span>` : ''}
      <span class="mem-foot">${m.contact_name ? `${avatar(m.contact_name, m.contact_picture, 'xs', m.contact_avatar_seed)}<span>${esc(m.contact_name.split(' ')[0])}</span><span aria-hidden="true">·</span>` : ''}<span>${esc(fmtYmd(m.memory_date))}</span></span>
    </span>
  </button>`;
}

function timelineHtml(list) {
  const groups = [];
  for (const m of list) {
    const [y, mo] = m.memory_date.slice(0, 7).split('-').map(Number);
    const key = `${y}-${mo}`;
    if (!groups.length || groups[groups.length - 1].key !== key) groups.push({ key, label: `${MONTHS[mo - 1]} ${y}`, items: [] });
    groups[groups.length - 1].items.push(m);
  }
  return `<div class="mem-timeline">${groups.map((g) => `
    <section class="tl-month" aria-label="${esc(g.label)}"><h3 class="tl-label">${esc(g.label)}</h3>
      <ol class="tl-items">${g.items.map((m) => `<li class="tl-item">
        <span class="tl-day" aria-hidden="true"><b>${Number(m.memory_date.slice(8, 10))}</b></span>
        <button type="button" class="tl-card" data-open="${m.id}" aria-label="${esc(m.title)}, ${esc(fmtYmd(m.memory_date))}">
          ${m.image_path ? `<span class="tl-media"><img class="photo" src="${esc(m.image_path)}" alt="" loading="lazy" decoding="async"></span>` : `<span class="tl-media is-type">${icon(MEMORY_ICONS[m.memory_type] || 'memory')}</span>`}
          <span class="tl-body"><span class="tag tag-accent">${esc(MEMORY_TYPES[m.memory_type] || 'Memory')}</span> ${followHtml(m)}
            <strong>${esc(m.title)}</strong>
            ${m.description ? `<span class="mem-desc">${esc(m.description)}</span>` : ''}
            ${m.contact_name ? `<span class="mem-foot">${avatar(m.contact_name, m.contact_picture, 'xs', m.contact_avatar_seed)}With ${esc(m.contact_name)}</span>` : m.category_name ? `<span class="mem-foot">${esc(m.category_name)}</span>` : ''}</span>
        </button></li>`).join('')}</ol></section>`).join('')}</div>`;
}

function renderList() {
  const box = $('#mem-list');
  const list = filtered();
  state.memories = list;
  const filtering = state.q || state.contactId || state.type;
  $('#mem-count').textContent = state.all.length ? `${list.length} ${list.length === 1 ? 'memory' : 'memories'}` : '';
  if (!list.length) {
    box.innerHTML = filtering
      ? `<div class="panel">${emptyHtml({ iconName: 'search', title: 'No memories match', text: 'Try someone else, another type, or clear the search.', action: '<button class="btn btn-secondary" data-clear>Clear filters</button>' })}</div>`
      : `<div class="empty-card big">${illustration('selfie', { cls: 'empty-art' })}<div><h3>Your collection starts here</h3>
          <p>A good conversation, a gift, news someone shared, something they were planning. Add a photo if you have one, and a date to follow up — Kindred will remind you to ask how it went.</p>
          <button class="btn btn-primary" data-new>${icon('plus')}Save your first memory</button></div></div>`;
    return;
  }
  box.innerHTML = state.view === 'timeline' ? timelineHtml(list) : `<div class="mem-grid">${list.map(cardHtml).join('')}</div>`;
}

async function loadMemories() {
  const box = $('#mem-list');
  box.innerHTML = loadingHtml();
  try {
    const { memories } = await api.get(`/memories${qs({ contact_id: state.contactId, q: state.q })}`);
    state.all = memories;
    renderList();
  } catch (err) { box.innerHTML = errorHtml(err); $('#retry').onclick = loadMemories; }
}

/** Opens one memory like a post: big picture, who, when, what. */
function openMemory(m) {
  openModal({
    title: MEMORY_TYPES[m.memory_type] || 'Memory',
    wide: true,
    body: `<article class="post">
      ${m.image_path ? `<div class="post-media"><img class="photo" src="${esc(m.image_path)}" alt="Photo: ${esc(m.title)}"></div>` : ''}
      <div class="post-body">
        ${m.contact_name ? `<a class="post-who" href="contact-profile.html?id=${m.contact_id}">${avatar(m.contact_name, m.contact_picture, 'sm', m.contact_avatar_seed)}<strong>${esc(m.contact_name)}</strong></a>` : m.category_name ? `<p class="post-who"><strong>${esc(m.category_name)}</strong></p>` : ''}
        <h3 class="post-title">${esc(m.title)}</h3>
        <p class="subtle">${icon('calendar')} ${esc(fmtYmd(m.memory_date))}${m.follow_up_date ? (m.follow_up_done ? ' · followed up' : ` · check in on ${esc(fmtYmd(m.follow_up_date, { year: false }))}`) : ''}</p>
        ${m.description ? `<p class="post-text">${esc(m.description)}</p>` : ''}
        ${m.notes ? `<details class="more"><summary>${icon('info')}Private notes</summary><p>${esc(m.notes)}</p></details>` : ''}
      </div></article>`,
    footer: `<button class="btn btn-danger" data-del="${m.id}" style="margin-right:auto">${icon('trash')}Delete</button><button class="btn btn-secondary" data-close>Close</button><button class="btn btn-primary" data-edit="${m.id}">${icon('edit')}Edit</button>`,
    onMount(d, close) {
      d.querySelector('[data-edit]').onclick = () => { close(); setTimeout(() => memoryForm({ memory: m, onSaved: () => { toast('Memory updated'); loadMemories(); } }), 50); };
      d.querySelector('[data-del]').onclick = async () => {
        close();
        if (await confirmDialog({ title: 'Delete this memory?', message: 'This can’t be undone.', confirmText: 'Delete', danger: true })) {
          try { await api.del(`/memories/${m.id}`); toast('Memory deleted'); } catch (err) { toastError(err); }
          loadMemories();
        }
      };
    },
  });
}

async function loadInsights() {
  const box = $('#insights');
  try {
    const d = await api.get('/insights');
    const max = Math.max(1, ...d.months.map((m) => m.count));
    const types = Object.entries(d.by_type).filter(([, n]) => n > 0);
    box.innerHTML = `
      <div class="grid-2">
        <section class="panel">
          <h2>Conversations you recorded</h2>
          <p class="muted">${esc(d.note)}</p>
          <div class="bars" role="img" aria-label="${esc(d.months.map((m) => `${m.label}: ${m.count}`).join(', '))}">
            ${d.months.map((m) => `<div class="bar"><b>${m.count}</b><div class="fill ${m.count ? '' : 'zero'}" style="height:${Math.max(4, (m.count / max) * 120)}px"></div><span>${esc(m.label)}</span></div>`).join('')}
          </div>
        </section>
        <div class="stack">
          <section class="panel"><div class="stats" style="grid-template-columns:repeat(2,minmax(0,1fr))">
            <div class="stat"><b>${d.people_last_30_days}</b><span>people you connected with in the last 30 days</span></div>
            <div class="stat"><b>${d.by_type.in_person || 0}</b><span>times you met in person in the last 6 months</span></div></div></section>
          ${types.length ? `<section class="panel"><h2>How you connected</h2><ul class="list">${types.map(([k, n]) => `<li><div class="grow">${esc(INTERACTION_TYPES[k])}</div><strong>${n}</strong></li>`).join('')}</ul></section>` : ''}
          <section class="panel"><h2>Patterns</h2>${d.patterns.length ? `<ul class="list">${d.patterns.map((p) => `<li>${icon('info')}<span class="grow">${esc(p)}</span></li>`).join('')}</ul>`
            : '<p class="muted">Record a few more conversations to see gentle patterns, like when you tend to catch up.</p>'}</section>
        </div>
      </div>`;
  } catch (err) { box.innerHTML = errorHtml(err, 'ins-retry'); $('#ins-retry').onclick = loadInsights; }
}

function setView(v) {
  state.view = v;
  try { if (v !== 'patterns') localStorage.setItem('kindred-mem-view', v); } catch { /* storage unavailable */ }
  $$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  const patterns = v === 'patterns';
  $('#p-mem').hidden = patterns;
  $('#p-ins').hidden = !patterns;
  if (patterns) { if (!$('#insights').dataset.loaded) { $('#insights').dataset.loaded = '1'; loadInsights(); } } else renderList();
}

async function init() {
  const contacts = await getContacts().catch(() => []);
  $('#app').innerHTML = `
    <header class="page-head mem-head">
      <div><p class="eyebrow">${icon('memory')}Private to you</p><h1>Memories</h1><p>The moments that matter — the conversations, plans, gifts and good news worth keeping.</p></div>
      <div class="page-actions"><button class="btn btn-primary btn-lg" data-new>${icon('plus')}Save a memory</button></div>
    </header>
    <div class="mem-toolbar">
      <div class="seg" role="group" aria-label="View">
        <button type="button" data-view="grid" aria-pressed="${state.view === 'grid'}">${icon('grid')}Collection</button>
        <button type="button" data-view="timeline" aria-pressed="${state.view === 'timeline'}">${icon('timeline')}Timeline</button>
        <button type="button" data-view="patterns" aria-pressed="false">${icon('chart')}Patterns</button>
      </div>
      <span class="muted" id="mem-count" aria-live="polite"></span>
    </div>
    <section id="p-mem" aria-label="Your memories">
      <div class="mem-filters">
        <label for="m-q" class="sr-only">Search memories</label><input class="input search" id="m-q" type="search" placeholder="Search your memories">
        <label for="m-person" class="sr-only">Person</label><select class="select" id="m-person"><option value="">Everyone</option>${contacts.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
        <label for="m-type" class="sr-only">Type of memory</label><select class="select" id="m-type"><option value="">All kinds of moments</option>${Object.entries(MEMORY_TYPES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
      </div>
      <div id="mem-list"></div>
    </section>
    <section id="p-ins" aria-label="Patterns" hidden><div id="insights">${loadingHtml()}</div></section>`;

  $('#m-person').onchange = (e) => { state.contactId = e.target.value; loadMemories(); };
  $('#m-type').onchange = (e) => { state.type = e.target.value; renderList(); };
  let t;
  $('#m-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim(); loadMemories(); }, 250); };
  $('#app').addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) memoryForm({ onSaved: () => { toast('Memory saved'); loadMemories(); } });
    const v = e.target.closest('[data-view]');
    if (v) setView(v.dataset.view);
    if (e.target.closest('[data-clear]')) {
      Object.assign(state, { contactId: '', type: '', q: '' });
      $('#m-person').value = ''; $('#m-type').value = ''; $('#m-q').value = '';
      loadMemories();
    }
    const op = e.target.closest('[data-open]');
    if (op) openMemory(state.all.find((m) => m.id === Number(op.dataset.open)));
  });
  await loadMemories();
  const openId = Number(params().get('open'));
  const m = openId && state.all.find((x) => x.id === openId);
  if (m) openMemory(m);
}

initShell({ active: 'memories' }).then(init).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
