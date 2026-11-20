// A single person's profile: facts the user recorded, plus clearly labelled suggestions.
import { api, qs } from './api.js';
import { initShell, setTitle } from './shell.js';
import { photo, kindPhoto, banner } from './photos.js';
import { icon } from './icons.js';
import {
  $, esc, avatar, ago, fmtYmd, fmtDateTime, ymdParts, inDays, loadingHtml, errorHtml, emptyHtml, openModal, confirmDialog, toast, toastError,
  busy, params, formData, showErrors, attachMenu, copyText, FREQUENCIES, METHODS, INTERACTION_TYPES, INITIATORS, micButton, wireMics, numberDialog,
} from './ui.js';
import { getCategories, logInteraction, reminderForm, memoryForm, dateForm, reachOut, pictureDialog, MEMORY_TYPES } from './forms.js';

const id = Number(params().get('id'));
let data = null;
const seenStarters = [];

async function load() {
  const app = $('#app');
  if (!id) { app.innerHTML = emptyHtml({ iconName: 'search', title: 'Choose someone from your circle', action: '<a class="btn btn-primary" href="circle.html">Open People</a>' }); return; }
  if (!data) app.innerHTML = loadingHtml();
  try {
    data = await api.get(`/contacts/${id}`);
  } catch (err) {
    app.innerHTML = err.status === 404
      ? emptyHtml({ iconName: 'search', title: 'This person isn’t in your circle', text: 'They may have been deleted.', action: '<a class="btn btn-primary" href="circle.html">Back to People</a>' })
      : errorHtml(err);
    const r = $('#retry');
    if (r) r.addEventListener('click', load);
    return;
  }
  document.title = `${data.contact.name} · Kindred`;
  setTitle(data.contact.name);
  render();
}

function factRow(label, value) {
  return value ? `<li><div class="grow"><span class="meta">${esc(label)}</span><span class="title" style="font-weight:400">${value}</span></div></li>` : '';
}

