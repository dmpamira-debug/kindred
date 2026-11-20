// Home: an editorial welcome, quick actions, a little reminder, who to reach out to, your circle,
// upcoming dates, recent moments, a gentle overview and games to play together. All from real data.
import { api } from './api.js';
import { initShell, ctx } from './shell.js';
import { icon } from './icons.js';
import { $, $$, esc, avatar, ymdParts, inDays, fmtYmd, fmtDateTime, ago, daysUntilYmd, illustration, loadingHtml, errorHtml, emptyHtml, toast, toastError } from './ui.js';
import { noteHtml, wireNotes } from './suggestions.js';
import { quickAddPerson, logInteraction, memoryForm, pickPerson, reachOut, MEMORY_TYPES } from './forms.js';
import { photo, slideshow, kindPhoto } from './photos.js';
import { FEATURED, formatOf, catLabel } from './game-meta.js';

const HERO_PHOTOS = ['hero', 'friends', 'couples', 'friends-2', 'family-2', 'couples-2'];
const CIRCLE_KINDS = [['family', 'Family'], ['friends', 'Friends'], ['couples', 'Partner'], ['colleagues', 'Colleagues'], ['faith', 'Faith & Fellowship'], ['other', 'Other connections']];
const MEMORY_ICONS = { conversation: 'chat', meeting: 'users', event: 'calendar', experience: 'sparkle', achievement: 'star', gift: 'gift', milestone: 'star', plan: 'calendar', other: 'memory' };

const state = { d: null, circleKind: '', thought: 0 };
const first = (name) => String(name || '').trim().split(/\s+/)[0];

async function load() {
  const app = $('#app');
  if (!state.d) app.innerHTML = loadingHtml('Getting your day ready…');
  try {
    const [dash, people, games] = await Promise.all([
      api.get('/dashboard'), api.get('/contacts'),
      (ctx.prefs && !ctx.prefs.games_enabled) ? Promise.resolve({ games: [] }) : api.get('/games').catch(() => ({ games: [] })),
    ]);
    state.d = { ...dash, people: people.contacts, games: games.games };
  } catch (err) {
    app.innerHTML = errorHtml(err);
    $('#retry').addEventListener('click', load);
    return;
  }
  render();
}

// ── A. Welcome ──
function heroHtml(d) {
  const next = d.upcoming_dates.find((x) => x.contact_id);
  const float = next
    ? `<a class="hero-float" href="contact-profile.html?id=${next.contact_id}">
        ${avatar(next.contact_name, next.contact_picture, 'sm', next.contact_avatar_seed)}
        <span><span class="hf-label">${icon(next.date_type === 'birthday' ? 'cake' : 'calendar')}${esc(inDays(next.next.daysAway))}</span>
        <strong>${esc(next.title)}</strong></span></a>`
    : d.overview.circle_size
      ? `<div class="hero-float"><span class="avatar-stack">${d.people.slice(0, 3).map((c) => avatar(c.name, c.profile_picture, 'sm', c.avatar_seed)).join('')}</span>
          <span><span class="hf-label">Your circle</span><strong>${d.overview.circle_size} ${d.overview.circle_size === 1 ? 'person' : 'people'} who matter</strong></span></div>`
      : '';
  return `<section class="dash-hero" aria-labelledby="hero-h">
    <div class="dash-hero-copy reveal">
      <p class="eyebrow">${esc(d.greeting.replace(/!$/, ''))}</p>
      <h1 class="display" id="hero-h">Your people. <em>Your moments.</em> Your connections.</h1>
      <p class="lead">Life gets busy. Make a little room for the people who matter.</p>
      <div class="btn-row">
        <button class="btn btn-primary btn-lg" data-qa="add">${icon('plus')}Add someone</button>
        <button class="btn btn-secondary btn-lg" data-qa="memory">${icon('memory')}Remember a moment</button>
      </div>
      ${d.paused ? `<p class="hero-note">${icon('pause')}Suggestions are paused until ${esc(new Date(d.paused_until).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }))}. <a href="reconnect.html#pause">Change</a></p>`
        : d.availability_hint ? `<p class="hero-note">${icon('clock')}${esc(d.availability_hint)}</p>` : ''}
    </div>
    <div class="dash-hero-media">${slideshow(HERO_PHOTOS, { sizes: '(min-width: 960px) 45vw, 100vw' })}${float}</div>
  </section>`;
}

