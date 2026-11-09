'use strict';
const engine = require('../services/gameEngine');
const sessions = require('../services/gameSessionService');
const contactsModel = require('../models/contacts');
const { notFound } = require('../utils/errors');

const PARTICIPANT_HEADER = 'x-participant-token';

async function listGames(req, res) {
  const category = ['family', 'friends', 'couples', 'colleagues', 'faith'].includes(req.query.category) ? req.query.category : null;
  res.json({ games: await engine.listGames({ category }), moods: engine.MOODS });
}

async function getGame(req, res) {
  const g = await engine.getGame(req.params.slug);
  res.json({ game: g, custom_questions: await engine.listCustomQuestions(req.userId, g.slug) });
}

async function deck(req, res) {
  res.json(await engine.buildDeck(req.userId, req.params.slug, req.validQuery));
}

async function moodDeck(req, res) {
  res.json(await engine.buildMoodDeck(req.userId, req.validQuery));
}

async function addQuestion(req, res) {
  res.status(201).json({ question: await engine.addCustomQuestion(req.userId, req.params.slug, req.body) });
}

async function deleteQuestion(req, res) {
  await engine.deleteCustomQuestion(req.userId, Number(req.params.id));
  res.json({ ok: true });
}

async function recordPlay(req, res) {
  if (req.body.contact_id && !(await contactsModel.owns(req.userId, req.body.contact_id))) throw notFound('That person is not in your circle.');
  res.status(201).json({ id: await engine.recordPlay(req.userId, { slug: req.params.slug, ...req.body }) });
}

const history = async (req, res) => res.json({ plays: await engine.history(req.userId), sessions: await sessions.listForHost(req.userId) });

// ── Shared sessions: host side (signed in) ──
async function createSession(req, res) {
  const { slug, count, difficulty, host_plays: hostPlays, host_name: hostName } = req.body;
  const created = await sessions.create(req.userId, { slug, count, difficulty, hostPlays, hostName });
  res.status(201).json({ id: created.id, participant_token: created.hostParticipantToken, state: await sessions.hostState(req.userId, created.id) });
}
const hostState = async (req, res) => res.json({ state: await sessions.hostState(req.userId, Number(req.params.id)) });
const control = async (req, res) => res.json({ state: await sessions.control(req.userId, Number(req.params.id), req.body.action) });
async function removeParticipant(req, res) {
  await sessions.removeParticipant(req.userId, Number(req.params.id), Number(req.params.participantId));
  res.json({ ok: true });
}

// ── Shared sessions: public side (guests, no account) ──
const lookup = async (req, res) => res.json({ token: await sessions.lookupCode(req.body.code) });
async function join(req, res) {
  const p = await sessions.join(req.params.token, req.body.display_name, req.session && req.session.userId ? req.session.userId : null);
  res.status(201).json({ participant_token: p.token, name: p.name, state: await sessions.publicState(req.params.token, p.token) });
}
const publicState = async (req, res) => res.json({ state: await sessions.publicState(req.params.token, req.get(PARTICIPANT_HEADER)) });
async function answer(req, res) {
  await sessions.submitAnswer(req.params.token, req.get(PARTICIPANT_HEADER), req.body);
  res.json({ state: await sessions.publicState(req.params.token, req.get(PARTICIPANT_HEADER)) });
}

module.exports = {
  listGames, getGame, deck, moodDeck, addQuestion, deleteQuestion, recordPlay, history,
  createSession, hostState, control, removeParticipant, lookup, join, publicState, answer,
};
