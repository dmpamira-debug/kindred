// Let's Connect: conversation starters, games by relationship, mood decks, join a group game.
import { api, qs } from './api.js';
import { initShell, ctx } from './shell.js';
import { icon } from './icons.js';
import { $, esc, loadingHtml, errorHtml, emptyHtml, toast, toastError, copyText, params, KIND_LABELS, KIND_ICONS, fmtDate, busy, openModal, formData, showErrors } from './ui.js';
import { getContacts, reachOut } from './forms.js';
import { photo, kindPhoto } from './photos.js';

const CAT_PHOTO = { '': 'friends-2', family: 'family-2', friends: 'friends', couples: 'couples-2', colleagues: 'colleagues-2', faith: 'faith' };
const CAT_TEXT = { '': 'Every game', family: 'Around the table', friends: 'Laughs and real talk', couples: 'Just the two of you', colleagues: 'Break the ice', faith: 'Bible trivia & fellowship' };

const CATS = ['family', 'friends', 'couples', 'colleagues', 'faith'];
const TYPE_LABEL = {
  trivia: 'Quiz', conversation: 'Conversation', would_you_rather: 'Would you rather', guess: 'Guessing game', story: 'Story',
  two_truths: 'Icebreaker', challenge: 'Team challenge', gratitude: 'Gratitude', prayer: 'Prayer',
};
const state = { tab: location.hash === '#games' ? 'games' : location.hash === '#join' ? 'join' : 'starters', category: params().get('category') || '', seen: [] };

function tabs() {
  return `<div class="tabs" role="tablist" aria-label="Talk and Play">
    ${[['starters', 'What to say'], ['games', 'Games'], ['join', 'Join a game']].map(([id, label]) => `
      <button role="tab" id="tab-${id}" aria-controls="panel" aria-selected="${state.tab === id}" data-tab="${id}">${label}</button>`).join('')}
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
          <div class="field"><label for="st-kind">Relationship</label><select class="select" id="st-kind" name="kind"><option value="">Based on the person / any</option>${CATS.map((k) => `<option value="${k}">${esc(KIND_LABELS[k])}</option>`).join('')}</select></div>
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
async function renderGames() {
  const panel = $('#panel');
  panel.innerHTML = loadingHtml();
  let data;
  let hist;
  try {
    [data, hist] = await Promise.all([api.get(`/games${qs({ category: state.category })}`), api.get('/games/history')]);
  } catch (err) { panel.innerHTML = errorHtml(err); $('#retry').onclick = renderGames; return; }
  const moods = Object.entries(data.moods);
  panel.innerHTML = `
    ${ctx.prefs && !ctx.prefs.games_enabled ? `<div class="banner info">${icon('info')} Games are turned off in your settings, but you can still play here any time.</div>` : ''}
    <section class="panel" aria-labelledby="mood-h">
      <h2 id="mood-h">Quick play</h2>
      <p class="muted">Pick a mood and get a mixed deck of questions${state.category ? ` for ${esc(KIND_LABELS[state.category].toLowerCase())}` : ''}. Skip anything you like.</p>
      <div class="chips">${moods.map(([k, v]) => `<a class="chip" href="/pages/game-play.html${qs({ mood: k, category: state.category })}">${esc(v)}</a>`).join('')}</div>
    </section>
    <div class="tiles" role="group" aria-label="Choose who you’re playing with">
      ${['', ...CATS].map((k) => `<button type="button" class="tile scrim-bottom" aria-pressed="${state.category === k}" data-cat="${k}">${photo(CAT_PHOTO[k], { sizes: '(min-width: 1100px) 16vw, 42vw' })}
        <span class="tile-label"><strong>${esc(k ? KIND_LABELS[k] : 'All games')}</strong><span>${esc(CAT_TEXT[k])}</span></span></button>`).join('')}
    </div>
    ${CATS.filter((k) => !state.category || state.category === k).map((k) => {
      const games = data.games.filter((g) => g.category === k);
      if (!games.length) return '';
      return `<section class="game-row" aria-labelledby="h-${k}"><h2 id="h-${k}">${esc(KIND_LABELS[k])}</h2>
        <div class="carousel ${state.category ? 'is-grid' : ''}">${games.map((g, i) => `
          <article class="game-card">
            <a class="cover scrim-bottom" href="/pages/game-play.html?slug=${esc(g.slug)}" aria-label="Play ${esc(g.title)}">${photo(kindPhoto(k, i), { sizes: '(min-width: 1000px) 24vw, 70vw' })}
              <span class="cover-tags"><span class="tag">${esc(TYPE_LABEL[g.game_type])}</span>${g.is_scored ? '<span class="tag">Scored</span>' : ''}</span></a>
            <h3>${esc(g.title)}</h3><p>${esc(g.description)}</p>
            <div class="btn-row">
              <a class="btn btn-primary btn-sm" href="/pages/game-play.html?slug=${esc(g.slug)}">${icon('play')}Play here</a>
              ${g.supports_group ? `<button class="btn btn-secondary btn-sm" data-group-game="${esc(g.slug)}" data-title="${esc(g.title)}">${icon('qr')}Group</button>` : ''}
            </div></article>`).join('')}</div></section>`;
    }).join('')}
    <section class="panel" aria-labelledby="hist-h"><h2 id="hist-h">Recently played</h2>
      ${hist.plays.length || hist.sessions.length ? `<ul class="list">
        ${hist.sessions.map((s) => `<li>${icon('qr')}<div class="grow"><span class="title">${esc(s.title)} (group, code ${esc(s.session_code)})</span><span class="meta">${esc(fmtDate(s.created_at))}, ${s.participants} player${s.participants === 1 ? '' : 's'}, ${s.status === 'finished' ? 'finished' : 'open'}</span></div>${s.status !== 'finished' ? `<a class="btn btn-secondary btn-sm" href="/pages/game-session.html?id=${s.id}">Open</a>` : ''}</li>`).join('')}
        ${hist.plays.map((p) => `<li>${icon('dice')}<div class="grow"><span class="title">${esc(p.title)}</span><span class="meta">${esc(fmtDate(p.played_at))}${p.contact_name ? ` with ${esc(p.contact_name)}` : ''}${p.summary ? `, ${esc(p.summary)}` : ''}</span></div></li>`).join('')}
      </ul>` : '<p class="muted">Games you finish will be listed here.</p>'}
    </section>`;
  panel.onclick = (e) => {
    const c = e.target.closest('[data-cat]');
    if (c) { state.category = c.dataset.cat; history.replaceState(null, '', `${location.pathname}${qs({ category: state.category })}#games`); renderGames(); }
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
            location.href = `/pages/game-session.html?id=${res.id}`;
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
    location.href = `/join.html?code=${encodeURIComponent($('#code').value.trim())}`;
  });
}

function show() {
  document.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === state.tab)));
  $('#panel').setAttribute('aria-labelledby', `tab-${state.tab}`);
  ({ starters: renderStarters, games: renderGames, join: renderJoin })[state.tab]();
}

function init() {
  $('#app').innerHTML = `
    <div class="page-banner scrim-bottom">${photo('friends-2', { eager: true })}<p class="banner-text"><strong>Talk &amp; Play</strong><span>Something to say, or a game to play together</span></p></div>
    <header class="page-head"><div><h1>Talk &amp; Play</h1><p>Get an idea for what to say, or pick a game to play together.</p></div></header>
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
void emptyHtml;
