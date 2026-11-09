// Host view for a shared group game (QR / link). Polls the server for state.
import { api } from './api.js';
import { initShell } from './shell.js';
import { icon } from './icons.js';
import { $, esc, loadingHtml, errorHtml, toast, toastError, params, copyText, confirmDialog } from './ui.js';
import { participantsList, questionArea, wireAnswers } from './session-view.js';

const id = Number(params().get('id'));
const hostToken = sessionStorage.getItem(`kindred-host-${id}`);
let state = null;
let lastVersion = -1;
let poll = null;
let draftAnswer = '';

function joinToken() {
  return state ? new URL(state.session.join_url).searchParams.get('t') : null;
}

async function refresh(force = false) {
  try {
    const res = await api.get(`/sessions/${id}`);
    let s = res.state;
    // If the host is playing, fetch their personal view (their answer status).
    if (hostToken && s.status === 'active') {
      try {
        const mine = await api.get(`/public/sessions/${new URL(s.session.join_url).searchParams.get('t')}/state`, { headers: { 'X-Participant-Token': hostToken } });
        s = { ...s, me: mine.state.me, shared_answers: mine.state.shared_answers };
      } catch { /* host may have been removed from play; continue as leader only */ }
    }
    if (!force && state && s.version === lastVersion) return;
    state = s;
    lastVersion = s.version;
    render();
  } catch (err) {
    if (!state) { $('#app').innerHTML = errorHtml(err); const r = $('#retry'); if (r) r.onclick = () => refresh(true); }
    if (err.status === 404 || err.status === 403) stop();
  }
}

function stop() { if (poll) clearInterval(poll); poll = null; }

function render() {
  const s = state;
  const app = $('#app');
  const fa = $('#fa');
  if (fa) draftAnswer = fa.value;
  const controls = {
    lobby: `<button class="btn btn-primary" data-ctl="start" ${s.participants.length ? '' : 'disabled'}>${icon('play')}Start the game</button>`,
    active: s.phase === 'question'
      ? `<button class="btn btn-primary" data-ctl="reveal">${icon('check')}${s.game.is_scored ? 'Reveal the answer' : 'Show answers'}</button>`
      : `<button class="btn btn-primary" data-ctl="next">${s.index + 1 >= s.total ? 'Finish game' : 'Next question'}</button>`,
    finished: '<a class="btn btn-primary" href="/pages/games.html#games">Back to games</a>',
  }[s.status];
  app.innerHTML = `
    <a class="btn btn-quiet" href="/pages/games.html#games">${icon('back')}Talk &amp; Play</a>
    <header class="page-head"><div><h1>${esc(s.game.title)}</h1><p>${esc(s.game.instructions || '')}</p></div>
      <div class="page-actions">${controls}${s.status !== 'finished' ? '<button class="btn btn-secondary" data-ctl="end">End game</button>' : ''}</div></header>
    <div class="grid-2">
      <div class="stack" id="play">${questionArea(s, { canAnswer: Boolean(hostToken) })}</div>
      <div class="stack">
        ${s.status !== 'finished' ? `<section class="panel" aria-labelledby="inv-h">
          <h2 id="inv-h">Invite people</h2>
          <div class="qr-box"><img src="${s.session.qr}" alt="QR code to join this game">
            <div><p class="muted" style="margin:0">Scan, or go to <strong>${esc(new URL(s.session.join_url).host)}/join</strong> and enter:</p>
              <p class="join-code" aria-label="Game code ${esc(s.session.code.split('').join(' '))}">${esc(s.session.code)}</p>
              <button class="btn btn-secondary btn-sm" data-copy>${icon('copy')}Copy invite link</button></div></div>
          <p class="subtle" style="margin-top:var(--space-3)">Guests only need a name. The link expires after 12 hours.</p>
        </section>` : ''}
        <section class="panel" aria-labelledby="pl-h"><h2 id="pl-h">Players (${s.participants.length})</h2>
          ${s.participants.length ? participantsList(s, { removable: s.status !== 'finished' }) : '<p class="muted">Nobody has joined yet.</p>'}</section>
      </div>
    </div>`;
  const nfa = $('#fa');
  if (nfa && draftAnswer) nfa.value = draftAnswer;
  if (hostToken) {
    wireAnswers($('#play'), s, async (answer, share) => {
      try {
        await api.post(`/public/sessions/${joinToken()}/answer`, { question_id: s.question.id, answer, share }, { headers: { 'X-Participant-Token': hostToken } });
        draftAnswer = '';
        refresh(true);
      } catch (err) { toastError(err); }
    });
  }
}

async function control(action) {
  if (action === 'end' && !(await confirmDialog({ title: 'End this game?', message: 'Everyone will see the final screen.', confirmText: 'End game' }))) return;
  try {
    const { state: s } = await api.post(`/sessions/${id}/control`, { action });
    state = null;
    lastVersion = -1;
    void s;
    await refresh(true);
    if (action === 'end') stop();
  } catch (err) { toastError(err); }
}

async function init() {
  $('#app').innerHTML = loadingHtml('Opening your game…');
  $('#app').addEventListener('click', async (e) => {
    const c = e.target.closest('[data-ctl]');
    if (c) control(c.dataset.ctl);
    if (e.target.closest('[data-copy]')) copyText(state.session.join_url);
    const k = e.target.closest('[data-kick]');
    if (k) { await api.del(`/sessions/${id}/participants/${k.dataset.kick}`).catch(toastError); toast('Player removed'); refresh(true); }
  });
  await refresh(true);
  poll = setInterval(() => {
    const typing = document.activeElement && document.activeElement.id === 'fa';
    if (!document.hidden && !typing) refresh();
  }, 2000);
}

initShell({ active: 'connect' }).then(init).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