function render() {
  const { contact: c, interactions, important_dates: dates, memories, reminders, insights } = data;
  const app = $('#app');
  const freqOptions = `<option value="">Group default (${esc((FREQUENCIES.find(([d]) => d === c.category_frequency) || [0, `every ${c.category_frequency || 30} days`])[1].toLowerCase())})</option>
    ${FREQUENCIES.map(([d, l]) => `<option value="${d}" ${d === c.preferred_contact_frequency ? 'selected' : ''}>${l}</option>`).join('')}
    ${c.preferred_contact_frequency && !FREQUENCIES.some(([d]) => d === c.preferred_contact_frequency) ? `<option value="${c.preferred_contact_frequency}" selected>Every ${c.preferred_contact_frequency} days</option>` : ''}
    <option value="custom">Custom…</option>`;

  const kind = (c.categories[0] && c.categories[0].kind) || 'other';
  app.innerHTML = `
    <div class="profile-cover scrim-bottom">${banner(kindPhoto(kind, c.id))}<a class="cover-back" href="circle.html" aria-label="Back to My Circle">${icon('back')}</a></div>
    <section class="profile-card" aria-label="${esc(c.name)}">
      <div class="pf-top">
        <button class="pf-avatar" style="view-transition-name:person-${c.id}" data-photo aria-label="Change picture">${avatar(c.name, c.profile_picture, 'xl', c.avatar_seed)}<span class="pf-cam">${icon('camera')}</span></button>
        <div class="pf-id">
          <h1 class="profile-name">${esc(c.name)}
            <button class="icon-btn pf-star" data-priority aria-pressed="${Boolean(c.is_priority)}" aria-label="${c.is_priority ? 'Marked as close to you' : 'Mark as close to you'}" title="Close to you">${icon(c.is_priority ? 'starFill' : 'star')}</button></h1>
          <div class="pf-tags">${c.categories.length ? c.categories.map((x) => `<span class="tag tag-sage">${esc(x.name)}</span>`).join('') : '<span class="tag">No group</span>'}
            ${c.birthday ? `<span class="tag tag-accent">${icon('cake')}${esc(fmtYmd(c.birthday, { year: false }))}</span>` : ''}</div>
          <p class="profile-sub">${c.last_interaction_at ? `Last talked ${esc(ago(c.last_interaction_at))}` : 'No conversations saved yet'}${c.last_met_at ? ` · last met ${esc(ago(c.last_met_at))}` : ''}</p>
        </div>
        <div class="profile-stats">
          <div><b>${interactions.length}</b><span>talks</span></div>
          <div><b>${memories.length}</b><span>memories</span></div>
          <div><b>${dates.length}</b><span>dates</span></div>
        </div>
      </div>
      <div class="profile-actions">
        <button class="btn btn-primary" data-reach>${icon('message')}Message or call</button>
        <button class="btn btn-secondary" data-log>${icon('check')}Log a conversation</button>
        <span class="menu-wrap"><button class="btn btn-secondary" data-more aria-label="More options">${icon('more')}</button></span>
      </div>
    </section>
    ${params().get('new') ? `<div class="banner info">${icon('sparkle')} ${esc(c.name)} is in your circle. Add a birthday or phone number whenever you like — it’s all optional.</div>` : ''}

    <div class="grid-2">
      <div class="stack">
        <section class="panel" aria-labelledby="st-h">
          <div class="panel-head"><h2 id="st-h">Not sure what to say?</h2>
            <div class="chips" role="group" aria-label="Tone"><button class="chip" aria-pressed="true" data-depth="light">Light</button><button class="chip" aria-pressed="false" data-depth="meaningful">Meaningful</button></div></div>
          <div id="starter"><div class="starter-card on-photo is-intro">${photo(kindPhoto(kind, c.id + 1), { sizes: '(min-width: 1000px) 55vw, 100vw' })}
            <p class="starter-intro">Get an idea for what to say to ${esc(c.name.split(' ')[0])}.</p>
            <div><button class="btn btn-light" data-starter>${icon('sparkle')}Suggest something</button></div></div></div>
        </section>

        <section class="panel" aria-labelledby="tl-h">
          <div class="panel-head"><h2 id="tl-h">Times you talked</h2><button class="btn btn-secondary btn-sm" data-log>${icon('plus')}Add</button></div>
          ${interactions.length ? `<ul class="timeline">${interactions.map((i) => `<li>
              <div class="btn-row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start">
                <div><strong>${esc(INTERACTION_TYPES[i.interaction_type])}</strong>${i.is_meaningful ? ' <span class="tag tag-ok">Meaningful</span>' : ''}
                  <div class="meta subtle">${esc(fmtDateTime(i.interaction_date))}${i.initiated_by !== 'unknown' ? `, ${esc(INITIATORS[i.initiated_by].replace(/^(?!I )./, (ch) => ch.toLowerCase()))}` : ''}</div>
                  ${i.description ? `<p style="margin:4px 0 0">${esc(i.description)}</p>` : ''}</div>
                <button class="icon-btn" data-del-int="${i.id}" aria-label="Delete this record">${icon('trash')}</button></div></li>`).join('')}</ul>`
            : `<p class="muted">Record calls, messages and visits to see your history together. Kindred never reads your messages.</p>`}
        </section>

        <section class="panel" aria-labelledby="mm-h">
          <div class="panel-head"><h2 id="mm-h">Shared memories</h2><button class="btn btn-secondary btn-sm" data-memory>${icon('plus')}Add</button></div>
          ${memories.length ? `<div class="mem-grid">${memories.map((m, i) => `
            <button type="button" class="mem-tile ${m.image_path ? 'has-photo' : ''}" data-edit-mem="${m.id}" style="animation-delay:${Math.min(i, 11) * 30}ms" aria-label="${esc(m.title)}, ${esc(fmtYmd(m.memory_date))}. Edit">
              ${m.image_path ? `<img class="photo" src="${esc(m.image_path)}" alt="" loading="lazy" decoding="async">` : ''}
              <span class="mem-text"><strong>${esc(m.title)}</strong><span>${esc(fmtYmd(m.memory_date))}</span></span></button>`).join('')}</div>`
            : '<p class="muted">Gifts, milestones, plans they mentioned, funny moments — keep them here.</p>'}
        </section>
      </div>

      <div class="stack">
        <section class="panel" aria-labelledby="kt-h">
          <h2 id="kt-h">How often to keep in touch</h2>
          <div class="field"><label for="freq">I’d like to talk</label><select class="select" id="freq">${freqOptions}</select></div>
          <div class="field"><label for="method">Usually by</label><select class="select" id="method">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}" ${k === c.preferred_contact_method ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
          <button class="btn btn-secondary btn-block" data-reminder>${icon('bell')}Set a reminder</button>
          ${reminders.length ? `<ul class="list" style="margin-top:var(--space-3)">${reminders.map((r) => `<li>${icon('bell')}<div class="grow"><span class="title">${esc(r.title)}</span><span class="meta">${esc(fmtDateTime(r.reminder_date))}</span></div><button class="btn btn-quiet btn-sm" data-done-rem="${r.id}">Done</button></li>`).join('')}</ul>` : ''}
        </section>

        <section class="panel" aria-labelledby="ab-h">
          <div class="panel-head"><h2 id="ab-h">About ${esc(c.name.split(' ')[0])}</h2><button class="btn btn-quiet btn-sm" data-edit>${icon('edit')}Edit</button></div>
          <ul class="list">
            ${factRow('Phone', c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>` : '')}
            ${factRow('Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '')}
            ${factRow('Birthday', c.birthday ? esc(fmtYmd(c.birthday, { year: Boolean(c.birthday_has_year) })) : '')}
            ${factRow('Interests', esc(c.interests || ''))}
            ${factRow('Things to ask about', esc(c.conversation_topics || ''))}
            ${factRow('Private notes', c.notes ? esc(c.notes).replace(/\n/g, '<br>') : '')}
          </ul>
          ${!c.phone && !c.email && !c.birthday && !c.notes && !c.interests ? '<p class="muted">Nothing added yet. A phone number lets you call or WhatsApp from here; interests help with conversation ideas.</p>' : ''}
        </section>

        <section class="panel" aria-labelledby="dt-h">
          <div class="panel-head"><h2 id="dt-h">Important dates</h2><button class="btn btn-quiet btn-sm" data-date>${icon('plus')}Add</button></div>
          ${dates.length ? `<ul class="list">${dates.map((d) => {
            const p = d.next ? ymdParts(d.next.date) : ymdParts(d.event_date);
            return `<li><span class="date-badge"><b>${p.day}</b><span>${p.month}</span></span><div class="grow"><span class="title">${esc(d.title)}</span><span class="meta">${d.next && d.next.daysAway >= 0 ? esc(inDays(d.next.daysAway)) : 'Past'}</span></div>
              ${d.date_type !== 'birthday' ? `<button class="icon-btn" data-del-date="${d.id}" aria-label="Delete ${esc(d.title)}">${icon('trash')}</button>` : ''}</li>`;
          }).join('')}</ul>` : '<p class="muted">Add a birthday (Edit above), anniversary or event.</p>'}
        </section>

        <section class="panel" aria-labelledby="in-h">
          <h2 id="in-h">What you’ve noticed</h2>
          ${insights.insights.length ? `<ul class="list">${insights.insights.map((x) => `<li>${icon('info')}<div class="grow"><span class="title" style="font-weight:400">${esc(x.text)}</span><span class="meta">${esc(x.basis)}</span></div></li>`).join('')}</ul>`
            : '<p class="muted">As you record a few conversations (and who reached out), you’ll see gentle patterns here.</p>'}
          <p class="subtle" style="margin:var(--space-3) 0 0">${esc(insights.note)} No scores, no rankings.</p>
        </section>
      </div>
    </div>`;

  wire();
}

async function patch(body, message = 'Saved') {
  try {
    await api.patch(`/contacts/${id}`, body);
    toast(message);
    await load();
  } catch (err) { toastError(err); }
}

async function showStarter(depth) {
  const box = $('#starter');
  box.innerHTML = loadingHtml('Thinking of something…');
  try {
    const { starter } = await api.get(`/starters${qs({ contact_id: id, depth, exclude: seenStarters.slice(-30) })}`);
    seenStarters.push(starter.text);
    box.innerHTML = `
      <div class="starter-card on-photo">${photo(kindPhoto((data.contact.categories[0] || {}).kind || 'other', seenStarters.length), { sizes: '(min-width: 1000px) 55vw, 100vw' })}<blockquote>${esc(starter.text)}</blockquote>
        <p class="why"><span class="tag">${starter.source === 'personal' ? 'From your notes' : 'Suggestion'}</span> ${esc(starter.basis)}</p></div>
      <div class="btn-row" style="margin-top:var(--space-3)">
        <button class="btn btn-primary btn-sm" data-send>${icon('message')}Use this</button>
        <button class="btn btn-secondary btn-sm" data-starter>${icon('sparkle')}Another idea</button>
        <button class="btn btn-quiet btn-sm" data-copy>${icon('copy')}Copy</button>
        <button class="btn btn-quiet btn-sm" data-save>${icon('star')}Save</button>
      </div>`;
    box.querySelector('[data-send]').onclick = () => reachOut(data.contact, { text: starter.text, onLogged: load });
    box.querySelector('[data-copy]').onclick = () => copyText(starter.text);
    box.querySelector('[data-save]').onclick = async (e) => {
      try { await api.post('/starters/saved', { text: starter.text, contact_id: id, is_useful: true }); toast('Saved to your conversation ideas'); e.target.closest('button').disabled = true; } catch (err) { toastError(err); }
    };
  } catch (err) {
    box.innerHTML = errorHtml(err, 'starter-retry');
    $('#starter-retry').onclick = () => showStarter(depth);
  }
}

function editDetails() {
  const c = data.contact;
  getCategories().then((categories) => openModal({
    title: `Edit ${c.name}`,
    wide: true,
    body: `<form id="ed-form" class="form-grid" novalidate>
      <div class="field span-2"><label for="ed-name">Name</label><input class="input" id="ed-name" name="name" maxlength="120" value="${esc(c.name)}"></div>
      <fieldset class="field span-2" style="border:0;padding:0;margin:0 0 var(--space-4)"><legend style="font-weight:700;margin-bottom:8px">Groups</legend>
        <div class="chips">${categories.map((x) => `<label class="chip"><input type="checkbox" name="category_ids" value="${x.id}" data-multi ${c.categories.some((y) => y.id === x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('')}</div></fieldset>
      <div class="field"><label for="ed-phone">Phone</label><input class="input" id="ed-phone" name="phone" type="tel" value="${esc(c.phone || '')}" placeholder="+250 7…"></div>
      <div class="field"><label for="ed-email">Email</label><input class="input" id="ed-email" name="email" type="email" value="${esc(c.email || '')}"></div>
      <div class="field"><label for="ed-bday">Birthday</label><input class="input" id="ed-bday" name="birthday" type="date" value="${esc(c.birthday || '')}"></div>
      <div class="field"><span class="label">&nbsp;</span><label class="check"><input type="checkbox" id="ed-noyear" ${c.birthday && !c.birthday_has_year ? 'checked' : ''}><span>I don’t know the year</span></label></div>
      <div class="field span-2"><label for="ed-int">Interests</label><input class="input" id="ed-int" name="interests" maxlength="1000" value="${esc(c.interests || '')}" placeholder="e.g. football, cooking, gospel music"><p class="hint">Separate with commas. Used for conversation ideas.</p></div>
      <div class="field span-2"><label for="ed-top">Things to ask about</label><input class="input" id="ed-top" name="conversation_topics" maxlength="1000" value="${esc(c.conversation_topics || '')}" placeholder="e.g. new job, her garden"></div>
      <div class="field span-2"><label for="ed-notes">Private notes</label><div class="with-mic"><textarea class="textarea" id="ed-notes" name="notes" maxlength="5000">${esc(c.notes || '')}</textarea>${micButton('ed-notes')}</div></div>
    </form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="ed-form">Save changes</button>',
    onMount(d, close) {
      wireMics(d);
      const form = $('#ed-form', d);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const body = formData(form);
        body.birthday_has_year = !$('#ed-noyear', d).checked;
        await busy(d.querySelector('[type=submit]'), async () => {
          try { await api.patch(`/contacts/${id}`, body); toast('Changes saved'); close(); load(); } catch (err) { showErrors(form, err); }
        });
      });
    },
  }));
}

function changePhoto() {
  const c = data.contact;
  pictureDialog({
    title: `Picture for ${c.name}`,
    name: c.name, picture: c.profile_picture, seed: c.avatar_seed,
    saveSeed: async (seed) => {
      if (c.profile_picture) await api.del(`/contacts/${id}/photo`);
      await api.patch(`/contacts/${id}`, { avatar_seed: seed });
      load();
    },
    uploadPhoto: async (fd) => { await api.upload(`/contacts/${id}/photo`, fd); load(); },
    removePhoto: async () => { await api.del(`/contacts/${id}/photo`); load(); },
  });
}

function wire() {
  const app = $('#app');
  const c = data.contact;
  attachMenu($('[data-more]'), [
    { label: 'Edit details', icon: 'edit', onClick: editDetails },
    { label: 'Add an important date', icon: 'calendar', onClick: () => dateForm({ contact: c, onSaved: load }) },
    { label: c.is_archived ? 'Restore from archive' : 'Archive', icon: 'archive', onClick: async () => {
      await api.post(`/contacts/${id}/archive`, { archived: !c.is_archived }).catch(toastError);
      toast(c.is_archived ? 'Restored' : `${c.name} archived. They won’t appear in suggestions.`);
      load();
    } },
    { label: 'Delete', icon: 'trash', onClick: async () => {
      if (!(await confirmDialog({ title: `Delete ${c.name}?`, message: 'This permanently removes their profile, notes, recorded conversations, dates and reminders. Memories are kept but no longer linked to them. This can’t be undone.', confirmText: 'Delete permanently', danger: true }))) return;
      try { await api.del(`/contacts/${id}`); location.href = 'circle.html'; } catch (err) { toastError(err); }
    } },
  ]);

  $('#freq').addEventListener('change', async (e) => {
    if (e.target.value === 'custom') {
      const n = await numberDialog({ title: 'How often?', label: 'Stay in touch every how many days? (1–365)', value: c.preferred_contact_frequency || 21 });
      if (n) patch({ preferred_contact_frequency: n }, 'Saved');
      else e.target.value = c.preferred_contact_frequency || '';
      return;
    }
    patch({ preferred_contact_frequency: e.target.value ? Number(e.target.value) : null }, 'Saved');
  });
  $('#method').addEventListener('change', (e) => patch({ preferred_contact_method: e.target.value }, 'Preference saved'));

  let depth = 'light';
  app.onclick = async (e) => {
    const t = e.target;
    const d = t.closest('[data-depth]');
    if (d) {
      depth = d.dataset.depth;
      app.querySelectorAll('[data-depth]').forEach((x) => x.setAttribute('aria-pressed', String(x === d)));
      if (!$('#starter .is-intro')) showStarter(depth);
      return;
    }
    if (t.closest('[data-starter]')) return showStarter(depth);
    if (t.closest('[data-reach]')) return reachOut(c, { onLogged: load });
    if (t.closest('[data-log]')) return logInteraction({ contact: c, onSaved: load });
    if (t.closest('[data-memory]')) return memoryForm({ contact: c, onSaved: load });
    if (t.closest('[data-reminder]')) return reminderForm({ contact: c, onSaved: load });
    if (t.closest('[data-date]')) return dateForm({ contact: c, onSaved: load });
    if (t.closest('[data-edit]')) return editDetails();
    if (t.closest('[data-photo]')) return changePhoto();
    if (t.closest('[data-unarchive]')) { await api.post(`/contacts/${id}/archive`, { archived: false }).catch(toastError); return load(); }
    if (t.closest('[data-priority]')) return patch({ is_priority: !c.is_priority }, c.is_priority ? 'No longer marked as close' : 'Marked as close to you');
    const di = t.closest('[data-del-int]');
    if (di && (await confirmDialog({ title: 'Delete this record?', message: 'It will be removed from your history.', confirmText: 'Delete', danger: true }))) {
      await api.del(`/interactions/${di.dataset.delInt}`).catch(toastError); return load();
    }
    const em = t.closest('[data-edit-mem]');
    if (em) return memoryForm({ memory: data.memories.find((m) => m.id === Number(em.dataset.editMem)), onSaved: load });
    const dm = t.closest('[data-del-mem]');
    if (dm && (await confirmDialog({ title: 'Delete this memory?', message: 'This can’t be undone.', confirmText: 'Delete', danger: true }))) {
      await api.del(`/memories/${dm.dataset.delMem}`).catch(toastError); return load();
    }
    const dd = t.closest('[data-del-date]');
    if (dd && (await confirmDialog({ title: 'Delete this date?', message: 'Reminders for it will stop.', confirmText: 'Delete', danger: true }))) {
      await api.del(`/dates/${dd.dataset.delDate}`).catch(toastError); return load();
    }
    const dr = t.closest('[data-done-rem]');
    if (dr) { await api.patch(`/reminders/${dr.dataset.doneRem}`, { status: 'done' }).catch(toastError); toast('Reminder done'); return load(); }
  };
}

initShell({ active: 'circle' }).then(load).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
