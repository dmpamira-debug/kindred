'use strict';
const bcrypt = require('bcryptjs');
const users = require('../models/users');
const config = require('../config/env');
const { unauthorized, conflict } = require('../utils/errors');
const { safeTz } = require('../utils/dates');

const ROUNDS = config.isTest ? 4 : 12;
// Compared against when an email doesn't exist, so response time doesn't reveal which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', ROUNDS);

function regenerate(req) {
  return new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
}

async function startSession(req, userId) {
  await regenerate(req);
  req.session.userId = userId;
}

async function register(req, res) {
  const { name, email, password, timezone } = req.body;
  if (await users.findByEmail(email)) throw conflict('An account with that email already exists. Try signing in instead.');
  const passwordHash = await bcrypt.hash(password, ROUNDS);
  let id;
  try {
    id = await users.create({ name, email, passwordHash, timezone: safeTz(timezone || config.defaultTimezone) });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('An account with that email already exists. Try signing in instead.');
    throw err;
  }
  await startSession(req, id);
  res.status(201).json({ user: await users.findById(id) });
}

async function login(req, res) {
  const { email, password } = req.body;
  const user = await users.findByEmail(email);
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) throw unauthorized('That email and password don’t match. Please try again.');
  await startSession(req, user.id);
  res.json({ user: await users.findById(user.id) });
}

function logout(req, res, next) {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('kindred.sid');
    res.json({ ok: true });
  });
}

async function me(req, res) {
  if (!req.session.userId) return res.json({ user: null });
  const user = await users.findById(req.session.userId);
  if (!user) {
    req.session.destroy(() => {});
    return res.json({ user: null });
  }
  const prefs = await users.getPreferences(user.id);
  res.json({ user, preferences: prefs });
}

module.exports = { register, login, logout, me, ROUNDS };
