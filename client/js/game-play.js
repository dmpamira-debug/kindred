// Local game engine: one device, pass-and-play. Works for every game type from the shared game data.
import { api, qs } from './api.js';
import { initShell, ctx } from './shell.js';
import { icon } from './icons.js';
import { $, esc, illustration, loadingHtml, errorHtml, emptyHtml, toast, toastError, params, busy, openModal, showErrors, formData } from './ui.js';
import { getContacts } from './forms.js';
import { photo, kindPhoto } from './photos.js';

const slug = params().get('slug');
const mood = params().get('mood');
const category = params().get('category') || '';
const S = { game: null, deck: [], i: 0, players: [], turn: 0, scores: {}, answered: false, timer: null, played: 0, skipped: 0, contactId: '' };

const OPEN = new Set(['conversation', 'guess', 'story', 'two_truths', 'challenge', 'gratitude', 'prayer', 'would_you_rather']);
const TURN_TEXT = {
  conversation: '{p}, you answer first', guess: 'Everyone guesses about {p}', story: '{p}, you continue the story',
  two_truths: '{p}, share two truths and a lie', challenge: 'Team challenge', gratitude: '{p}, your turn to share',
  prayer: '{p}, share if you’d like', would_you_rather: '{p}, you choose first', trivia: '{p}’s turn',
};

function stopTimer() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }

