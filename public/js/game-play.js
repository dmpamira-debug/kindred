// Local game engine: one device, pass-and-play. Every format is driven by the shared game data (see game-meta.js).
import { api, qs } from './api.js';
import { initShell, ctx } from './shell.js';
import { icon } from './icons.js';
import { $, $$, esc, illustration, initials, loadingHtml, errorHtml, emptyHtml, toast, toastError, params, busy, openModal, showErrors, formData } from './ui.js';
import { getContacts } from './forms.js';
import { kindPhoto, slideshow, photoSet } from './photos.js';
import { formatOf, catLabel } from './game-meta.js';

const slug = params().get('slug');
const mood = params().get('mood');
const category = params().get('category') || '';
const S = { game: null, deck: [], i: 0, players: [], turn: 0, scores: {}, tally: {}, answered: false, timer: null, played: 0, skipped: 0, contactId: '', count: 10, difficulty: 'mixed', custom: [] };

// How each format asks for turns and what the card says above the question.
const TURN_TEXT = {
  conversation: '{p}, you answer first', guess: 'Everyone guesses about {p}', story: '{p}, you continue the story',
  two_truths: '{p}, share two truths and a lie', challenge: 'Team challenge', gratitude: '{p}, your turn to share',
  prayer: '{p}, share if you’d like', would_you_rather: '{p}, you choose first', this_or_that: 'Everyone picks — fast!', trivia: '{p}’s turn',
  never_have_i_ever: 'Everyone who has, tap your name', most_likely: 'Everyone votes', hot_seat: '{p} is in the hot seat', complete_sentence: '{p}, finish the sentence',
};
const EYEBROW = {
  never_have_i_ever: 'Never have I ever…', most_likely: 'Who is most likely to…', this_or_that: 'This or that?', would_you_rather: 'Would you rather…',
  complete_sentence: 'Complete the sentence', hot_seat: 'Hot seat question', two_truths: 'Two truths and a lie', trivia: 'Question', guess: 'Who knows best?',
};
const RULES = {
  never_have_i_ever: 'Read the card aloud. Everyone who has done it taps their name — then tell the story if you like. The tally is just for fun.',
  most_likely: 'Read the card and vote by tapping names. Kind teasing only — everyone can explain their vote.',
  hot_seat: 'One player sits in the hot seat for three questions, then the seat moves on. Passing is always allowed.',
  this_or_that: 'Everyone picks one, fast. Then explain your choice.',
  would_you_rather: 'Choose one option, then explain why. There are no wrong answers.',
  trivia: 'Take turns answering. One point for each correct answer.',
  complete_sentence: 'Finish the sentence in your own words. Everyone can answer, or just the player whose turn it is.',
};

const stopTimer = () => { if (S.timer) { clearInterval(S.timer); S.timer = null; } };
const type = (q) => (q && q.game_type) || S.game.game_type;
const player = () => S.players[S.turn % S.players.length];
const hotSeat = () => S.players[Math.floor(S.i / 3) % S.players.length];

