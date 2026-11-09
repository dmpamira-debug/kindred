'use strict';
/**
 * Shared game sessions (link / QR code). Guests join with a display name only — no account needed.
 *
 * Security model
 *  - join_token: 128-bit random hex in the share link / QR code (unguessable).
 *  - session_code: 6-character code for typing in at /join.html (rate limited, expires).
 *  - Each participant gets a random 256-bit token; only its SHA-256 hash is stored.
 *  - Public state exposes the game, current question, display names and scores — nothing about the host's account.
 *
 * Real-time: clients poll GET .../state (cheap, versioned). The service is transport-agnostic, so a Socket.IO
 * layer can later broadcast `state_version` changes instead of polling.
 */
const crypto = require('crypto');
const QRCode = require('qrcode');
const db = require('../config/db');
const config = require('../config/env');
const engine = require('./gameEngine');
const users = require('../models/users');
const { notFound, badRequest, forbidden, gone, unauthorized } = require('../utils/errors');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_HOURS = 12;
const ONLINE_SECONDS = 20;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function randomCode() {
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Stable option order per session+question so every player sees the same layout on every poll. */
function seededShuffle(arr, seed) {
  const a = [...arr];
  let h = crypto.createHash('sha256').update(String(seed)).digest();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = h[i % h.length] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
    if (i % 16 === 0) h = crypto.createHash('sha256').update(h).digest();
  }
  return a;
}

function joinUrl(token) {
  return `${config.appUrl}/join.html?t=${token}`;
}

