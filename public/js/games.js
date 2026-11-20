// Let's Connect: conversation starters, games by relationship, mood decks, join a group game.
import { api, qs } from './api.js';
import { initShell, ctx } from './shell.js';
import { icon } from './icons.js';
import { $, esc, loadingHtml, errorHtml, emptyHtml, toast, toastError, copyText, params, KIND_LABELS, KIND_ICONS, fmtDate, busy, openModal, formData, showErrors } from './ui.js';
import { getContacts, reachOut } from './forms.js';
import { photo, kindPhoto } from './photos.js';
import { GAME_CATS, catLabel, formatOf, FORMAT_FILTERS } from './game-meta.js';

const CATS = GAME_CATS.map((c) => c.id);
const state = { tab: location.hash === '#starters' ? 'starters' : location.hash === '#join' ? 'join' : 'games', category: params().get('category') || '', format: '', seen: [], data: null, hist: null };

function tabs() {
  return `<div class="tabs" role="tablist" aria-label="Games">
    ${[['games', 'Games', 'dice'], ['starters', 'What to say', 'chat'], ['join', 'Join a game', 'qr']].map(([id, label, ic]) => `
      <button role="tab" id="tab-${id}" aria-controls="panel" aria-selected="${state.tab === id}" data-tab="${id}">${icon(ic)}${label}</button>`).join('')}
  </div>`;
}

// ── Conversation starters ──
async function renderStarters() {
  const panel = $('#panel');
  const contacts = await getContacts().catch(() => []);
  panel.innerHTML = `
    <div class="grid-2">
      <section class="panel" aria-labelledby="gen-h">
        <h2 id="gen-h">Find something to say</h2>
        <form id="st-form" class="form-grid">
          <div class="field"><label for="st-person">For</label><select class="select" id="st-person" name="contact_id"><option value="">Anyone</option>${contacts.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label for="st-kind">Relationship</label><select class="select" id="st-kind" name="kind"><option value="">Based on the person / any</option>${CATS.filter((k) => k !== 'general').map((k) => `<option value="${k}">${esc(catLabel(k))}</option>`).join('')}</select></div>
          <fieldset class="field span-2" style="border:0;padding:0;margin:0"><legend style="font-weight:700;margin-bottom:8px">Tone</legend>
            <div class="chips"><label class="chip"><input type="radio" name="depth" value="light" checked> Light and easy</label><label class="chip"><input type="radio" name="depth" value="meaningful"> Meaningful</label></div></fieldset>
        </form>
        <div id="starter-out" style="margin-top:var(--space-4)"></div>
        <button class="btn btn-primary" id="gen" style="margin-top:var(--space-3)">${icon('sparkle')}Suggest a conversation starter</button>
      </section>
      <section class="panel" aria-labelledby="saved-h"><h2 id="saved-h">Saved ideas</h2><div id="saved">${loadingHtml()}</div></section>
    </div>`;
  $('#gen').onclick = generate;
  loadSaved();
}

async function generate() {
  const f = formData($('#st-form'));
  const out = $('#starter-out');
  out.innerHTML = loadingHtml('Thinking…');
  try {
    const { starter } = await api.get(`/starters${qs({ contact_id: f.contact_id, kind: f.kind, depth: f.depth, exclude: state.seen.slice(-30) })}`);
    state.seen.push(starter.text);
    const kind = starter.kind && starter.kind !== 'any' ? starter.kind : f.kind || 'friends';
    out.innerHTML = `<div class="starter-card on-photo" aria-live="polite">${photo(kindPhoto(kind, state.seen.length), { sizes: '(min-width: 1000px) 50vw, 100vw' })}<blockquote>${esc(starter.text)}</blockquote>
      <p class="why"><span class="tag">${starter.source === 'personal' ? 'From your notes' : 'Suggestion'}</span> ${esc(starter.basis)}</p></div>
      <div class="btn-row" style="margin-top:var(--space-3)">
        ${f.contact_id ? `<button class="btn btn-primary btn-sm" data-use>${icon('message')}Send this</button>` : ''}
        <button class="btn btn-secondary btn-sm" data-copy>${icon('copy')}Copy</button>
        <button class="btn btn-quiet btn-sm" data-save>${icon('star')}Save</button>
        <button class="btn btn-quiet btn-sm" data-useful>${icon('thumb')}Useful</button>
      </div>`;
    $('#gen').innerHTML = `${icon('sparkle')}Another idea`;
    out.querySelector('[data-copy]').onclick = () => copyText(starter.text);
    const save = async (useful, btn) => {
      try { await api.post('/starters/saved', { text: starter.text, contact_id: f.contact_id || null, is_useful: useful }); toast(useful ? 'Thanks — saved as useful' : 'Saved'); btn.disabled = true; loadSaved(); } catch (err) { toastError(err); }
    };
    out.querySelector('[data-save]').onclick = (e) => save(false, e.target.closest('button'));
    out.querySelector('[data-useful]').onclick = (e) => save(true, e.target.closest('button'));
    const use = out.querySelector('[data-use]');
    if (use) use.onclick = async () => { const c = (await getContacts()).find((x) => x.id === Number(f.contact_id)); reachOut(c, { text: starter.text }); };
  } catch (err) { out.innerHTML = errorHtml(err, 'gen-retry'); $('#gen-retry').onclick = generate; }
}

