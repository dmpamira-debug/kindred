// Memories (photo grid) and Patterns.
import { api, qs } from './api.js';
import { initShell } from './shell.js';
import { icon } from './icons.js';
import { $, esc, avatar, fmtYmd, loadingHtml, errorHtml, emptyHtml, toastError, confirmDialog, openModal, INTERACTION_TYPES } from './ui.js';
import { photo } from './photos.js';
import { memoryForm, getContacts, MEMORY_TYPES } from './forms.js';

const state = { contactId: '', q: '', memories: [] };

async function loadMemories() {
  const box = $('#mem-list');
  box.innerHTML = loadingHtml();
  try {
    const { memories } = await api.get(`/memories${qs({ contact_id: state.contactId, q: state.q })}`);
    state.memories = memories;
    if (!memories.length) {
      box.innerHTML = `<div class="panel">${emptyHtml({ iconName: 'memory', title: state.q || state.contactId ? 'No memories match' : 'Keep the moments that matter', text: state.q || state.contactId ? 'Try someone else or clear the search.' : 'A good conversation, a gift, news someone shared, something they were planning. Add a date to follow up and Kindred will remind you to ask how it went.', action: state.q || state.contactId ? '' : `<button class="btn btn-primary" data-new>${icon('plus')}Save a memory</button>` })}</div>`;
      return;
    }
    // Instagram-style grid: your own photo when there is one, otherwise a text tile (never a stock photo).
    box.innerHTML = `<div class="mem-grid">${memories.map((m, i) => `
      <button type="button" class="mem-tile ${m.image_path ? 'has-photo' : ''}" data-open="${m.id}" style="animation-delay:${Math.min(i, 11) * 30}ms" aria-label="${esc(m.title)}, ${esc(fmtYmd(m.memory_date))}">
        ${m.image_path ? `<img class="photo" src="${esc(m.image_path)}" alt="" loading="lazy" decoding="async">` : ''}
        <span class="mem-text"><strong>${esc(m.title)}</strong><span>${esc(fmtYmd(m.memory_date))}${m.contact_name ? `, ${esc(m.contact_name.split(' ')[0])}` : ''}</span></span>
      </button>`).join('')}</div>`;
  } catch (err) { box.innerHTML = errorHtml(err); $('#retry').onclick = loadMemories; }
}