// ── B. Quick actions (two featured, four compact) ──
function quickActionsHtml() {
  return `<nav class="qa-row" aria-label="Quick actions">
    <button class="qa qa-feature" data-qa="talked">
      <span class="qa-icon">${icon('check')}</span><span><strong>Log a conversation</strong><span>Called, met or messaged someone?</span></span>${icon('arrow')}</button>
    <button class="qa qa-feature qa-warm" data-qa="message">
      <span class="qa-icon">${icon('message')}</span><span><strong>Send a message</strong><span>Pick someone and say hello</span></span>${icon('arrow')}</button>
    <div class="qa-mini">
      <button class="qa-small" data-qa="add">${icon('plus')}<span>Add a person</span></button>
      <button class="qa-small" data-qa="call">${icon('phone')}<span>Make a call</span></button>
      <button class="qa-small" data-qa="memory">${icon('memory')}<span>Save a memory</span></button>
      <a class="qa-small" href="games.html">${icon('dice')}<span>Play a game</span></a>
    </div>
  </nav>`;
}

// ── D. Today's little reminder: contextual from real data, with gentle general thoughts as a fallback ──
function thoughts(d) {
  const list = [];
  d.upcoming_dates.filter((x) => x.contact_id && x.date_type === 'birthday' && x.next.daysAway <= 7).slice(0, 2).forEach((x) => {
    const c = d.people.find((p) => p.id === x.contact_id);
    if (c) list.push({ title: x.next.daysAway === 0 ? `It’s ${first(c.name)}’s birthday today.` : `${first(c.name)}’s birthday is ${inDays(x.next.daysAway).toLowerCase()}.`,
      text: 'A short message or call will mean a lot. You could also plan something small to celebrate.', contact: c, cta: 'Send wishes' });
  });
  d.suggestions.filter((s) => s.contact && (s.type === 'reconnect' || s.type === 'followup')).slice(0, 3).forEach((s) => {
    const c = d.people.find((p) => p.id === s.contact.id) || s.contact;
    list.push(s.type === 'followup'
      ? { title: `Ask ${first(c.name)} how it went.`, text: s.title, contact: c, cta: `Reach out to ${first(c.name)}` }
      : { title: `${first(c.name)} would love to hear from you.`, text: 'A simple message can make someone’s day. No reason needed — “thinking of you” is enough.', contact: c, cta: `Reach out to ${first(c.name)}` });
  });
  const general = [
    { title: 'Someone would love to hear from you.', text: 'A simple message can make someone’s day. Who have you been meaning to check on?' },
    { title: 'Small moments count.', text: 'Send a photo, share a memory, or just say you were thinking of them.' },
    { title: 'Gratitude travels well.', text: 'Tell someone what you appreciate about them. It takes a minute and stays with them much longer.' },
    { title: 'Make a plan, not a promise.', text: '“We should catch up” becomes real with a day and a time. Who could you invite this week?' },
  ];
  const day = Math.floor(Date.now() / 86400000);
  for (let i = 0; i < general.length; i++) list.push({ ...general[(day + i) % general.length], cta: d.overview.circle_size ? 'Choose someone' : 'Add someone' });
  return list;
}
function reminderHtml(d) {
  const all = thoughts(d);
  const t = all[state.thought % all.length];
  return `<section class="little-reminder" aria-labelledby="lr-h" aria-live="polite">
    <div class="lr-copy">
      <p class="eyebrow">${icon('sparkle')}A little reminder for today</p>
      <h2 id="lr-h">${esc(t.title)}</h2>
      <p>${esc(t.text)}</p>
      <div class="btn-row">
        <button class="btn btn-accent" data-lr="act">${icon(t.contact ? 'message' : d.overview.circle_size ? 'heart' : 'plus')}${esc(t.cta)}</button>
        ${all.length > 1 ? `<button class="btn btn-quiet" data-lr="next">${icon('shuffle')}Another thought</button>` : ''}
      </div>
    </div>
    ${t.contact ? `<a class="lr-person" href="contact-profile.html?id=${t.contact.id}" aria-label="Open ${esc(t.contact.name)}’s page">${avatar(t.contact.name, t.contact.profile_picture, 'xl', t.contact.avatar_seed)}</a>`
      : `<div class="lr-art">${illustration('coffee', { eager: true })}</div>`}
  </section>`;
}

