'use strict';
/**
 * Conversation starters: personal ones derived from the user's own notes about a person (interests, topics,
 * recent memories), plus a library of original starters by relationship type and tone.
 */
const db = require('../config/db');
const contactsModel = require('../models/contacts');
const users = require('../models/users');
const ai = require('./integrations/aiAssistant');

const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const splitList = (s) => String(s || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

async function personalCandidates(userId, contact, depth) {
  const out = [];
  for (const interest of splitList(contact.interests).slice(0, 5)) {
    out.push({ text: `Have you been doing much ${lowerFirst(interest)} lately?`, basis: `Based on an interest you noted: ${interest}` });
    if (depth === 'meaningful') out.push({ text: `What do you love most about ${lowerFirst(interest)}? I'd love to hear.`, basis: `Based on an interest you noted: ${interest}` });
  }
  for (const topic of splitList(contact.conversation_topics).slice(0, 5)) {
    out.push({ text: `How are things going with ${lowerFirst(topic)}?`, basis: `Based on a topic you saved: ${topic}` });
  }
  const memories = await db.query(
    `SELECT title, memory_type FROM memories WHERE user_id = ? AND contact_id = ? AND memory_date >= CURRENT_DATE - INTERVAL 90 DAY
      ORDER BY memory_date DESC LIMIT 3`, [userId, contact.id]
  );
  for (const m of memories) {
    const t = m.title.replace(/[.!]+$/, '');
    if (['plan', 'conversation', 'milestone', 'achievement'].includes(m.memory_type)) {
      out.push({ text: `Last time we talked, you mentioned ${lowerFirst(t)}. How did it go?`, basis: `Based on a memory you recorded: ${m.title}` });
    } else {
      out.push({ text: `I was just thinking about ${lowerFirst(t)} — such a good memory. How have you been?`, basis: `Based on a memory you recorded: ${m.title}` });
    }
  }
  return out;
}

/**
 * @param {object} opts { contactId, kind, depth: 'light'|'meaningful', exclude: string[] }
 * @returns {{ text, source: 'personal'|'library', basis, kind, depth }}
 */
async function getStarter(userId, { contactId, kind, depth = 'light', exclude = [] } = {}) {
  const excluded = new Set(exclude);
  let kinds = kind ? [kind] : [];
  let personal = [];

  if (contactId) {
    const contact = await contactsModel.mustGet(userId, contactId);
    if (!kind) kinds = contact.categories.map((c) => c.kind);
    personal = (await personalCandidates(userId, contact, depth)).filter((p) => !excluded.has(p.text));
  }
  const prefs = await users.getPreferences(userId);
  if (ai.isEnabledFor(prefs)) {
    const aiText = await ai.suggestStarter({ kind: kinds[0], depth }).catch(() => null);
    if (aiText) return { text: aiText, source: 'ai', basis: 'Suggested by the AI assistant', kind: kinds[0] || 'any', depth };
  }

  // Mix: personal ideas come up about half the time when available, so suggestions feel varied.
  if (personal.length && Math.random() < 0.5) {
    const p = pick(personal);
    return { ...p, source: 'personal', kind: kinds[0] || 'any', depth };
  }

  const kindList = [...new Set([...kinds.filter((k) => k !== 'other'), 'any'])];
  const rows = await db.queryText(
    'SELECT text, kind FROM conversation_starters WHERE is_active = 1 AND depth = ? AND kind IN (?)', [depth, kindList]
  );
  let pool = rows.filter((r) => !excluded.has(r.text));
  if (!pool.length) pool = rows; // everything seen: start over rather than show nothing
  if (!pool.length && personal.length) return { ...pick(personal), source: 'personal', kind: kinds[0] || 'any', depth };
  const chosen = pick(pool);
  return {
    text: chosen.text, source: 'library', kind: chosen.kind, depth,
    basis: chosen.kind === 'any' ? 'A general conversation idea' : `An idea for ${chosen.kind === 'faith' ? 'faith & fellowship' : chosen.kind}`,
  };
}

module.exports = { getStarter };