/** Opens one memory like a post: big picture, who, when, what. */
function openMemory(m) {
  openModal({
    title: MEMORY_TYPES[m.memory_type],
    wide: true,
    body: `<article class="post">
      ${m.image_path ? `<div class="post-media"><img class="photo" src="${esc(m.image_path)}" alt="Photo: ${esc(m.title)}"></div>` : ''}
      <div class="post-body">
        ${m.contact_name ? `<a class="post-who" href="/pages/contact-profile.html?id=${m.contact_id}">${avatar(m.contact_name, m.contact_picture, 'sm', m.contact_avatar_seed)}<strong>${esc(m.contact_name)}</strong></a>` : m.category_name ? `<p class="post-who"><strong>${esc(m.category_name)}</strong></p>` : ''}
        <h3>${esc(m.title)}</h3>
        <p class="subtle">${esc(fmtYmd(m.memory_date))}${m.follow_up_date ? (m.follow_up_done ? ', followed up' : `, check in on ${esc(fmtYmd(m.follow_up_date, { year: false }))}`) : ''}</p>
        ${m.description ? `<p>${esc(m.description)}</p>` : ''}
        ${m.notes ? `<details><summary class="muted">Private notes</summary><p>${esc(m.notes)}</p></details>` : ''}
      </div></article>`,
    footer: `<button class="btn btn-quiet" data-del="${m.id}" style="margin-right:auto">${icon('trash')}Delete</button><button class="btn btn-secondary" data-close>Close</button><button class="btn btn-primary" data-edit="${m.id}">${icon('edit')}Edit</button>`,
    onMount(d, close) {
      d.querySelector('[data-edit]').onclick = () => { close(); setTimeout(() => memoryForm({ memory: m, onSaved: loadMemories }), 50); };
      d.querySelector('[data-del]').onclick = async () => {
        close();
        if (await confirmDialog({ title: 'Delete this memory?', message: 'This can’t be undone.', confirmText: 'Delete', danger: true })) {
          await api.del(`/memories/${m.id}`).catch(toastError);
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
      <p class="muted">${esc(d.note)}</p>
      <h3>Conversations you recorded</h3>
      <div class="bars" role="img" aria-label="${esc(d.months.map((m) => `${m.label}: ${m.count}`).join(', '))}">
        ${d.months.map((m) => `<div class="bar"><b>${m.count}</b><div class="fill ${m.count ? '' : 'zero'}" style="height:${Math.max(4, (m.count / max) * 120)}px"></div><span>${esc(m.label)}</span></div>`).join('')}
      </div>
      <div class="stats" style="margin-top:var(--space-5)">
        <div class="stat"><b>${d.people_last_30_days}</b><span>people you connected with in the last 30 days</span></div>
        <div class="stat"><b>${d.by_type.in_person || 0}</b><span>in-person times in the last 6 months</span></div>
      </div>
      ${types.length ? `<h3 style="margin-top:var(--space-5)">How you connected</h3><ul class="list">${types.map(([k, n]) => `<li><div class="grow">${esc(INTERACTION_TYPES[k])}</div><strong>${n}</strong></li>`).join('')}</ul>` : ''}
      ${d.patterns.length ? `<h3 style="margin-top:var(--space-5)">Patterns</h3><ul class="list">${d.patterns.map((p) => `<li>${icon('info')}<span class="grow">${esc(p)}</span></li>`).join('')}</ul>`
        : '<p class="muted" style="margin-top:var(--space-4)">Record a few more conversations to see gentle patterns, like when you tend to catch up.</p>'}`;
  } catch (err) { box.innerHTML = errorHtml(err, 'ins-retry'); $('#ins-retry').onclick = loadInsights; }
}

async function init() {
  const contacts = await getContacts().catch(() => []);
  $('#app').innerHTML = `
    <div class="page-banner scrim-bottom">${photo('memories', { eager: true })}<p class="banner-text"><strong>The moments that matter</strong><span>Private to you</span></p></div>
    <header class="page-head"><div><h1>Memories</h1><p>Moments you want to remember.</p></div>
      <div class="page-actions"><button class="btn btn-primary" data-new>${icon('plus')}Save a memory</button></div></header>
    <div class="tabs" role="tablist" aria-label="Memories">
      <button role="tab" id="t-mem" aria-controls="p-mem" aria-selected="true" data-mtab="mem">${icon('memory')} Memories</button>
      <button role="tab" id="t-ins" aria-controls="p-ins" aria-selected="false" data-mtab="ins">${icon('info')} Patterns</button>
    </div>
    <section id="p-mem" role="tabpanel" aria-labelledby="t-mem">
      <div class="filter-row">
        <label for="m-person" class="sr-only">Person</label><select class="select" id="m-person"><option value="">Everyone</option>${contacts.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
        <label for="m-q" class="sr-only">Search memories</label><input class="input search" id="m-q" type="search" placeholder="Search memories">
      </div>
      <div id="mem-list"></div>
    </section>
    <section id="p-ins" role="tabpanel" aria-labelledby="t-ins" hidden><div id="insights">${loadingHtml()}</div></section>`;
  document.querySelectorAll('[data-mtab]').forEach((t) => t.addEventListener('click', () => {
    const ins = t.dataset.mtab === 'ins';
    document.querySelectorAll('[data-mtab]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    $('#p-mem').hidden = ins;
    $('#p-ins').hidden = !ins;
  }));
  $('#m-person').onchange = (e) => { state.contactId = e.target.value; loadMemories(); };
  let t;
  $('#m-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim(); loadMemories(); }, 250); };
  $('#app').addEventListener('click', async (e) => {
    if (e.target.closest('[data-new]')) memoryForm({ onSaved: loadMemories });
    const op = e.target.closest('[data-open]');
    if (op) openMemory(state.memories.find((m) => m.id === Number(op.dataset.open)));
  });
  loadMemories();
  loadInsights();
}

initShell({ active: 'memories' }).then(init).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
