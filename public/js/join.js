// Public guest page: join a group game with a link, QR code or typed code. No account needed.
import { api } from './api.js';
import { BRAND_MARK, icon } from './icons.js';
import { $, esc, params, toastError, busy, showErrors, loadingHtml, emptyHtml } from './ui.js';
import { questionArea, wireAnswers } from './session-view.js';
import { slideshow, startSlideshows } from './photos.js';

let token = params().get('t');
let pToken = null;
let lastVersion = -1;
let poll = null;
let draft = '';

const storeKey = () => `kindred-guest-${token}`;
const hdr = () => ({ headers: { 'X-Participant-Token': pToken } });

// Full-screen photos behind a card. The slideshow is created once and kept while the card content changes.
function frame(inner) {
  let shell = document.querySelector('.join-full');
  if (!shell) {
    $('#app').innerHTML = `<div class="join-full">${slideshow(['friends-2', 'friends', 'couples-2', 'colleagues-2'])}
      <div class="join-card"><div style="margin-bottom:var(--space-4)"><a class="brand" href="./">${BRAND_MARK}<span class="brand-name">Kindred</span></a></div><main id="main"></main></div></div>`;
    startSlideshows();
    shell = document.querySelector('.join-full');
  }
  shell.querySelector('#main').innerHTML = inner;
}

function codeForm(prefill = '') {
  frame(`<section class="panel"><h1>Join a game</h1><p class="muted">Type the code shown on the host’s screen.</p>
    <form id="code-form" novalidate><div class="field"><label for="code">Game code</label><input class="input join-code" id="code" name="code" value="${esc(prefill)}" maxlength="8" autocomplete="off" autocapitalize="characters" style="font-size:1.8rem" autofocus></div>
    <button class="btn btn-primary" type="submit">Continue</button></form></section>`);
  const form = $('#code-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    await busy(form.querySelector('button'), async () => {
      try {
        const r = await api.post('/public/sessions/lookup', { code: $('#code').value });
        token = r.token;
        history.replaceState(null, '', `join.html?t=${token}`);
        nameForm();
      } catch (err) { showErrors(form, err); }
    });
  };
  if (prefill) form.requestSubmit();
}

function nameForm() {
  frame(`<section class="panel"><h1>What should we call you?</h1><p class="muted">Your name is only shown to people in this game.</p>
    <form id="name-form" novalidate><div class="field"><label for="dn">Your name</label><input class="input" id="dn" name="display_name" maxlength="30" autocomplete="nickname" autofocus></div>
    <button class="btn btn-primary" type="submit">${icon('play')}Join game</button></form>
    <p class="subtle" style="margin-top:var(--space-4)">No account needed. Answers are only used during this game.</p></section>`);
  const form = $('#name-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#dn').value.trim();
    if (!name) return showErrors(form, { details: { fields: { display_name: 'Please enter a name.' } } });
    await busy(form.querySelector('button'), async () => {
      try {
        const r = await api.post(`/public/sessions/${token}/join`, { display_name: name });
        pToken = r.participant_token;
        try { sessionStorage.setItem(storeKey(), pToken); } catch { /* private mode */ }
        play(r.state);
      } catch (err) { showErrors(form, err); }
    });
  };
}

function render(state) {
  const fa = $('#fa');
  if (fa) draft = fa.value;
  frame(`<header class="page-head"><div><h1>${esc(state.game.title)}</h1><p>Playing as <strong>${esc(state.me ? state.me.name : '')}</strong></p></div></header>
    <div id="play">${questionArea(state)}</div>`);
  const nfa = $('#fa');
  if (nfa && draft) nfa.value = draft;
  wireAnswers($('#play'), state, async (answer, share) => {
    try {
      const r = await api.post(`/public/sessions/${token}/answer`, { question_id: state.question.id, answer, share }, hdr());
      draft = '';
      lastVersion = r.state.version;
      render(r.state);
    } catch (err) { toastError(err); }
  });
  if (state.status === 'finished' && poll) { clearInterval(poll); poll = null; }
}

function play(initial) {
  lastVersion = initial.version;
  render(initial);
  poll = setInterval(async () => {
    if (document.hidden) return;
    if (document.activeElement && document.activeElement.id === 'fa') return; // don't interrupt typing
    try {
      const r = await api.get(`/public/sessions/${token}/state`, hdr());
      if (r.state.version !== lastVersion) { lastVersion = r.state.version; render(r.state); }
    } catch (err) {
      clearInterval(poll); poll = null;
      if (err.status === 401) { frame(emptyHtml({ iconName: 'users', title: 'You were removed from this game', text: 'Ask the host if you’d like to rejoin.', action: '<button class="btn btn-primary" id="rejoin">Join again</button>' })); $('#rejoin').onclick = nameForm; }
      else frame(emptyHtml({ iconName: 'info', title: err.status === 410 ? 'This game has ended' : 'Connection lost', text: err.message, action: '<a class="btn btn-primary" href="">Try again</a>' }));
    }
  }, 2000);
}

(async () => {
  if (!token) { codeForm(params().get('code') || ''); return; }
  frame(loadingHtml('Finding the game…'));
  try { pToken = sessionStorage.getItem(storeKey()); } catch { pToken = null; }
  if (pToken) {
    try {
      const r = await api.get(`/public/sessions/${token}/state`, hdr());
      play(r.state);
      return;
    } catch { pToken = null; }
  }
  nameForm();
})();