async function setup() {
  const app = $('#app');
  app.innerHTML = loadingHtml('Shuffling the cards…');
  try {
    if (slug) {
      const { game, custom_questions: custom } = await api.get(`/games/${encodeURIComponent(slug)}`);
      S.game = game;
      S.custom = custom;
    } else if (mood) {
      S.game = { title: 'Quick play', game_type: 'conversation', is_scored: 0, mood: true, instructions: 'Read a question aloud. Answer, discuss, or skip — it’s always your choice.' };
    } else throw Object.assign(new Error('Choose a game from Talk & Play.'), { status: 404 });
  } catch (err) {
    app.innerHTML = err.status === 404
      ? emptyHtml({ iconName: 'dice', title: 'Game not found', text: err.message, action: '<a class="btn btn-primary" href="/pages/games.html#games">Browse games</a>' })
      : errorHtml(err);
    const r = $('#retry'); if (r) r.onclick = setup;
    return;
  }
  const contacts = await getContacts().catch(() => []);
  const g = S.game;
  const me = (ctx.user.name || 'Me').split(' ')[0];
  if (!S.players.length) S.players = [me];
  app.innerHTML = `
    <div class="stage">
      <header class="page-banner scrim-bottom">${photo(kindPhoto(g.category || category || 'friends', g.id || 0), { eager: true })}<a class="cover-back" href="/pages/games.html#games" aria-label="Back to all games">${icon('back')}</a><div class="banner-text"><h1 style="color:#fff;margin:0 0 4px;font-size:clamp(1.4rem,3.4vw,2.4rem);font-weight:800">${esc(g.title)}</h1><span>${esc(g.description || g.instructions || '')}</span></div></header>
      <section class="panel">
        <h2>Who’s playing?</h2>
        <p class="muted">${esc(g.instructions || '')} Pass the phone around, or sit side by side.</p>
        <ul class="list" id="players"></ul>
        <form id="add-player" class="btn-row" style="flex-wrap:nowrap;margin-top:var(--space-3)"><label for="pname" class="sr-only">Player name</label>
          <input class="input" id="pname" maxlength="30" placeholder="Add a player’s name"><button class="btn btn-secondary" type="submit">${icon('plus')}Add</button></form>
        <hr>
        <div class="form-grid">
          <div class="field"><label for="count">Questions</label><select class="select" id="count">${[5, 10, 15, 20].map((n) => `<option ${n === 10 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          ${g.is_scored ? `<div class="field"><label for="diff">Difficulty</label><select class="select" id="diff"><option value="mixed">Mixed</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></div>` : ''}
          ${g.timer_seconds ? `<div class="field"><span class="label">Timer</span><label class="check"><input type="checkbox" id="use-timer" ${g.is_scored ? 'checked' : ''}><span>${g.timer_seconds >= 60 ? `${g.timer_seconds / 60} minutes` : `${g.timer_seconds} seconds`} per ${g.is_scored ? 'question' : 'challenge'}</span></label></div>` : ''}
          <div class="field"><label for="with">Playing with someone from your circle? <span class="muted">(optional)</span></label>
            <select class="select" id="with"><option value="">No / a group</option>${contacts.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
        </div>
        <div class="btn-row"><button class="btn btn-primary" id="start">${icon('play')}Start playing</button>
          ${slug ? `<button class="btn btn-quiet" id="custom">${icon('plus')}Add your own question${S.custom && S.custom.length ? ` (${S.custom.length} added)` : ''}</button>` : ''}</div>
      </section>
    </div>`;
  const renderPlayers = () => {
    $('#players').innerHTML = S.players.map((p, i) => `<li><span class="grow"><strong>${esc(p)}</strong></span>${S.players.length > 1 ? `<button class="icon-btn" data-rm="${i}" aria-label="Remove ${esc(p)}">${icon('x')}</button>` : ''}</li>`).join('');
  };
  renderPlayers();
  $('#players').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { S.players.splice(Number(b.dataset.rm), 1); renderPlayers(); } };
  $('#add-player').onsubmit = (e) => {
    e.preventDefault();
    const n = $('#pname').value.trim();
    if (!n) return;
    if (S.players.length >= 20) { toast('Up to 20 players on one device. For bigger groups, play on everyone’s phones.', 'error'); return; }
    S.players.push(n.slice(0, 30)); $('#pname').value = ''; renderPlayers(); $('#pname').focus();
  };
  $('#start').onclick = (e) => busy(e.target.closest('button'), start);
  const cb = $('#custom');
  if (cb) cb.onclick = addCustom;
}

function addCustom() {
  const g = S.game;
  const mcq = g.is_scored;
  const wyr = g.game_type === 'would_you_rather';
  openModal({
    title: 'Add your own question',
    body: `<form id="cq" novalidate>
      ${wyr ? `<div class="field"><label for="o1">First option</label><input class="input" id="o1" name="o1" maxlength="300"></div><div class="field"><label for="o2">Second option</label><input class="input" id="o2" name="o2" maxlength="300"></div>`
        : `<div class="field"><label for="qt">Question</label><textarea class="textarea" id="qt" name="text" maxlength="600"></textarea>${g.game_type === 'guess' ? '<p class="hint">Use {name} where the spotlight player’s name should go.</p>' : ''}</div>`}
      ${mcq ? `<div class="field"><label for="ca">Correct answer</label><input class="input" id="ca" name="correct" maxlength="300"></div>
        <div class="field"><label for="w1">Wrong answers (one per line, at least one)</label><textarea class="textarea" id="w1" name="wrong"></textarea></div>` : ''}
      <p class="hint">Your questions are private and mixed into this game when you play.</p></form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="cq">Add question</button>',
    onMount(d, close) {
      const form = $('#cq', d);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const f = formData(form);
        let body;
        if (wyr) body = { options: [f.o1.trim(), f.o2.trim()].filter(Boolean) };
        else if (mcq) {
          const wrong = f.wrong.split('\n').map((x) => x.trim()).filter(Boolean);
          body = { text: f.text, correct_answer: f.correct.trim(), options: [f.correct.trim(), ...wrong].filter(Boolean) };
        } else body = { text: f.text };
        try { await api.post(`/games/${slug}/questions`, body); toast('Question added'); close(); setup(); } catch (err) { showErrors(form, err); }
      };
    },
  });
}

