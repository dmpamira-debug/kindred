'use strict';
/**
 * Reusable game engine. Games are data (games + questions tables); this service builds decks for any game
 * type, mixes moods across games, handles custom decks and records play history.
 */
const db = require('../config/db');
const { notFound, badRequest } = require('../utils/errors');

const OPEN_TYPES = ['conversation', 'guess', 'story', 'two_truths', 'challenge', 'gratitude', 'prayer', 'would_you_rather'];
const MOODS = {
  quick: 'Quick questions', funny: 'Funny questions', light: 'Light conversations', personal: 'Personal conversations',
  deep: 'Deep conversations', memory: 'Memory Lane', wyr: 'Would You Rather?', guess: 'Guess About Me', story: 'Story Time',
};

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function serializeQuestion(q, { includeAnswer = true } = {}) {
  const options = db.parseJson(q.answer_options, null);
  return {
    id: q.id,
    text: q.question_text,
    options: options ? (q.correct_answer ? shuffle(options) : options) : null,
    ...(includeAnswer ? { correct_answer: q.correct_answer, explanation: q.explanation } : {}),
    difficulty: q.difficulty,
    category: q.question_category,
    is_custom: Boolean(q.owner_user_id),
    game_type: q.game_type,
  };
}

async function listGames({ category } = {}) {
  const rows = await db.query(
    `SELECT g.id, g.slug, g.title, g.category, g.description, g.instructions, g.game_type, g.is_scored, g.timer_seconds, g.supports_group,
            (SELECT COUNT(*) FROM questions q WHERE q.game_id = g.id AND q.owner_user_id IS NULL AND q.is_active = 1) AS question_count
       FROM games g WHERE g.is_active = 1 ${category ? 'AND g.category = ?' : ''} ORDER BY g.sort_order`,
    category ? [category] : []
  );
  return rows;
}

async function getGame(slug) {
  const g = await db.one('SELECT * FROM games WHERE slug = ? AND is_active = 1', [slug]);
  if (!g) throw notFound('That game was not found.');
  return g;
}

/** Questions for a game visible to this user (built-in + the user's own custom cards). */
async function questionPool(gameId, userId, { difficulty } = {}) {
  const params = [gameId, userId || 0];
  let sql = `SELECT q.*, g.game_type FROM questions q JOIN games g ON g.id = q.game_id
              WHERE q.game_id = ? AND q.is_active = 1 AND (q.owner_user_id IS NULL OR q.owner_user_id = ?)`;
  if (difficulty && difficulty !== 'mixed') { sql += ' AND q.difficulty = ?'; params.push(difficulty); }
  return db.query(sql, params);
}

async function buildDeck(userId, slug, { count = 10, difficulty } = {}) {
  const game = await getGame(slug);
  let pool = await questionPool(game.id, userId, { difficulty });
  if (!pool.length && difficulty) pool = await questionPool(game.id, userId);
  const deck = shuffle(pool).slice(0, Math.max(1, Math.min(count, 50)));
  return { game, questions: deck.map((q) => serializeQuestion(q)) };
}

/** A "mood" deck mixing open (unscored) questions across games, optionally limited to one relationship category. */
async function buildMoodDeck(userId, { mood, category, count = 12 }) {
  if (!MOODS[mood]) throw badRequest('Please choose a mood.');
  const params = [];
  let filter;
  if (mood === 'wyr') filter = "g.game_type = 'would_you_rather'";
  else if (mood === 'guess') filter = "g.game_type = 'guess'";
  else if (mood === 'story') filter = "g.game_type = 'story'";
  else { filter = "g.game_type = 'conversation' AND q.question_category = ?"; params.push(mood); }
  let sql = `SELECT q.*, g.game_type, g.title AS game_title FROM questions q JOIN games g ON g.id = q.game_id
              WHERE g.is_active = 1 AND q.is_active = 1 AND (q.owner_user_id IS NULL OR q.owner_user_id = ?) AND ${filter}`;
  params.unshift(userId);
  if (category) { sql += ' AND g.category = ?'; params.push(category); }
  const rows = await db.query(sql, params);
  return {
    game: { slug: `mood-${mood}`, title: MOODS[mood], game_type: mood === 'wyr' ? 'would_you_rather' : mood === 'guess' ? 'guess' : mood === 'story' ? 'story' : 'conversation', is_scored: 0, category: category || 'mixed', description: 'A mixed deck from several games.', instructions: 'Read a question aloud. Answer, discuss, or skip — it is always your choice.' },
    questions: shuffle(rows).slice(0, Math.min(count, 50)).map((q) => serializeQuestion(q)),
  };
}

async function addCustomQuestion(userId, slug, { text, options, correct_answer }) {
  const game = await getGame(slug);
  if (game.is_scored) {
    if (!options || options.length < 2 || !correct_answer || !options.includes(correct_answer)) {
      throw badRequest('Add at least two answer options and choose which one is correct.');
    }
  } else if (game.game_type === 'would_you_rather' && (!options || options.length !== 2)) {
    throw badRequest('Would You Rather questions need exactly two options.');
  }
  const qtext = game.game_type === 'would_you_rather' ? `${options[0]} — or — ${options[1]}?` : text;
  try {
    const res = await db.query(
      `INSERT INTO questions (game_id, owner_user_id, question_text, answer_options, correct_answer, difficulty, question_category)
       VALUES (?, ?, ?, ?, ?, 'easy', ?)`,
      [game.id, userId, qtext, options ? JSON.stringify(options) : null, game.is_scored ? correct_answer : null, game.is_scored ? 'trivia' : 'custom']
    );
    return serializeQuestion({ ...(await db.one('SELECT * FROM questions WHERE id = ?', [res.insertId])), game_type: game.game_type });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw badRequest('You already added that question.');
    throw err;
  }
}

async function listCustomQuestions(userId, slug) {
  const game = await getGame(slug);
  const rows = await db.query('SELECT q.*, ? AS game_type FROM questions q WHERE q.game_id = ? AND q.owner_user_id = ? ORDER BY q.created_at DESC', [game.game_type, game.id, userId]);
  return rows.map((q) => serializeQuestion(q));
}

async function deleteCustomQuestion(userId, questionId) {
  const res = await db.query('DELETE FROM questions WHERE id = ? AND owner_user_id = ?', [questionId, userId]);
  if (!res.affectedRows) throw notFound('That question was not found.');
}

async function recordPlay(userId, { slug, contact_id, players, questions_played, summary }) {
  const game = slug.startsWith('mood-') ? null : await getGame(slug);
  if (!game) return null; // mood decks are not tied to a single game
  const res = await db.query(
    'INSERT INTO game_plays (user_id, game_id, contact_id, players, questions_played, summary) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, game.id, contact_id || null, JSON.stringify(players || []), questions_played || 0, summary || null]
  );
  return res.insertId;
}

async function history(userId) {
  const rows = await db.query(
    `SELECT p.id, p.played_at, p.questions_played, p.summary, p.players, g.title, g.slug, g.category, c.name AS contact_name
       FROM game_plays p JOIN games g ON g.id = p.game_id LEFT JOIN contacts c ON c.id = p.contact_id
      WHERE p.user_id = ? ORDER BY p.played_at DESC LIMIT 20`, [userId]
  );
  return rows.map((r) => ({ ...r, players: db.parseJson(r.players, []) }));
}

module.exports = {
  OPEN_TYPES, MOODS, shuffle, serializeQuestion, listGames, getGame, questionPool, buildDeck, buildMoodDeck,
  addCustomQuestion, listCustomQuestions, deleteCustomQuestion, recordPlay, history,
};