async function setup() {
  stopTimer();
  const app = $('#app');
  app.innerHTML = loadingHtml('Shuffling the cards…');
  try {
    if (slug) {
      const { game, custom_questions: custom } = await api.get(`/games/${encodeURIComponent(slug)}`);
      S.game = game;
      S.custom = custom;
    } else if (mood) {
      S.game = { title: 'Quick play', game_type: 'conversation', is_scored: 0, mood: true, category: category || 'friends', description: 'A mixed deck of questions from several games.', instructions: 'Read a question aloud. Answer, discuss, or skip — it’s always your choice.' };
    } else throw Object.assign(new Error('Choose a game from Play together.'), { status: 404 });
  } catch (err) {
    app.innerHTML = err.status === 404
      ? emptyHtml({ iconName: 'dice', title: 'Game not found', text: err.message, action: '<a class="btn btn-primary" href="games.html">Browse games</a>' })
      : errorHtml(err);
    const r = $('#retry'); if (r) r.onclick = setup;
    return;
  }
  document.title = `${S.game.title} · Kindred`;
  const contacts = await getContacts().catch(() => []);
  const g = S.game;
  const f = mood ? { label: 'Mixed deck', icon: 'shuffle' } : formatOf(g);
  if (!S.players.length) S.players = [(ctx.user.name || 'Me').split(' ')[0]];
  const rule = RULES[g.game_type];
  app.innerHTML = `
    <div class="stage">
      <header class="play-hero scrim-bottom">${slideshow(photoSet(kindPhoto(g.category || 'friends', g.id || 0), 3), { sizes: '(min-width: 800px) 760px, 100vw' })}
        <a class="cover-back" href="games.html" aria-label="Back to all games">${icon('back')}</a>
        <div class="banner-text">
          <span class="cover-tags static"><span class="tag">${icon(f.icon)}${esc(f.label)}</span><span class="tag">${esc(catLabel(g.category))}</span>${g.is_scored ? '<span class="tag">Scored</span>' : ''}</span>
          <h1>${esc(g.title)}</h1><span>${esc(g.description || '')}</span></div>
      </header>
      <section class="panel how-to"><h2>${icon('info')}How to play</h2><p>${esc(g.instructions || rule || 'Read a card aloud and talk about it. Skip anything you like.')}</p></section>
      <section class="panel">
        <div class="panel-head"><h2>Who’s playing?</h2><span class="muted">${S.players.length} player${S.players.length === 1 ? '' : 's'}</span></div>
        <ul class="player-list" id="players"></ul>
        <form id="add-player" class="add-player"><label for="pname" class="sr-only">Player name</label>
          <input class="input" id="pname" maxlength="30" placeholder="Add a player’s name" autocomplete="off"><button class="btn btn-secondary" type="submit">${icon('plus')}Add</button></form>
        <p class="hint">Pass the phone around, or sit side by side. ${['never_have_i_ever', 'most_likely', 'hot_seat'].includes(g.game_type) ? 'This game is best with two or more players.' : ''}</p>
        <hr>
        <div class="form-grid">
          <div class="field"><label for="count">Number of cards</label><select class="select" id="count">${[5, 10, 15, 20].map((n) => `<option ${n === S.count ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          ${g.is_scored ? `<div class="field"><label for="diff">Difficulty</label><select class="select" id="diff">${['mixed', 'easy', 'medium', 'hard'].map((d) => `<option value="${d}" ${S.difficulty === d ? 'selected' : ''}>${d[0].toUpperCase()}${d.slice(1)}</option>`).join('')}</select></div>` : ''}
          ${g.timer_seconds ? `<div class="field"><span class="label">Timer</span><label class="check"><input type="checkbox" id="use-timer" ${g.is_scored ? 'checked' : ''}><span>${g.timer_seconds >= 60 ? `${g.timer_seconds / 60} minutes` : `${g.timer_seconds} seconds`} per ${g.is_scored ? 'question' : 'challenge'}</span></label></div>` : ''}
          <div class="field"><label for="with">Playing with someone from your circle? <span class="muted">(optional)</span></label>
            <select class="select" id="with"><option value="">No / a group</option>${contacts.map((c) => `<option value="${c.id}" ${String(c.id) === S.contactId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        </div>
        <div class="btn-row"><button class="btn btn-primary btn-lg" id="start">${icon('play')}Start playing</button>
          ${slug ? `<button class="btn btn-quiet" id="custom">${icon('plus')}Add your own card${S.custom && S.custom.length ? ` (${S.custom.length} added)` : ''}</button>` : ''}</div>
      </section>
    </div>`;
  const renderPlayers = () => {
    $('#players').innerHTML = S.players.map((p, i) => `<li><span class="p-avatar" aria-hidden="true">${esc(initials(p))}</span><span class="grow">${esc(p)}</span>
      ${S.players.length > 1 ? `<button class="icon-btn" data-rm="${i}" aria-label="Remove ${esc(p)}">${icon('x')}</button>` : ''}</li>`).join('');
    const head = $('#players').closest('.panel').querySelector('.panel-head .muted');
    head.textContent = `${S.players.length} player${S.players.length === 1 ? '' : 's'}`;
  };
  renderPlayers();
  $('#players').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { S.players.splice(Number(b.dataset.rm), 1); renderPlayers(); } };
  $('#add-player').onsubmit = (e) => {
    e.preventDefault();
    const n = $('#pname').value.trim();
    if (!n) { $('#pname').focus(); return; }
    if (S.players.some((p) => p.toLowerCase() === n.toLowerCase())) { toast(`${n} is already playing.`, 'error'); return; }
    if (S.players.length >= 20) { toast('Up to 20 players on one device. For bigger groups, use Group play.', 'error'); return; }
    S.players.push(n.slice(0, 30)); $('#pname').value = ''; renderPlayers(); $('#pname').focus();
  };
  $('#start').onclick = (e) => busy(e.target.closest('button'), start);
  const cb = $('#custom');
  if (cb) cb.onclick = addCustom;
}

function addCustom() {
  const g = S.game;
  const mcq = g.is_scored;
  const two = g.game_type === 'would_you_rather' || g.game_type === 'this_or_that';
  const label = { never_have_i_ever: 'Never have I ever…', most_likely: 'Who is most likely to…', complete_sentence: 'Sentence starter' }[g.game_type] || 'Question';
  openModal({
    title: 'Add your own card',
    body: `<form id="cq" novalidate>
      ${two ? `<div class="field"><label for="o1">First option</label><input class="input" id="o1" name="o1" maxlength="300"></div><div class="field"><label for="o2">Second option</label><input class="input" id="o2" name="o2" maxlength="300"></div>`
        : `<div class="field"><label for="qt">${esc(label)}</label><textarea class="textarea" id="qt" name="text" maxlength="600"></textarea>${g.game_type === 'guess' ? '<p class="hint">Use {name} where the spotlight player’s name should go.</p>' : ''}</div>`}
      ${mcq ? `<div class="field"><label for="ca">Correct answer</label><input class="input" id="ca" name="correct" maxlength="300"></div>
        <div class="field"><label for="w1">Wrong answers (one per line, at least one)</label><textarea class="textarea" id="w1" name="wrong"></textarea></div>` : ''}
      <p class="hint">Your cards are private and mixed into this game when you play.</p></form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="cq">Add card</button>',
    onMount(d, close) {
      const form = $('#cq', d);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const f = formData(form);
        let body;
        if (two) body = { options: [f.o1.trim(), f.o2.trim()].filter(Boolean) };
        else if (mcq) {
          const wrong = f.wrong.split('\n').map((x) => x.trim()).filter(Boolean);
          body = { text: f.text, correct_answer: f.correct.trim(), options: [f.correct.trim(), ...wrong].filter(Boolean) };
        } else body = { text: f.text };
        try { await api.post(`/games/${slug}/questions`, body); toast('Card added'); close(); setup(); } catch (err) { showErrors(form, err); }
      };
    },
  });
}

async function start() {
  S.count = Number($('#count').value);
  S.difficulty = $('#diff') ? $('#diff').value : 'mixed';
  S.contactId = $('#with').value;
  S.useTimer = $('#use-timer') ? $('#use-timer').checked : false;
  await deal();
}

async function deal() {
  try {
    const res = mood
      ? await api.get(`/games/mood${qs({ mood, category, count: S.count })}`)
      : await api.get(`/games/${slug}/deck${qs({ count: S.count, difficulty: S.game.is_scored ? S.difficulty : undefined })}`);
    if (mood) S.game = { ...S.game, ...res.game, mood: true };
    S.deck = res.questions;
  } catch (err) { toastError(err); return; }
  if (!S.deck.length) { toast('No cards found for that choice. Try another mood or difficulty.', 'error'); return; }
  S.i = 0; S.turn = 0; S.played = 0; S.skipped = 0;
  S.scores = Object.fromEntries(S.players.map((p) => [p, 0]));
  S.tally = Object.fromEntries(S.players.map((p) => [p, 0]));
  renderQuestion();
}

function interactiveHtml(q, t, options, scored) {
  if ((t === 'would_you_rather' || t === 'this_or_that') && options.length === 2) {
    return `<div class="choice-pair"><button class="option big" data-pick="0">${esc(options[0])}</button><span class="wyr-or">or</span><button class="option big" data-pick="1">${esc(options[1])}</button></div>`;
  }
  if (scored) return `<div class="options">${options.map((o, i) => `<button class="option" data-ans="${i}">${esc(o)}</button>`).join('')}</div>`;
  if (t === 'never_have_i_ever') {
    return S.players.length > 1
      ? `<p class="vote-label">Who has? Tap your name.</p><div class="vote-row">${S.players.map((p, i) => `<button class="vote" data-has="${i}" aria-pressed="false"><span class="p-avatar" aria-hidden="true">${esc(initials(p))}</span>${esc(p)}</button>`).join('')}</div>`
      : `<div class="vote-row"><button class="vote" data-has="0" aria-pressed="false">${icon('hand')}I have</button><button class="vote" data-hasnt aria-pressed="false">I haven’t</button></div>`;
  }
  if (t === 'most_likely') {
    return `<p class="vote-label">Tap a name for each vote.</p><div class="vote-row">${S.players.map((p, i) => `<button class="vote" data-vote="${i}"><span class="p-avatar" aria-hidden="true">${esc(initials(p))}</span>${esc(p)}<b class="vote-count" data-vc="${i}" hidden>0</b></button>`).join('')}</div>`;
  }
  return '';
}

function renderQuestion() {
  stopTimer();
  S.answered = false;
  S.cardVotes = {};
  S.cardHas = new Set();
  const q = S.deck[S.i];
  const t = type(q);
  const scored = Boolean(S.game.is_scored) && q.correct_answer;
  const p = t === 'hot_seat' ? hotSeat() : player();
  const text = q.text.replace(/\{name\}/g, p);
  const options = q.options || [];
  const last = S.i + 1 === S.deck.length;
  const two = (t === 'would_you_rather' || t === 'this_or_that') && options.length === 2;
  const main = two && t === 'would_you_rather' ? '' : t === 'most_likely' ? `${text.replace(/[.?!]$/, '')}?` : text;
  const showTally = (t === 'never_have_i_ever' || t === 'most_likely') && S.players.length > 1;

  $('#app').innerHTML = `
    <div class="stage play">
      <div class="stage-top">
        <button class="btn btn-quiet" id="quit">${icon('x')}End game</button>
        <div class="progress" role="progressbar" aria-valuemin="1" aria-valuemax="${S.deck.length}" aria-valuenow="${S.i + 1}" aria-label="Card ${S.i + 1} of ${S.deck.length}">
          <span class="progress-bar" style="width:${((S.i + 1) / S.deck.length) * 100}%"></span></div>
        <span class="progress-text">${S.i + 1} / ${S.deck.length}</span>
        ${S.useTimer ? `<span class="timer" id="timer" aria-live="off">${icon('clock')}<span></span></span>` : ''}
      </div>
      ${S.players.length > 1 || !['challenge', 'never_have_i_ever', 'most_likely'].includes(t) ? `<p class="turn-line"><span class="turn ${t === 'hot_seat' ? 'is-hot' : ''}">${icon(t === 'hot_seat' ? 'flame' : 'users')}${esc((TURN_TEXT[t] || '{p}’s turn').replace('{p}', p))}</span></p>` : ''}
      <article class="q-card flip t-${esc(t)}" aria-live="polite">
        <p class="q-eyebrow">${esc(EYEBROW[t] || (S.game.mood ? q.game_title || 'Question' : 'Question'))}</p>
        ${main ? `<p class="q-text ${t === 'complete_sentence' ? 'is-sentence' : ''}">${esc(main)}</p>` : ''}
        ${interactiveHtml(q, t, options, scored)}
        <div id="feedback" class="feedback" role="status"></div>
      </article>
      <div class="play-actions">
        <button class="btn btn-secondary" id="skip">Skip</button>
        <button class="btn btn-primary btn-lg" id="next" ${scored ? 'hidden' : ''}>${last ? `${icon('check')}Finish` : `Next card${icon('arrow')}`}</button>
      </div>
      ${S.game.is_scored ? `<div class="scoreboard" aria-label="Scores">${S.players.map((x) => `<span class="score-pill ${x === p ? 'current' : ''}">${esc(x)} <b>${S.scores[x]}</b></span>`).join('')}</div>`
        : showTally ? `<div class="scoreboard" aria-label="${t === 'most_likely' ? 'Votes so far' : 'Stories so far'}">${S.players.map((x) => `<span class="score-pill">${esc(x)} <b>${S.tally[x]}</b></span>`).join('')}</div>` : ''}
    </div>`;

  const feedback = $('#feedback');
  const finishAnswer = (chosenIdx) => {
    if (S.answered) return;
    S.answered = true;
    stopTimer();
    $$('[data-ans]').forEach((b, i) => {
      b.disabled = true;
      if (options[i] === q.correct_answer) { b.classList.add('is-correct'); b.insertAdjacentHTML('beforeend', `<span class="mark">${icon('check', 'Correct answer')}</span>`); }
      else if (i === chosenIdx) { b.classList.add('is-wrong'); b.insertAdjacentHTML('beforeend', `<span class="mark">${icon('x', 'Your answer')}</span>`); }
    });
    const right = chosenIdx !== null && options[chosenIdx] === q.correct_answer;
    if (right) S.scores[p] += 1;
    feedback.innerHTML = `<p class="fb ${right ? 'is-right' : ''}"><strong>${chosenIdx === null ? 'Time’s up!' : right ? `Correct, ${esc(p)}!` : 'Not quite.'}</strong> ${right ? '' : `The answer is <strong>${esc(q.correct_answer)}</strong>.`}</p>${q.explanation ? `<p class="muted">${esc(q.explanation)}</p>` : ''}`;
    $('#next').hidden = false;
    $('#skip').hidden = true;
    $('#next').focus();
  };

  if (scored) $$('[data-ans]').forEach((b) => { b.onclick = () => finishAnswer(Number(b.dataset.ans)); });
  $$('[data-pick]').forEach((b) => {
    b.onclick = () => {
      $$('[data-pick]').forEach((x) => x.classList.toggle('is-picked', x === b));
      feedback.innerHTML = `<p class="muted">${t === 'this_or_that' ? 'Now everyone else — then explain your picks.' : 'Now explain why — and see what everyone else would choose.'}</p>`;
    };
  });
  $$('[data-has]').forEach((b) => {
    b.onclick = () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on));
      const i = Number(b.dataset.has);
      if (on) S.cardHas.add(i); else S.cardHas.delete(i);
      const hn = $('[data-hasnt]'); if (hn) hn.setAttribute('aria-pressed', 'false');
      feedback.innerHTML = S.cardHas.size ? '<p class="muted">Story time — tell everyone what happened!</p>' : '';
    };
  });
  const hasnt = $('[data-hasnt]');
  if (hasnt) hasnt.onclick = () => { hasnt.setAttribute('aria-pressed', 'true'); S.cardHas.clear(); $$('[data-has]').forEach((x) => x.setAttribute('aria-pressed', 'false')); feedback.innerHTML = '<p class="muted">Would you like to, one day?</p>'; };
  $$('[data-vote]').forEach((b) => {
    b.onclick = () => {
      const i = Number(b.dataset.vote);
      S.cardVotes[i] = (S.cardVotes[i] || 0) + 1;
      const c = $(`[data-vc="${i}"]`); c.hidden = false; c.textContent = S.cardVotes[i];
      b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
      const top = Math.max(...Object.values(S.cardVotes));
      const leaders = Object.entries(S.cardVotes).filter(([, n]) => n === top).map(([k]) => S.players[k]);
      feedback.innerHTML = `<p class="muted">${leaders.length === 1 ? `${esc(leaders[0])} is in the lead` : `${esc(leaders.join(' & '))} are tied`} — explain your votes!</p>`;
    };
  });

  if (S.useTimer && S.game.timer_seconds) {
    let left = S.game.timer_seconds;
    const show = () => {
      const el = $('#timer span');
      if (!el) return;
      el.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left}s`;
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
  if (!skipped) {
    S.cardHas.forEach((i) => { S.tally[S.players[i]] += 1; });
    Object.entries(S.cardVotes).forEach(([i, n]) => { S.tally[S.players[i]] += n; });
  }
  if (skipped) S.skipped += 1; else S.played += 1;
  S.turn += 1;
  S.i += 1;
  if (S.i >= S.deck.length) finish(false);
  else renderQuestion();
}

function summaryLine(g, ranked, tallied) {
  if (g.is_scored) return ranked.map(([n, s]) => `${n} ${s}`).join(', ');
  if (tallied.length) return `${g.game_type === 'most_likely' ? 'Most votes' : 'Most stories'}: ${tallied.map(([n, s]) => `${n} ${s}`).join(', ')}`;
  return `${S.played} card${S.played === 1 ? '' : 's'} shared`;
}

async function finish(early) {
  stopTimer();
  const g = S.game;
  const ranked = Object.entries(S.scores).sort((a, b) => b[1] - a[1]);
  const talliedFormat = ['never_have_i_ever', 'most_likely'].includes(g.game_type) && S.players.length > 1;
  const tallied = talliedFormat ? Object.entries(S.tally).sort((a, b) => b[1] - a[1]).filter(([, n]) => n > 0) : [];
  const summary = summaryLine(g, ranked, tallied);
  if (slug && (S.played || S.skipped)) {
    api.post(`/games/${slug}/plays`, { contact_id: S.contactId || null, players: S.players, questions_played: S.played, summary: summary.slice(0, 300) }).catch(() => {});
  }
  const top = (list) => (list.length && list[0][1] > 0 ? list.filter(([, s]) => s === list[0][1]).map(([n]) => n) : []);
  const winners = g.is_scored && S.players.length > 1 ? top(ranked) : [];
  const tallyTop = top(tallied);
  $('#app').innerHTML = `
    <div class="stage">
      <article class="q-card finish-card">
        ${illustration(early ? 'chilling' : 'jumping', { cls: 'end-art', eager: true })}
        <p class="q-eyebrow">${early ? 'Game ended' : 'That’s the whole deck'}</p>
        <p class="q-text">${g.is_scored ? (winners.length ? `Well played, ${esc(winners.join(' & '))}!` : 'Thanks for playing!')
          : tallyTop.length ? (g.game_type === 'most_likely' ? `${esc(tallyTop.join(' & '))}: most likely to… everything!` : `${esc(tallyTop.join(' & '))} had the most stories to tell!`)
          : 'Hope it sparked a good conversation.'}</p>
        ${g.is_scored ? `<div class="scoreboard center">${ranked.map(([n, s]) => `<span class="score-pill">${esc(n)} <b>${s}</b></span>`).join('')}</div>`
          : tallied.length ? `<div class="scoreboard center">${tallied.map(([n, s]) => `<span class="score-pill">${esc(n)} <b>${s}</b></span>`).join('')}</div>`
          : `<p class="muted">You shared ${S.played} card${S.played === 1 ? '' : 's'}${S.skipped ? ` and skipped ${S.skipped}` : ''}.</p>`}
        <div class="btn-row center">
          <button class="btn btn-primary" id="again">${icon('shuffle')}New deck, same players</button>
          <button class="btn btn-secondary" id="setup">${icon('users')}Change players</button>
          <a class="btn btn-quiet" href="games.html">Choose another game</a>
          ${S.contactId ? `<a class="btn btn-quiet" href="contact-profile.html?id=${esc(S.contactId)}">Back to their page</a>` : ''}
        </div>
      </article>
    </div>`;
  $('#again').onclick = (e) => busy(e.target.closest('button'), deal);
  $('#setup').onclick = setup;
}

initShell({ active: 'connect' }).then(setup).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
