// Shared rendering for group games (host and guests).
import { icon } from './icons.js';
import { esc } from './ui.js';

const PROMPTS = {
  conversation: 'Type a short answer to share with the group, or just answer out loud.',
  guess: 'Write your guess.', story: 'Add the next line of the story.', two_truths: 'Write your three statements, or share out loud.',
  challenge: 'Note your team’s answer.', gratitude: 'Share something, or pass.', prayer: 'Share a prayer request if you’d like. You choose whether the group sees it.',
};

export function scoreboard(state) {
  if (!state.game.is_scored) return '';
  const ranked = [...state.participants].sort((a, b) => b.score - a.score);
  return `<div class="scoreboard" aria-label="Scores">${ranked.map((p) => `<span class="score-pill ${state.me && p.id === state.me.id ? 'current' : ''}">${esc(p.name)} ${p.score}</span>`).join('')}</div>`;
}

export function participantsList(state, { removable = false } = {}) {
  return `<ul class="list">${state.participants.map((p) => `<li>
    <span class="avatar avatar-sm" style="background:${p.online ? 'var(--primary)' : 'var(--ink-3)'};color:var(--on-primary);font-weight:700" aria-hidden="true">${esc(p.name[0].toUpperCase())}</span>
    <div class="grow"><span class="title">${esc(p.name)}${p.is_host ? ' (host)' : ''}</span><span class="meta">${p.online ? 'Connected' : 'Away'}${state.status === 'active' ? (p.answered ? ', answered' : ', thinking…') : ''}</span></div>
    ${removable && !p.is_host ? `<button class="icon-btn" data-kick="${p.id}" aria-label="Remove ${esc(p.name)}">${icon('x')}</button>` : ''}</li>`).join('')}</ul>`;
}

/** The question area for a participant. Answer controls only when the viewer is a participant. */
export function questionArea(state, { canAnswer = true } = {}) {
  if (state.status === 'lobby') {
    return `<article class="q-card"><p class="q-text">Waiting for the host to start…</p><p class="muted">${state.participants.length} ${state.participants.length === 1 ? 'person has' : 'people have'} joined ${esc(state.game.title)}.</p></article>`;
  }
  if (state.status === 'finished') {
    return `<article class="q-card"><p class="q-text">Thanks for playing!</p>${scoreboard(state)}</article>`;
  }
  const q = state.question;
  if (!q) return '';
  const type = state.game.game_type;
  const me = state.me;
  const reveal = state.phase === 'reveal';
  let controls = '';
  if (canAnswer && me) {
    if (me.answered && !reveal) controls = `<p class="tag tag-ok" style="font-size:var(--text-md)">${icon('check')} Answer sent. Waiting for others…</p>`;
    else if (!reveal && q.options && q.options.length) {
      controls = `<div class="options" ${type === 'would_you_rather' ? 'style="grid-template-columns:1fr 1fr"' : ''}>${q.options.map((o) => `<button class="option" data-answer="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
    } else if (!reveal) {
      controls = `<form id="free-answer" style="text-align:left"><label for="fa" class="sr-only">Your answer</label>
        <textarea class="textarea" id="fa" maxlength="600" placeholder="${esc(PROMPTS[type] || 'Your answer')}"></textarea>
        <label class="check"><input type="checkbox" id="fa-share" ${type === 'prayer' ? '' : 'checked'}><span>Show my answer to the group</span></label>
        <button class="btn btn-primary" type="submit">Send</button></form>`;
    }
  }
  let revealHtml = '';
  if (reveal) {
    if (q.correct_answer) {
      revealHtml += `<p style="margin-top:var(--space-4)"><strong>Answer: ${esc(q.correct_answer)}</strong></p>${q.explanation ? `<p class="muted">${esc(q.explanation)}</p>` : ''}`;
      if (me && me.answered) revealHtml += `<p class="tag ${me.is_correct ? 'tag-ok' : ''}" style="font-size:var(--text-md)">${me.is_correct ? 'You got it right!' : `You answered ${esc(me.my_answer)}`}</p>`;
    }
    if (state.shared_answers.length && !state.game.is_scored) {
      revealHtml += `<ul class="list shared-answers">${state.shared_answers.map((a) => `<li><strong>${esc(a.name)}</strong><br>${esc(a.answer)}</li>`).join('')}</ul>`;
    }
  }
  return `<article class="q-card">
    <p class="muted">Question ${state.index + 1} of ${state.total}</p>
    <p class="q-text">${esc(type === 'would_you_rather' ? 'Would you rather…' : q.text.replace(/\{name\}/g, 'someone in the group'))}</p>
    ${controls}${revealHtml}
    ${!reveal ? `<p class="subtle" style="margin-top:var(--space-4)">${state.answers_count} of ${state.participants.length} answered. Skipping is fine.</p>` : ''}
  </article>${state.game.is_scored ? `<div style="margin-top:var(--space-4)">${scoreboard(state)}</div>` : ''}`;
}

/** Wires answer controls inside root; submit(answer, share) returns a promise. */
export function wireAnswers(root, state, submit) {
  root.querySelectorAll('[data-answer]').forEach((b) => {
    b.onclick = () => { root.querySelectorAll('[data-answer]').forEach((x) => { x.disabled = true; }); b.classList.add('is-picked'); submit(b.dataset.answer, true); };
  });
  const form = root.querySelector('#free-answer');
  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const v = form.querySelector('#fa').value.trim();
      if (!v) { form.querySelector('#fa').focus(); return; }
      submit(v, form.querySelector('#fa-share').checked);
    };
  }
}