// ── C. Your Circle ──
function circleCard(c) {
  const kind = (c.categories[0] && c.categories[0].kind) || 'other';
  const bday = daysUntilYmd(c.birthday);
  return `<a class="circle-card" href="contact-profile.html?id=${c.id}">
    <span class="cc-avatar" style="view-transition-name:person-${c.id}">${avatar(c.name, c.profile_picture, 'lg', c.avatar_seed)}${c.is_priority ? `<span class="cc-star" title="Close to you">${icon('starFill')}</span>` : ''}</span>
    <strong class="cc-name">${esc(c.name)}</strong>
    <span class="tag">${esc((CIRCLE_KINDS.find(([k]) => k === kind) || [0, 'Other'])[1])}</span>
    <span class="cc-meta">${c.last_interaction_at ? `Talked ${esc(ago(c.last_interaction_at))}` : 'No conversations saved yet'}</span>
    ${bday !== null && bday <= 30 ? `<span class="cc-bday">${icon('cake')}${bday === 0 ? 'Birthday today' : `Birthday ${esc(inDays(bday).toLowerCase())}`}</span>` : ''}
  </a>`;
}
function circleHtml(d) {
  const counts = Object.fromEntries(CIRCLE_KINDS.map(([k]) => [k, d.people.filter((c) => c.categories.some((x) => x.kind === k)).length]));
  const kinds = CIRCLE_KINDS.filter(([k]) => counts[k]);
  if (state.circleKind && !counts[state.circleKind]) state.circleKind = '';
  const shown = d.people.filter((c) => !state.circleKind || c.categories.some((x) => x.kind === state.circleKind));
  // People with a birthday soon first, then those you haven't talked to for longest.
  shown.sort((a, b) => {
    const ba = daysUntilYmd(a.birthday) ?? 999; const bb = daysUntilYmd(b.birthday) ?? 999;
    if ((ba <= 14) !== (bb <= 14)) return ba <= 14 ? -1 : 1;
    return new Date(a.last_interaction_at || 0) - new Date(b.last_interaction_at || 0);
  });
  return `<section class="dash-section" aria-labelledby="circle-h">
    <div class="section-head"><h2 id="circle-h">Your Circle</h2><a class="link" href="circle.html">See everyone${icon('arrow')}</a></div>
    ${d.people.length ? `
      <div class="chips scroll" role="group" aria-label="Filter your circle">
        <button class="chip" data-ck="" aria-pressed="${!state.circleKind}">Everyone <span class="count">${d.people.length}</span></button>
        ${kinds.map(([k, label]) => `<button class="chip" data-ck="${k}" aria-pressed="${state.circleKind === k}">${esc(label)} <span class="count">${counts[k]}</span></button>`).join('')}
      </div>
      <div class="circle-grid" id="circle-grid">${shown.slice(0, 8).map(circleCard).join('')}</div>
      ${shown.length > 8 ? `<p class="more-line"><a class="see-all" href="circle.html">And ${shown.length - 8} more in My Circle${icon('arrow')}</a></p>` : ''}`
    : `<div class="empty-card">${illustration('loving', { cls: 'empty-art' })}<div><h3>Start with one person</h3><p>Add someone you’d like to stay close to — family, a friend, a partner, a colleague. Just a name is enough.</p>
        <div class="btn-row"><button class="btn btn-primary" data-qa="add">${icon('plus')}Add someone</button><a class="btn btn-secondary" href="circle.html">Import contacts</a></div></div></div>`}
  </section>`;
}

