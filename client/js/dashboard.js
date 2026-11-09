import { api } from './api.js';
import { initShell } from './shell.js';
import { icon } from './icons.js';
import { $, esc, avatar, ymdParts, inDays, fmtYmd, fmtDateTime, loadingHtml, errorHtml, emptyHtml, toast, toastError } from './ui.js';
import { noteHtml, wireNotes } from './suggestions.js';
import { quickAddPerson, logInteraction, memoryForm, pickPerson, reachOut } from './forms.js';
import { photo, slideshow, startSlideshows } from './photos.js';
import { KIND_LABELS } from './ui.js';

async function load() {
  const app = $('#app');
  if (!app.querySelector('.hero-banner')) app.innerHTML = loadingHtml('Getting your day ready…');
  let d;
  try {
    const [dash, people] = await Promise.all([api.get('/dashboard'), api.get('/contacts')]);
    d = dash;
    d.people = people.contacts;
  } catch (err) {
    app.innerHTML = errorHtml(err);
    $('#retry').addEventListener('click', load);
    return;
  }
  render(d);
}

// Full-screen photos behind the greeting; they crossfade slowly.
const HERO_PHOTOS = ['hero', 'friends', 'couples', 'friends-2', 'family-2', 'couples-2'];

// Photo cards for spending time together, one per relationship type.
const TOGETHER = [
  { kind: 'family', photo: 'family-2', text: 'Games for the family table' },
  { kind: 'friends', photo: 'friends-2', text: 'Questions and laughs with friends' },
  { kind: 'couples', photo: 'couples', text: 'Time for the two of you' },
  { kind: 'faith', photo: 'faith', text: 'Bible trivia and fellowship' },
  { kind: 'colleagues', photo: 'colleagues-2', text: 'Icebreakers for your team' },
];

function heroHtml(d) {
  const due = d.suggestions.filter((x) => x.contact).length;
  const line = due ? `${due} ${due === 1 ? 'person' : 'people'} you might reach out to today.` : d.tagline;
  return `<header class="hero-banner scrim-bottom">
    ${slideshow(HERO_PHOTOS)}
    <div class="hero-content">
      <h1>${esc(d.greeting)}</h1>
      <p>${esc(line)}${d.availability_hint ? ` ${esc(d.availability_hint)}` : ''}</p>
      <div class="btn-row">
        ${due ? '<a class="btn btn-primary" href="#today-h">See who</a>' : '<button class="btn btn-primary" data-qa="add">Add a person</button>'}
        <button class="btn btn-secondary" data-qa="talked">I talked to someone</button>
      </div>
    </div>
  </header>`;
}

function togetherHtml() {
  return `<section aria-labelledby="tg-h" style="margin-top:var(--space-5)">
    <div class="panel-head"><h2 id="tg-h">Spend time together</h2><a href="/pages/games.html#games">All games</a></div>
    <div class="tiles">${TOGETHER.map((t) => `
      <a class="tile scrim-bottom" href="/pages/games.html?category=${t.kind}#games">${photo(t.photo, { sizes: '(min-width: 1100px) 20vw, 45vw' })}
        <span class="tile-label"><strong>${esc(KIND_LABELS[t.kind])}</strong><span>${esc(t.text)}</span></span></a>`).join('')}
    </div></section>`;
}

// Instagram-style row of people: anyone with a suggestion today gets a ring and comes first.
function storiesHtml(d) {
  const due = new Set(d.suggestions.filter((x) => x.contact).map((x) => x.contact.id));
  const people = [...d.people].sort((a, b) => Number(due.has(b.id)) - Number(due.has(a.id))).slice(0, 20);
  return `<div class="stories" role="list" aria-label="Your people">
    <button class="story" role="listitem" data-qa="add"><span class="ring add">${'<span class="avatar">' + icon('plus') + '</span>'}</span><span class="name">Add</span></button>
    ${people.map((c) => `<a class="story ${due.has(c.id) ? 'is-due' : ''}" role="listitem" href="/pages/contact-profile.html?id=${c.id}" aria-label="${esc(c.name)}${due.has(c.id) ? ', suggested today' : ''}">
      <span class="ring" style="view-transition-name:person-${c.id}">${avatar(c.name, c.profile_picture, '', c.avatar_seed)}</span><span class="name">${esc(c.name.split(' ')[0])}</span></a>`).join('')}
  </div>`;
}