async function start() {
  const count = Number($('#count').value);
  S.contactId = $('#with').value;
  S.useTimer = $('#use-timer') ? $('#use-timer').checked : false;
  try {
    const res = mood
      ? await api.get(`/games/mood${qs({ mood, category, count })}`)
      : await api.get(`/games/${slug}/deck${qs({ count, difficulty: $('#diff') ? $('#diff').value : undefined })}`);
    if (mood) S.game = { ...res.game, mood: true };
    S.deck = res.questions;
  } catch (err) { toastError(err); return; }
  if (!S.deck.length) { toast('No questions found for that choice. Try another mood or difficulty.', 'error'); return; }
  S.i = 0; S.turn = 0; S.played = 0; S.skipped = 0;
  S.scores = Object.fromEntries(S.players.map((p) => [p, 0]));
  renderQuestion();
}

const player = () => S.players[S.turn % S.players.length];

function renderQuestion() {
  stopTimer();
  S.answered = false;
  const q = S.deck[S.i];
  const type = q.game_type || S.game.game_type;
  const scored = Boolean(S.game.is_scored) && q.correct_answer;
  const p = player();
  const text = q.text.replace(/\{name\}/g, p);
  const app = $('#app');
  const options = q.options || [];
  app.innerHTML = `
    <div class="stage">
      <div class="stage-top">
        <button class="btn btn-quiet" id="quit">${icon('x')}End game</button>
        <span class="muted" aria-live="polite">Question ${S.i + 1} of ${S.deck.length}</span>
        ${S.useTimer ? `<span class="timer" id="timer" aria-live="off">${icon('clock')}<span></span></span>` : ''}
      </div>
      ${S.players.length > 1 || type !== 'challenge' ? `<p><span class="turn">${icon('users')}${esc((TURN_TEXT[type] || '{p}’s turn').replace('{p}', p))}</span></p>` : ''}
      <article class="q-card flip" aria-live="polite">
        <p class="q-text">${esc(type === 'would_you_rather' ? 'Would you rather…' : text)}</p>
        ${type === 'would_you_rather' && options.length === 2 ? `<div class="options" style="grid-template-columns:1fr auto 1fr">
            <button class="option" data-pick="0">${esc(options[0])}</button><span class="wyr-or">or</span><button class="option" data-pick="1">${esc(options[1])}</button></div>`
          : scored ? `<div class="options">${options.map((o, i) => `<button class="option" data-ans="${i}">${esc(o)}</button>`).join('')}</div>` : ''}
        <div id="feedback" role="status" style="margin-top:var(--space-4)"></div>
      </article>
      <div class="btn-row" style="justify-content:space-between;margin-top:var(--space-4)">
        <button class="btn btn-secondary" id="skip">Skip this question</button>
        <button class="btn btn-primary" id="next" ${scored ? 'hidden' : ''}>${S.i + 1 === S.deck.length ? 'Finish' : 'Next question'}</button>
      </div>
      ${S.game.is_scored && S.players.length ? `<div class="scoreboard" style="margin-top:var(--space-5)" aria-label="Scores">${S.players.map((x) => `<span class="score-pill ${x === p ? 'current' : ''}">${esc(x)} ${S.scores[x]}</span>`).join('')}</div>` : ''}
    </div>`;

  const feedback = $('#feedback');
  const finishAnswer = (chosenIdx) => {
    if (S.answered) return;
    S.answered = true;
    stopTimer();
    const btns = Array.from(document.querySelectorAll('[data-ans]'));
    btns.forEach((b, i) => {
      b.disabled = true;
      if (options[i] === q.correct_answer) { b.classList.add('is-correct'); b.insertAdjacentHTML('beforeend', `<span class="mark">${icon('check', 'Correct answer')}</span>`); }
      else if (i === chosenIdx) { b.classList.add('is-wrong'); b.insertAdjacentHTML('beforeend', `<span class="mark">${icon('x', 'Your answer')}</span>`); }
    });
    const right = chosenIdx !== null && options[chosenIdx] === q.correct_answer;
    if (right) S.scores[p] += 1;
    feedback.innerHTML = `<p><strong>${chosenIdx === null ? 'Time’s up!' : right ? 'Correct!' : 'Not quite.'}</strong> ${right ? '' : `The answer is <strong>${esc(q.correct_answer)}</strong>.`}</p>${q.explanation ? `<p class="muted">${esc(q.explanation)}</p>` : ''}`;
    $('#next').hidden = false;
    $('#skip').hidden = true;
    $('#next').focus();
  };

  if (scored) document.querySelectorAll('[data-ans]').forEach((b) => { b.onclick = () => finishAnswer(Number(b.dataset.ans)); });
  document.querySelectorAll('[data-pick]').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('[data-pick]').forEach((x) => x.classList.toggle('is-picked', x === b));
      feedback.innerHTML = '<p class="muted">Now explain why — and see what everyone else would choose.</p>';
    };
  });

  if (S.useTimer && S.game.timer_seconds) {
    let left = S.game.timer_seconds;
    const show = () => {
      const t = $('#timer span');
      if (!t) return;
      t.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left}s`;
      $('#timer').classList.toggle('low', left <= 10);
    };
    show();
    S.timer = setInterval(() => {
      left -= 1; show();
      if (left <= 0) {
        stopTimer();
        if (scored) finishAnswer(null);
        else feedback.innerHTML = '<p><strong>Time’s up!</strong> Share what you came up with.</p>';
      }
    }, 1000);
  }

  $('#next').onclick = () => advance(false);
  $('#skip').onclick = () => advance(true);
  $('#quit').onclick = () => finish(true);
}

function advance(skipped) {
  if (skipped) S.skipped += 1; else S.played += 1;
  S.turn += 1;
  S.i += 1;
  if (S.i >= S.deck.length) finish(false);
  else renderQuestion();
}

async function finish(early) {
  stopTimer();
  const g = S.game;
  const ranked = Object.entries(S.scores).sort((a, b) => b[1] - a[1]);
  const summary = g.is_scored ? ranked.map(([n, s]) => `${n} ${s}`).join(', ') : `${S.played} question${S.played === 1 ? '' : 's'} shared`;
  if (slug && (S.played || S.skipped)) {
    api.post(`/games/${slug}/plays`, { contact_id: S.contactId || null, players: S.players, questions_played: S.played, summary }).catch(() => {});
  }
  const top = ranked.length && ranked[0][1] > 0 && S.players.length > 1 ? ranked.filter(([, s]) => s === ranked[0][1]).map(([n]) => n) : [];
  $('#app').innerHTML = `
    <div class="stage">
      <article class="q-card">
        ${illustration(early ? 'chilling' : 'jumping', { cls: 'end-art', eager: true })}
        <p class="q-text">${early ? 'Game ended.' : 'That’s the end of the deck!'}</p>
        ${g.is_scored ? `<p>${top.length ? `Well played, ${esc(top.join(' & '))}!` : 'Thanks for playing!'}</p><div class="scoreboard" style="justify-content:center">${ranked.map(([n, s]) => `<span class="score-pill">${esc(n)} ${s}</span>`).join('')}</div>`
          : `<p class="muted">You shared ${S.played} question${S.played === 1 ? '' : 's'}${S.skipped ? ` and skipped ${S.skipped}` : ''}. Hope it sparked a good conversation.</p>`}
        <div class="btn-row" style="justify-content:center;margin-top:var(--space-5)">
          <button class="btn btn-primary" id="again">${icon('play')}Play again</button>
          <a class="btn btn-secondary" href="/pages/games.html#games">Choose another game</a>
          ${S.contactId ? `<a class="btn btn-quiet" href="/pages/contact-profile.html?id=${esc(S.contactId)}">Back to their profile</a>` : ''}
        </div>
      </article>
    </div>`;
  $('#again').onclick = setup;
}

initShell({ active: 'connect' }).then(setup).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