// ── E. People to reach out to ──
function reachHtml(d) {
  return `<section class="dash-section" aria-labelledby="today-h">
    <div class="section-head"><h2 id="today-h">People to reach out to</h2>${d.total_suggestions ? `<a class="link" href="reconnect.html">See all${d.total_suggestions > d.suggestions.length ? ` (${d.total_suggestions})` : ''}${icon('arrow')}</a>` : ''}</div>
    <div class="notes" id="notes">${d.suggestions.map(noteHtml).join('')}</div>
    ${!d.suggestions.length ? `<div class="panel">${d.overview.circle_size === 0
      ? emptyHtml({ iconName: 'heart', title: 'Suggestions will appear here', text: 'Once you add people, Kindred suggests good moments to reach out — based on the rhythm you choose, birthdays and your reminders.' })
      : emptyHtml({ iconName: 'check', title: 'You’re all caught up', text: 'Nobody needs your attention right now. Enjoy your day — we’ll let you know when a birthday or reminder comes up.' })}</div>` : ''}
  </section>`;
}

// ── F. Upcoming dates ──
function datesHtml(d) {
  const kindIcon = (x) => (x.date_type === 'birthday' ? 'cake' : x.date_type === 'anniversary' ? 'heart' : 'calendar');
  return `<section class="panel dates-panel" aria-labelledby="dates-h">
    <div class="panel-head"><h2 id="dates-h">Upcoming dates</h2><a href="reconnect.html#dates">View all</a></div>
    ${d.upcoming_dates.length ? `<ul class="date-list">${d.upcoming_dates.map((x) => {
      const p = ymdParts(x.next.date);
      const soon = x.next.daysAway <= 7;
      const inner = `<span class="date-badge"><b>${p.day}</b><span>${p.month}</span></span>
        ${x.contact_id ? avatar(x.contact_name, x.contact_picture, 'sm', x.contact_avatar_seed) : `<span class="date-icon">${icon(kindIcon(x))}</span>`}
        <span class="grow"><span class="title">${esc(x.title)}</span>
          <span class="meta">${icon(kindIcon(x))}${x.date_type === 'birthday' ? 'Birthday' : x.date_type === 'anniversary' ? 'Anniversary' : 'Important date'}${x.date_type === 'birthday' && x.next.years && x.birthday_has_year ? `, turning ${x.next.years}` : ''}</span></span>
        <span class="countdown ${soon ? 'is-soon' : ''}">${esc(inDays(x.next.daysAway))}</span>`;
      return `<li>${x.contact_id ? `<a href="contact-profile.html?id=${x.contact_id}">${inner}</a>` : `<div>${inner}</div>`}</li>`;
    }).join('')}</ul>`
      : `<div class="empty compact">${icon('cake')}<p>No birthdays or dates in the next month. Add birthdays on each person’s page, or add an anniversary.</p><a class="btn btn-secondary btn-sm" href="reconnect.html#dates">${icon('plus')}Add a date</a></div>`}
  </section>`;
}