function render(d) {
  const app = $('#app');
  const o = d.overview;
  const emptyCircle = o.circle_size === 0;
  app.innerHTML = `
    ${heroHtml(d)}
    ${storiesHtml(d)}
    <nav aria-label="What would you like to do?">
      <h2 class="sr-only">What would you like to do?</h2>
      <div class="action-bar">
        <button class="quick-action" data-qa="add">${icon('plus')}Add a person</button>
        <button class="quick-action" data-qa="talked">${icon('check')}I talked to someone</button>
        <button class="quick-action" data-qa="message">${icon('message')}Send a message</button>
        <button class="quick-action" data-qa="call">${icon('phone')}Call someone</button>
        <button class="quick-action" data-qa="memory">${icon('memory')}Save a memory</button>
        <a class="quick-action" href="/pages/games.html#games">${icon('dice')}Play a game</a>
      </div>
    </nav>
    ${d.paused ? `<div class="banner">${icon('pause')} Suggestions are paused until ${esc(new Date(d.paused_until).toLocaleDateString())}. <a class="btn btn-sm btn-secondary" href="/pages/reconnect.html#pause">Change</a></div>` : ''}
    <div class="grid-2">
      <div class="stack">
        <section aria-labelledby="today-h">
          <div class="panel-head"><h2 id="today-h">People to reach out to today</h2>${d.total_suggestions > d.suggestions.length ? `<a href="/pages/reconnect.html">See all (${d.total_suggestions})</a>` : ''}</div>
          <div class="notes" id="notes">${d.suggestions.length ? d.suggestions.map(noteHtml).join('') : ''}</div>
          ${!d.suggestions.length ? `<div class="panel">${emptyCircle
            ? emptyHtml({ iconName: 'circle', title: 'Start with one person', text: 'Add someone you’d like to stay close to. Suggestions will appear here.', action: '<button class="btn btn-primary" data-qa="add">Add a person</button>' })
            : emptyHtml({ iconName: 'check', title: 'Nothing needs your attention', text: 'You’re in touch with everyone on your list. Enjoy your day.' })}</div>` : ''}
        </section>
        ${d.games_enabled ? togetherHtml() : ''}
      </div>
      <div class="stack">
        <section class="panel" aria-labelledby="dates-h">
          <div class="panel-head"><h2 id="dates-h">Coming up</h2><a href="/pages/reconnect.html#dates">All dates</a></div>
          ${d.upcoming_dates.length ? `<ul class="list">${d.upcoming_dates.map((x) => {
            const p = ymdParts(x.next.date);
            return `<li><span class="date-badge"><b>${p.day}</b><span>${p.month}</span></span><div class="grow"><span class="title">${esc(x.title)}</span><span class="meta">${inDays(x.next.daysAway)}${x.date_type === 'birthday' && x.next.years && x.birthday_has_year ? `, turning ${x.next.years}` : ''}</span></div>
              ${x.contact_id ? `<a class="btn btn-quiet btn-sm" href="/pages/contact-profile.html?id=${x.contact_id}" aria-label="Open ${esc(x.contact_name || '')}">${icon('chevron')}</a>` : ''}</li>`;
          }).join('')}</ul>` : `<p class="muted">No birthdays or dates in the next month. Add birthdays on each person’s profile.</p>`}
        </section>
        <section class="panel" aria-labelledby="ov-h">
          <h2 id="ov-h">At a glance</h2>
          <div class="stats">
            <div class="stat"><b>${o.circle_size}</b><span>${o.circle_size === 1 ? 'person' : 'people'} in your circle</span></div>
            <div class="stat"><b>${o.contacted_last_30_days}</b><span>you’ve connected with this month</span></div>
            <div class="stat"><b>${o.upcoming_birthdays}</b><span>birthday${o.upcoming_birthdays === 1 ? '' : 's'} in the next 30 days</span></div>
            <div class="stat"><b>${o.reconnect_suggestions}</b><span>people you might reconnect with</span></div>
          </div>
        </section>
        ${d.upcoming_reminders.length ? `<section class="panel" aria-labelledby="rem-h"><div class="panel-head"><h2 id="rem-h">Your reminders</h2><a href="/pages/reconnect.html#reminders">Manage</a></div>
          <ul class="list">${d.upcoming_reminders.map((r) => `<li>${icon('bell')}<div class="grow"><span class="title">${esc(r.title)}</span><span class="meta">${esc(fmtDateTime(r.reminder_date))}</span></div></li>`).join('')}</ul></section>` : ''}
        <section class="panel" aria-labelledby="mem-h">
          <div class="panel-head"><h2 id="mem-h">Recent moments</h2><a href="/pages/memories.html">All memories</a></div>
          ${d.recent_memories.length ? `<ul class="list">${d.recent_memories.map((m) => `<li>${m.contact_name ? avatar(m.contact_name, m.contact_picture, 'sm', m.contact_avatar_seed) : `<span class="avatar avatar-sm" style="background:var(--surface-3);color:var(--ink-2)">${icon('memory')}</span>`}<div class="grow"><span class="title">${esc(m.title)}</span><span class="meta">${esc(fmtYmd(m.memory_date))}${m.contact_name ? ` with ${esc(m.contact_name)}` : ''}</span></div></li>`).join('')}</ul>`
            : `<p class="muted">Moments you record — a good conversation, a gift, news someone shared — will show up here.</p><button class="btn btn-secondary btn-sm" data-qa="memory">${icon('plus')}Record a memory</button>`}
        </section>
      </div>
    </div>`;

  wireNotes($('#notes'), d.suggestions, {
    onChange: () => { if (!$('#notes').children.length) load(); },
  });
  app.onclick = onQuickAction;
  startSlideshows(app);
}

function onQuickAction(e) {
  const b = e.target.closest('[data-qa]');
  if (!b) return;
  const kind = b.dataset.qa;
  if (kind === 'add') quickAddPerson({ onSaved: (c) => { location.href = `/pages/contact-profile.html?id=${c.id}&new=1`; } });
  if (kind === 'memory') memoryForm({ onSaved: load });
  if (kind === 'talked') logInteraction({ onSaved: load });
  if (kind === 'message' || kind === 'call') {
    pickPerson({
      title: kind === 'call' ? 'Who would you like to call?' : 'Who would you like to message?',
      onPick: (c) => {
        if (kind === 'call' && c.phone) {
          location.href = `tel:${c.phone.replace(/[^\d+]/g, '')}`;
          setTimeout(() => logInteraction({ contact: c, defaults: { type: 'call' }, onSaved: load }), 800);
        } else if (kind === 'call') {
          toast(`No phone number saved for ${c.name}. Add one on their profile.`, 'error');
        } else reachOut(c, { onLogged: load });
      },
    });
  }
}

initShell({ active: 'home', hero: true }).then(load).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
