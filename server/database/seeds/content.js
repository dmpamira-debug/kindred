'use strict';
/** Idempotently syncs built-in games, questions and conversation starters into the database. */
const db = require('../../config/db');
const { games, starters } = require('./content-data');

function normaliseQuestion(item) {
  if (typeof item === 'string') return { text: item, category: 'light' };
  if (Array.isArray(item)) return { text: item[0], category: item[1] || 'light' };
  if (item.answer !== undefined) {
    return {
      text: item.q, options: item.options, answer: item.answer, difficulty: item.difficulty || 'easy',
      explanation: item.explanation || null, category: 'trivia',
    };
  }
  return { text: item.q === 'Would you rather…' ? `${item.options[0]} — or — ${item.options[1]}?` : item.q, options: item.options, category: item.category || 'light' };
}

async function seedContent() {
  let order = 0;
  for (const g of games) {
    order += 10;
    await db.query(
      `INSERT INTO games (slug, title, category, description, instructions, game_type, is_scored, difficulty, timer_seconds, supports_group, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), category = VALUES(category), description = VALUES(description),
         instructions = VALUES(instructions), game_type = VALUES(game_type), is_scored = VALUES(is_scored),
         difficulty = VALUES(difficulty), timer_seconds = VALUES(timer_seconds), sort_order = VALUES(sort_order)`,
      [g.slug, g.title, g.category, g.description, g.instructions || null, g.game_type, g.is_scored ? 1 : 0,
        g.is_scored ? 'mixed' : 'easy', g.timer_seconds || null, order]
    );
    const game = await db.one('SELECT id FROM games WHERE slug = ?', [g.slug]);
    for (const raw of g.questions) {
      const q = normaliseQuestion(raw);
      const existing = await db.one(
        'SELECT id FROM questions WHERE game_id = ? AND owner_user_id IS NULL AND question_text = ?', [game.id, q.text]
      );
      const values = [q.options ? JSON.stringify(q.options) : null, q.answer ?? null, q.explanation ?? null, q.difficulty || 'easy', q.category];
      if (existing) {
        await db.query(
          'UPDATE questions SET answer_options = ?, correct_answer = ?, explanation = ?, difficulty = ?, question_category = ?, is_active = 1 WHERE id = ?',
          [...values, existing.id]
        );
      } else {
        await db.query(
          `INSERT INTO questions (game_id, owner_user_id, question_text, answer_options, correct_answer, explanation, difficulty, question_category)
           VALUES (?, NULL, ?, ?, ?, ?, ?, ?)`,
          [game.id, q.text, ...values]
        );
      }
    }
  }

  for (const [kind, depths] of Object.entries(starters)) {
    for (const [depth, list] of Object.entries(depths)) {
      for (const text of list) {
        await db.query('INSERT IGNORE INTO conversation_starters (kind, depth, text) VALUES (?, ?, ?)', [kind, depth, text]);
      }
    }
  }

  const [g] = await db.query('SELECT COUNT(*) AS n FROM games WHERE is_active = 1');
  const [q] = await db.query('SELECT COUNT(*) AS n FROM questions WHERE owner_user_id IS NULL AND is_active = 1');
  const [s] = await db.query('SELECT COUNT(*) AS n FROM conversation_starters WHERE is_active = 1');
  return { games: g.n, questions: q.n, starters: s.n };
}

module.exports = { seedContent };