// ── H. Connection overview ──
function overviewHtml(o) {
  const pct = o.circle_size ? Math.round((o.contacted_last_30_days / o.circle_size) * 100) : 0;
  return `<section class="panel overview" aria-labelledby="ov-h">
    <h2 id="ov-h">Your connections</h2>
    <div class="ov-ring" role="img" aria-label="You connected with ${o.contacted_last_30_days} of ${o.circle_size} people in the last 30 days">
      <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" class="ring-bg"/><circle cx="60" cy="60" r="50" class="ring-fg" style="--pct:${pct}"/></svg>
      <div><b>${o.contacted_last_30_days}</b><span>of ${o.circle_size}</span></div>
    </div>
    <p class="ov-caption">people you connected with in the last 30 days</p>
    <ul class="ov-list">
      <li>${icon('circle')}<span><b>${o.circle_size}</b> ${o.circle_size === 1 ? 'person' : 'people'} in your circle</span></li>
      <li>${icon('cake')}<span><b>${o.upcoming_birthdays}</b> birthday${o.upcoming_birthdays === 1 ? '' : 's'} in the next 30 days</span></li>
      <li>${icon('heart')}<span><b>${o.reconnect_suggestions}</b> ${o.reconnect_suggestions === 1 ? 'person' : 'people'} you might reconnect with</span></li>
    </ul>
  </section>`;
}

function remindersHtml(d) {
  if (!d.upcoming_reminders.length) return '';
  return `<section class="panel" aria-labelledby="rem-h"><div class="panel-head"><h2 id="rem-h">Your reminders</h2><a href="reconnect.html#reminders">Manage</a></div>
    <ul class="list">${d.upcoming_reminders.map((r) => `<li><span class="date-icon small">${icon('bell')}</span><div class="grow"><span class="title">${esc(r.title)}</span><span class="meta">${esc(fmtDateTime(r.reminder_date))}</span></div></li>`).join('')}</ul></section>`;
}

// ── G. Recent moments ──
function momentsHtml(d) {
  return `<section class="dash-section" aria-labelledby="mem-h">
    <div class="section-head"><h2 id="mem-h">Recent moments</h2><a class="link" href="memories.html">All memories${icon('arrow')}</a></div>
    ${d.recent_memories.length ? `<ol class="moments">${d.recent_memories.map((m) => `
      <li class="moment">
        <span class="moment-dot" aria-hidden="true"></span>
        <time class="moment-date" datetime="${esc(m.memory_date)}">${esc(fmtYmd(m.memory_date))}</time>
        <a class="moment-card" href="memories.html?open=${m.id}">
          ${m.image_path ? `<span class="moment-media"><img class="photo" src="${esc(m.image_path)}" alt="" loading="lazy" decoding="async"></span>`
            : `<span class="moment-media is-type">${icon(MEMORY_ICONS[m.memory_type] || 'memory')}</span>`}
          <span class="moment-body"><span class="tag tag-accent">${esc(MEMORY_TYPES[m.memory_type] || 'Memory')}</span>
            <strong>${esc(m.title)}</strong>
            ${m.contact_name ? `<span class="moment-who">${avatar(m.contact_name, m.contact_picture, 'xs', m.contact_avatar_seed)}With ${esc(m.contact_name)}</span>` : m.category_name ? `<span class="moment-who">${esc(m.category_name)}</span>` : ''}</span>
        </a></li>`).join('')}</ol>`
      : `<div class="empty-card">${illustration('selfie', { cls: 'empty-art' })}<div><h3>Keep the moments that matter</h3><p>A good conversation, a gift, news someone shared, something they were planning. Kindred keeps them private, and can remind you to follow up.</p>
          <button class="btn btn-primary" data-qa="memory">${icon('plus')}Save your first memory</button></div></div>`}
  </section>`;
}