async function create(hostUserId, { slug, count = 10, difficulty, hostPlays = true, hostName }) {
  const game = await engine.getGame(slug);
  let pool = await engine.questionPool(game.id, hostUserId, { difficulty });
  if (!pool.length) pool = await engine.questionPool(game.id, hostUserId);
  if (!pool.length) throw badRequest('This game has no questions yet.');
  const order = engine.shuffle(pool).slice(0, Math.max(1, Math.min(count, 40))).map((q) => q.id);
  const token = crypto.randomBytes(16).toString('hex');
  const expires = new Date(Date.now() + SESSION_HOURS * 3600 * 1000);

  let sessionId;
  for (let attempt = 0; attempt < 5 && !sessionId; attempt += 1) {
    try {
      const res = await db.query(
        `INSERT INTO game_sessions (host_user_id, game_id, session_code, join_token, question_order, settings, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [hostUserId, game.id, randomCode(), token, JSON.stringify(order), JSON.stringify({ difficulty: difficulty || 'mixed' }), expires]
      );
      sessionId = res.insertId;
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
    }
  }
  if (!sessionId) throw new Error('Could not create a session code.');

  let hostParticipantToken = null;
  if (hostPlays) {
    const host = await users.findById(hostUserId);
    const p = await addParticipant(sessionId, hostName || host.name.split(' ')[0], { userId: hostUserId, isHost: true });
    hostParticipantToken = p.token;
  }
  return { id: sessionId, hostParticipantToken };
}

async function loadById(id) {
  return db.one(
    `SELECT s.*, g.slug, g.title, g.game_type, g.is_scored, g.instructions, g.description, g.timer_seconds, g.category
       FROM game_sessions s JOIN games g ON g.id = s.game_id WHERE s.id = ?`, [id]
  );
}

async function loadByToken(token) {
  if (!/^[a-f0-9]{32}$/.test(String(token || ''))) throw notFound('This game link is not valid.');
  const s = await db.one('SELECT id FROM game_sessions WHERE join_token = ?', [token]);
  if (!s) throw notFound('This game link is not valid.');
  const session = await loadById(s.id);
  if (new Date(session.expires_at) <= new Date()) throw gone('This game session has ended.');
  return session;
}

async function lookupCode(code) {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 6) throw badRequest('Game codes have 6 letters and numbers.');
  const s = await db.one("SELECT join_token, expires_at FROM game_sessions WHERE session_code = ? AND status <> 'finished'", [clean]);
  if (!s || new Date(s.expires_at) <= new Date()) throw notFound('We could not find an open game with that code.');
  return s.join_token;
}

async function addParticipant(sessionId, displayName, { userId = null, isHost = false } = {}) {
  let name = String(displayName || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  if (!name) throw badRequest('Please enter a name to join.');
  const [{ n }] = await db.query('SELECT COUNT(*) AS n FROM game_participants WHERE session_id = ?', [sessionId]);
  if (n >= 60) throw badRequest('This game is full.');
  const token = crypto.randomBytes(32).toString('hex');
  for (let i = 1; i <= 20; i += 1) {
    const tryName = i === 1 ? name : `${name} ${i}`;
    try {
      const res = await db.query(
        'INSERT INTO game_participants (session_id, display_name, user_id, is_host, guest_token_hash) VALUES (?, ?, ?, ?, ?)',
        [sessionId, tryName, userId, isHost ? 1 : 0, sha256(token)]
      );
      name = tryName;
      await bump(sessionId);
      return { id: res.insertId, name, token };
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
    }
  }
  throw badRequest('Please choose a different name.');
}

async function join(token, displayName, userId = null) {
  const s = await loadByToken(token);
  if (s.status === 'finished') throw gone('This game has already finished.');
  return addParticipant(s.id, displayName, { userId });
}

async function participantFor(sessionId, participantToken) {
  if (!participantToken || !/^[a-f0-9]{64}$/.test(participantToken)) return null;
  const p = await db.one('SELECT * FROM game_participants WHERE session_id = ? AND guest_token_hash = ?', [sessionId, sha256(participantToken)]);
  if (p) await db.query('UPDATE game_participants SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?', [p.id]);
  return p;
}

const bump = (sessionId) => db.query('UPDATE game_sessions SET state_version = state_version + 1 WHERE id = ?', [sessionId]);

async function currentQuestion(s) {
  const order = db.parseJson(s.question_order, []);
  const qid = order[s.question_index];
  if (!qid) return null;
  return db.one('SELECT * FROM questions WHERE id = ?', [qid]);
}

/** Build state. `viewer` = { participant, isHost }. Hosts see answers; guests see them only after reveal. */
async function buildState(s, viewer = {}) {
  const order = db.parseJson(s.question_order, []);
  const participants = await db.query(
    `SELECT id, display_name, is_host, score, team, TIMESTAMPDIFF(SECOND, last_seen_at, UTC_TIMESTAMP()) AS idle
       FROM game_participants WHERE session_id = ? ORDER BY joined_at`, [s.id]
  );
  const q = s.status === 'active' ? await currentQuestion(s) : null;
  let question = null;
  let answers = [];
  if (q) {
    const options = db.parseJson(q.answer_options, null);
    // The host usually plays too, so nobody (host included) sees the answer before it is revealed.
    const showAnswer = s.phase === 'reveal';
    question = {
      id: q.id, text: q.question_text, category: q.question_category,
      options: options ? (q.correct_answer ? seededShuffle(options, `${s.id}:${q.id}`) : options) : null,
      ...(showAnswer && q.correct_answer ? { correct_answer: q.correct_answer, explanation: q.explanation } : {}),
    };
    answers = await db.query(
      'SELECT participant_id, answer, share_with_group, is_correct FROM game_answers WHERE session_id = ? AND question_id = ?', [s.id, q.id]
    );
  }
  const answeredIds = new Set(answers.map((a) => a.participant_id));
  const nameOf = new Map(participants.map((p) => [p.id, p.display_name]));
  const me = viewer.participant || null;
  const mine = me ? answers.find((a) => a.participant_id === me.id) : null;

  let shared = [];
  if (q && s.phase === 'reveal') {
    shared = answers
      .filter((a) => a.share_with_group || (me && a.participant_id === me.id))
      .map((a) => ({ name: nameOf.get(a.participant_id), answer: a.answer, ...(s.is_scored ? { is_correct: Boolean(a.is_correct) } : {}) }));
  }

  return {
    version: s.state_version,
    game: { slug: s.slug, title: s.title, game_type: s.game_type, is_scored: Boolean(s.is_scored), instructions: s.instructions, timer_seconds: s.timer_seconds, category: s.category },
    status: s.status,
    phase: s.phase,
    index: s.question_index,
    total: order.length,
    question,
    participants: participants.map((p) => ({
      id: p.id, name: p.display_name, is_host: Boolean(p.is_host), score: s.is_scored ? p.score : undefined,
      answered: answeredIds.has(p.id), online: p.idle <= ONLINE_SECONDS,
    })),
    answers_count: answers.length,
    shared_answers: shared,
    me: me ? { id: me.id, name: me.display_name, answered: Boolean(mine), my_answer: mine ? mine.answer : null, is_correct: s.phase === 'reveal' && mine ? Boolean(mine.is_correct) : undefined } : null,
  };
}

async function publicState(token, participantToken) {
  const s = await loadByToken(token);
  const participant = await participantFor(s.id, participantToken);
  if (!participant) throw unauthorized('Please join the game first.');
  return buildState(s, { participant, isHost: false });
}

async function submitAnswer(token, participantToken, { question_id, answer, share = true }) {
  const s = await loadByToken(token);
  const p = await participantFor(s.id, participantToken);
  if (!p) throw unauthorized('Please join the game first.');
  if (s.status !== 'active' || s.phase !== 'question') throw badRequest('Answers are closed for this question.');
  const q = await currentQuestion(s);
  if (!q || q.id !== Number(question_id)) throw badRequest('That question has already moved on.');
  const text = String(answer || '').trim().slice(0, 600);
  if (!text) throw badRequest('Please write or choose an answer (or skip).');
  let isCorrect = null;
  if (q.correct_answer) {
    const options = db.parseJson(q.answer_options, []);
    if (!options.includes(text)) throw badRequest('Please choose one of the options.');
    isCorrect = text === q.correct_answer ? 1 : 0;
  }
  try {
    await db.query(
      'INSERT INTO game_answers (session_id, participant_id, question_id, answer, share_with_group, is_correct) VALUES (?, ?, ?, ?, ?, ?)',
      [s.id, p.id, q.id, text, share ? 1 : 0, isCorrect]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw badRequest('You have already answered this question.');
    throw err;
  }
  if (isCorrect) await db.query('UPDATE game_participants SET score = score + 1 WHERE id = ?', [p.id]);
  await bump(s.id);
  return { ok: true };
}

// ── Host controls (authenticated) ──
async function hostSession(hostUserId, sessionId) {
  const s = await loadById(sessionId);
  if (!s) throw notFound('Session not found.');
  if (s.host_user_id !== hostUserId) throw forbidden('Only the host can do that.');
  return s;
}

async function hostState(hostUserId, sessionId) {
  const s = await hostSession(hostUserId, sessionId);
  const participant = await db.one('SELECT * FROM game_participants WHERE session_id = ? AND is_host = 1 AND user_id = ?', [s.id, hostUserId]);
  const state = await buildState(s, { participant, isHost: true });
  const url = joinUrl(s.join_token);
  return {
    ...state,
    session: { id: s.id, code: s.session_code, join_url: url, expires_at: s.expires_at, qr: await QRCode.toDataURL(url, { margin: 1, width: 280 }) },
  };
}

async function control(hostUserId, sessionId, action) {
  const s = await hostSession(hostUserId, sessionId);
  const order = db.parseJson(s.question_order, []);
  if (new Date(s.expires_at) <= new Date()) throw gone('This session has expired.');
  switch (action) {
    case 'start':
      if (s.status !== 'lobby') throw badRequest('The game has already started.');
      await db.query("UPDATE game_sessions SET status = 'active', phase = 'question', question_index = 0 WHERE id = ?", [s.id]);
      break;
    case 'reveal':
      if (s.status !== 'active') throw badRequest('The game is not running.');
      await db.query("UPDATE game_sessions SET phase = 'reveal' WHERE id = ?", [s.id]);
      break;
    case 'next':
      if (s.status !== 'active') throw badRequest('The game is not running.');
      if (s.question_index + 1 >= order.length) {
        await db.query("UPDATE game_sessions SET status = 'finished' WHERE id = ?", [s.id]);
      } else {
        await db.query("UPDATE game_sessions SET question_index = question_index + 1, phase = 'question' WHERE id = ?", [s.id]);
      }
      break;
    case 'end':
      await db.query("UPDATE game_sessions SET status = 'finished' WHERE id = ?", [s.id]);
      break;
    default:
      throw badRequest('Unknown action.');
  }
  await bump(s.id);
  return hostState(hostUserId, sessionId);
}

async function removeParticipant(hostUserId, sessionId, participantId) {
  const s = await hostSession(hostUserId, sessionId);
  await db.query('DELETE FROM game_participants WHERE id = ? AND session_id = ? AND is_host = 0', [participantId, s.id]);
  await bump(s.id);
}

async function listForHost(hostUserId) {
  return db.query(
    `SELECT s.id, s.session_code, s.status, s.created_at, s.expires_at, g.title, g.slug,
            (SELECT COUNT(*) FROM game_participants p WHERE p.session_id = s.id) AS participants
       FROM game_sessions s JOIN games g ON g.id = s.game_id
      WHERE s.host_user_id = ? ORDER BY s.created_at DESC LIMIT 10`, [hostUserId]
  );
}

module.exports = {
  create, join, lookupCode, publicState, submitAnswer, hostState, control, removeParticipant, listForHost, seededShuffle,
};