async function loadSaved() {
  const box = $('#saved');
  try {
    const { starters } = await api.get('/starters/saved');
    box.innerHTML = starters.length ? `<ul class="list">${starters.map((s) => `<li>
      ${s.is_useful ? icon('thumb', 'Marked useful') : icon('star')}
      <div class="grow"><span class="title" style="font-weight:400">${esc(s.text)}</span>${s.contact_name ? `<span class="meta">For ${esc(s.contact_name)}</span>` : ''}</div>
      <button class="icon-btn" data-copy-saved="${esc(s.text)}" aria-label="Copy">${icon('copy')}</button>
      <button class="icon-btn" data-del-saved="${s.id}" aria-label="Remove">${icon('trash')}</button></li>`).join('')}</ul>`
      : '<p class="muted">Ideas you save appear here so you can reuse them.</p>';
    box.onclick = async (e) => {
      const c = e.target.closest('[data-copy-saved]');
      if (c) copyText(c.dataset.copySaved);
      const d = e.target.closest('[data-del-saved]');
      if (d) { await api.del(`/starters/saved/${d.dataset.delSaved}`).catch(toastError); loadSaved(); }
    };
  } catch (err) { box.innerHTML = errorHtml(err, 'saved-retry'); $('#saved-retry').onclick = loadSaved; }
}

// ── Games ──
function gameCard(g, i) {
  const f = formatOf(g);
  return `<article class="game-card" style="animation-delay:${Math.min(i, 12) * 25}ms">
    <a class="cover" href="game-play.html?slug=${esc(g.slug)}" tabindex="-1" aria-hidden="true">${photo(kindPhoto(g.category, i), { sizes: '(min-width: 1100px) 24vw, (min-width: 700px) 45vw, 90vw' })}
      <span class="cover-tags"><span class="tag">${icon(f.icon)}${esc(f.label)}</span>${g.is_scored ? '<span class="tag">Scored</span>' : ''}</span></a>
    <div class="gc-body">
      <span class="play-cat">${esc(catLabel(g.category))} · ${g.question_count} cards</span>
      <h3><a href="game-play.html?slug=${esc(g.slug)}">${esc(g.title)}</a></h3>
      <p>${esc(g.description)}</p>
      <div class="btn-row">
        <a class="btn btn-primary btn-sm" href="game-play.html?slug=${esc(g.slug)}">${icon('play')}Play here</a>
        ${g.supports_group ? `<button class="btn btn-secondary btn-sm" data-group-game="${esc(g.slug)}" data-title="${esc(g.title)}" aria-label="Play ${esc(g.title)} as a group on everyone’s phones">${icon('qr')}Group play</button>` : ''}
      </div>
    </div></article>`;
}

function gamesListHtml() {
  const games = state.data.games.filter((g) => (!state.category || g.category === state.category) && (!state.format || formatOf(g).label === state.format));
  if (!games.length) return `<div class="panel">${emptyHtml({ iconName: 'dice', title: 'No games in this mix', text: 'Try another format or category.', action: '<button class="btn btn-secondary" data-fmt="">Show all formats</button>' })}</div>`;
  if (state.category || state.format) return `<div class="games-grid">${games.map(gameCard).join('')}</div>`;
  return GAME_CATS.map((c) => {
    const list = games.filter((g) => g.category === c.id);
    if (!list.length) return '';
    return `<section class="game-shelf" aria-labelledby="h-${c.id}">
      <div class="section-head"><h2 id="h-${c.id}">${esc(c.label)}</h2><button class="link btn-link" data-cat="${c.id}">See all ${list.length}${icon('arrow')}</button></div>
      <div class="carousel">${list.map(gameCard).join('')}</div></section>`;
  }).join('');
}