// ── I. Play together ──
function playHtml(d) {
  if (!d.games_enabled || !d.games.length) return '';
  const bySlug = new Map(d.games.map((g) => [g.slug, g]));
  const picks = FEATURED.map(([slug, title]) => (bySlug.has(slug) ? { ...bySlug.get(slug), feature: title } : null)).filter(Boolean);
  if (!picks.length) return '';
  return `<section class="dash-section play-together" aria-labelledby="play-h">
    <div class="section-head"><div><p class="eyebrow">${icon('dice')}Discover</p><h2 id="play-h">Play together</h2></div><a class="link" href="games.html">All ${d.games.length} games${icon('arrow')}</a></div>
    <p class="section-lead">Games and questions that turn time together into real conversation — around the table, on a call, or in a group.</p>
    <div class="play-grid">${picks.map((g, i) => {
      const f = formatOf(g);
      return `<article class="play-card">
        <a class="cover" href="game-play.html?slug=${esc(g.slug)}" tabindex="-1" aria-hidden="true">${photo(kindPhoto(g.category, i), { sizes: '(min-width: 1100px) 22vw, (min-width: 700px) 40vw, 72vw' })}
          <span class="cover-tags"><span class="tag">${icon(f.icon)}${esc(f.label)}</span></span></a>
        <div class="play-body"><span class="play-cat">${esc(catLabel(g.category))}</span>
          <h3><a href="game-play.html?slug=${esc(g.slug)}">${esc(g.feature)}</a></h3>
          <p>${esc(g.description)}</p>
          <a class="btn btn-secondary btn-sm" href="game-play.html?slug=${esc(g.slug)}">${icon('play')}Play</a></div>
      </article>`;
    }).join('')}</div>
  </section>`;
}

function render() {
  const d = state.d;
  const app = $('#app');
  app.innerHTML = `
    ${heroHtml(d)}
    ${quickActionsHtml()}
    <div class="dash-grid">
      <div class="dash-main">
        <div id="lr-slot">${reminderHtml(d)}</div>
        ${reachHtml(d)}
        <div id="circle-slot">${circleHtml(d)}</div>
      </div>
      <aside class="dash-side" aria-label="At a glance">
        ${datesHtml(d)}
        ${overviewHtml(d.overview)}
        ${remindersHtml(d)}
      </aside>
    </div>
    ${momentsHtml(d)}
    ${playHtml(d)}`;

  wireNotes($('#notes'), d.suggestions, { onChange: () => { if (!$('#notes').children.length) load(); } });
  app.onclick = onClick;
}

function onClick(e) {
  const d = state.d;
  const ck = e.target.closest('[data-ck]');
  if (ck) {
    state.circleKind = ck.dataset.ck;
    $('#circle-slot').innerHTML = circleHtml(d);
    $('#circle-grid')?.classList.add('fade-in');
    return;
  }
  const lr = e.target.closest('[data-lr]');
  if (lr) {
    const t = thoughts(d)[state.thought % thoughts(d).length];
    if (lr.dataset.lr === 'next') {
      state.thought += 1;
      $('#lr-slot').innerHTML = reminderHtml(d);
      $('#lr-slot .lr-copy').classList.add('fade-in');
      $('#lr-slot [data-lr="next"]')?.focus();
    } else if (t.contact) reachOut(t.contact, { onLogged: load });
    else if (!d.overview.circle_size) addPerson();
    else pickPerson({ title: 'Who would you like to reach out to?', onPick: (c) => reachOut(c, { onLogged: load }) });
    return;
  }
  const b = e.target.closest('[data-qa]');
  if (!b) return;
  const kind = b.dataset.qa;
  if (kind === 'add') addPerson();
  if (kind === 'memory') memoryForm({ onSaved: () => { toast('Memory saved'); load(); } });
  if (kind === 'talked') logInteraction({ onSaved: load });
  if (kind === 'message' || kind === 'call') {
    if (!d.overview.circle_size) { addPerson(); return; }
    pickPerson({
      title: kind === 'call' ? 'Who would you like to call?' : 'Who would you like to message?',
      onPick: (c) => {
        if (kind === 'call' && c.phone) {
          location.href = `tel:${c.phone.replace(/[^\d+]/g, '')}`;
          setTimeout(() => logInteraction({ contact: c, defaults: { type: 'call' }, onSaved: load }), 800);
        } else if (kind === 'call') {
          toast(`No phone number saved for ${c.name}. Add one on their page.`, 'error');
        } else reachOut(c, { onLogged: load });
      },
    });
  }
}

const addPerson = () => quickAddPerson({ onSaved: (c) => { location.href = `contact-profile.html?id=${c.id}&new=1`; } });

initShell({ active: 'home' }).then(load).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
void $$;