function formatChipsHtml() {
  const inCat = state.data.games.filter((g) => !state.category || g.category === state.category);
  const present = new Set(inCat.map((g) => formatOf(g).label));
  const formats = FORMAT_FILTERS.filter((f) => present.has(f));
  return `<button class="chip" data-fmt="" aria-pressed="${!state.format}">All formats</button>
    ${formats.map((f) => `<button class="chip" data-fmt="${esc(f)}" aria-pressed="${state.format === f}">${esc(f)}</button>`).join('')}`;
}

function refreshGames() {
  $('#fmt-chips').innerHTML = formatChipsHtml();
  $('#games-list').innerHTML = gamesListHtml();
  $('#games-list').classList.remove('fade-in');
  void $('#games-list').offsetWidth;
  $('#games-list').classList.add('fade-in');
  document.querySelectorAll('[data-cat]').forEach((t) => { if (t.classList.contains('tile')) t.setAttribute('aria-pressed', String(t.dataset.cat === state.category)); });
}

async function renderGames() {
  const panel = $('#panel');
  panel.innerHTML = loadingHtml('Shuffling the decks…');
  try {
    if (!state.data) [state.data, state.hist] = await Promise.all([api.get('/games'), api.get('/games/history')]);
  } catch (err) { panel.innerHTML = errorHtml(err); $('#retry').onclick = renderGames; return; }
  if (state.category && !CATS.includes(state.category)) state.category = '';
  const { data, hist } = state;
  const moods = Object.entries(data.moods);
  panel.innerHTML = `
    ${ctx.prefs && !ctx.prefs.games_enabled ? `<div class="banner info">${icon('info')} Games are hidden from Home in your settings, but you can play here any time.</div>` : ''}
    <div class="cat-tiles" role="group" aria-label="Who are you playing with?">
      <button type="button" class="tile scrim-bottom" data-cat="" aria-pressed="${!state.category}">${photo('hero', { sizes: '(min-width: 1100px) 14vw, 40vw' })}
        <span class="tile-label"><strong>All games</strong><span>${data.games.length} games</span></span></button>
      ${GAME_CATS.map((c) => `<button type="button" class="tile scrim-bottom" data-cat="${c.id}" aria-pressed="${state.category === c.id}">${photo(c.photo, { sizes: '(min-width: 1100px) 14vw, 40vw' })}
        <span class="tile-label"><strong>${esc(c.label)}</strong><span>${esc(c.text)}</span></span></button>`).join('')}
    </div>
    <section class="quick-play" aria-labelledby="mood-h">
      <div><p class="eyebrow">${icon('sparkle')}Quick play</p><h2 id="mood-h">Not sure what to play?</h2>
        <p>Pick a mood for a mixed deck of questions from several games. Skip anything you like.</p></div>
      <div class="chips">${moods.map(([k, v]) => `<a class="chip" href="game-play.html${qs({ mood: k, category: state.category && state.category !== 'general' ? state.category : undefined })}">${esc(v)}</a>`).join('')}</div>
    </section>
    <div class="chips scroll fmt-chips" id="fmt-chips" role="group" aria-label="Filter by format">${formatChipsHtml()}</div>
    <div id="games-list">${gamesListHtml()}</div>
    <section class="panel" aria-labelledby="hist-h" style="margin-top:var(--space-6)"><h2 id="hist-h">Recently played</h2>
      ${hist.plays.length || hist.sessions.length ? `<ul class="list">
        ${hist.sessions.map((s) => `<li><span class="date-icon small">${icon('qr')}</span><div class="grow"><span class="title">${esc(s.title)} <span class="tag">Group · ${esc(s.session_code)}</span></span><span class="meta">${esc(fmtDate(s.created_at))}, ${s.participants} player${s.participants === 1 ? '' : 's'}, ${s.status === 'finished' ? 'finished' : 'open'}</span></div>${s.status !== 'finished' ? `<a class="btn btn-secondary btn-sm" href="game-session.html?id=${s.id}">Open</a>` : ''}</li>`).join('')}
        ${hist.plays.map((p) => `<li><span class="date-icon small">${icon('dice')}</span><div class="grow"><span class="title">${esc(p.title)}</span><span class="meta">${esc(fmtDate(p.played_at))}${p.contact_name ? ` with ${esc(p.contact_name)}` : ''}${p.summary ? `, ${esc(p.summary)}` : ''}</span></div><a class="btn btn-quiet btn-sm" href="game-play.html?slug=${esc(p.slug)}">Play again</a></li>`).join('')}
      </ul>` : '<p class="muted">Games you finish will be listed here, so you can pick up a favourite again.</p>'}
    </section>`;
  panel.onclick = (e) => {
    const c = e.target.closest('[data-cat]');
    if (c) {
      state.category = c.dataset.cat;
      state.format = '';
      history.replaceState(null, '', `${location.pathname}${qs({ category: state.category || undefined })}#games`);
      refreshGames();
      if (!c.classList.contains('tile')) $('.cat-tiles').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    const f = e.target.closest('[data-fmt]');
    if (f) { state.format = f.dataset.fmt; refreshGames(); }
    const g = e.target.closest('[data-group-game]');
    if (g) startGroupGame(g.dataset.groupGame, g.dataset.title);
  };
}

function startGroupGame(slug, title) {
  openModal({
    title: `Play ${title} together`,
    body: `<p>Everyone joins on their own phone by scanning a QR code or typing a short code. Guests don’t need an account.</p>
      <form id="grp" novalidate>
        <div class="field"><label for="g-count">Number of questions</label><select class="select" id="g-count" name="count">${[5, 10, 15, 20].map((n) => `<option ${n === 10 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <label class="check"><input type="checkbox" name="host_plays" checked><span><strong>I’m playing too</strong><span>Turn off if you’re only leading the game (for example, on a projector).</span></span></label>
        <div class="field"><label for="g-name">Your name in the game</label><input class="input" id="g-name" name="host_name" maxlength="30" value="${esc((ctx.user.name || '').split(' ')[0])}"></div>
      </form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="grp">Create game</button>',
    onMount(d) {
      const form = $('#grp', d);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await busy(d.querySelector('[type=submit]'), async () => {
          try {
            const res = await api.post('/sessions', { slug, ...formData(form) });
            if (res.participant_token) sessionStorage.setItem(`kindred-host-${res.id}`, res.participant_token);
            location.href = `game-session.html?id=${res.id}`;
          } catch (err) { showErrors(form, err); }
        });
      });
    },
  });
}

function renderJoin() {
  $('#panel').innerHTML = `<section class="panel" style="max-width:520px">
    <h2>Join a group game</h2><p class="muted">Enter the 6-character code shown on the host’s screen.</p>
    <form id="join-form" novalidate><div class="field"><label for="code">Game code</label><input class="input join-code" id="code" name="code" maxlength="8" autocomplete="off" autocapitalize="characters" style="font-size:1.8rem"></div>
    <button class="btn btn-primary" type="submit">Join game</button></form></section>`;
  $('#join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    location.href = `join.html?code=${encodeURIComponent($('#code').value.trim())}`;
  });
}

function show() {
  document.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === state.tab)));
  $('#panel').setAttribute('aria-labelledby', `tab-${state.tab}`);
  ({ starters: renderStarters, games: renderGames, join: renderJoin })[state.tab]();
}

function init() {
  $('#app').innerHTML = `
    <header class="page-head games-head">
      <div><p class="eyebrow">${icon('dice')}Conversations &amp; games</p><h1>Play together</h1><p>Games and questions for every kind of relationship — on one phone, around a table, or as a group on everyone’s phones.</p></div>
    </header>
    ${tabs()}<div id="panel" role="tabpanel"></div>`;
  $('.tabs').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    state.tab = t.dataset.tab;
    history.replaceState(null, '', `${location.pathname}${location.search}#${state.tab}`);
    show();
  });
  $('.tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const all = Array.from(document.querySelectorAll('[data-tab]'));
    const i = all.findIndex((t) => t.dataset.tab === state.tab);
    const n = all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length];
    n.focus(); n.click();
  });
  window.addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (['starters', 'games', 'join'].includes(h) && h !== state.tab) { state.tab = h; show(); }
  });
  show();
}

initShell({ active: 'connect' }).then(init).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
