'use strict';
/**
 * End-to-end API tests against a REAL MySQL/MariaDB database (no mocks).
 * Uses a separate database: <DB_NAME>_test (dropped and rebuilt on every run).
 *   npm test
 */
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
process.env.DB_NAME = `${process.env.DB_NAME || 'relationship_platform'}_test`;
process.env.SCHEDULER_ENABLED = 'false';

const assert = require('assert/strict');
const { spawn } = require('child_process');
const path = require('path');

const results = [];
let server;
let base;

async function startApp() {
  delete require.cache[require.resolve('../server/app')];
  const { createApp } = require('../server/app');
  await new Promise((resolve) => { server = createApp().listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
}
async function stopApp() {
  await new Promise((r) => server.close(r));
  await require('../server/config/db').close();
}

/** Tiny client with its own cookie jar. */
function client() {
  let cookie = '';
  async function req(method, url, body, { headers = {}, form, raw = false, csrf = true } = {}) {
    const h = { ...(csrf ? { 'X-Requested-With': 'kindred' } : {}), ...headers };
    if (cookie) h.Cookie = cookie;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers: h, body: payload, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    if (raw) return res;
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, body: json, text };
  }
  return {
    get: (u, o) => req('GET', `/api${u}`, undefined, o),
    post: (u, b, o) => req('POST', `/api${u}`, b, o),
    patch: (u, b, o) => req('PATCH', `/api${u}`, b, o),
    put: (u, b, o) => req('PUT', `/api${u}`, b, o),
    del: (u, b, o) => req('DELETE', `/api${u}`, b, o),
    raw: (m, u, o) => req(m, u, undefined, { ...o, raw: true }),
  };
}

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.log(`  ✗ ${name}\n      ${err.message.split('\n').join('\n      ')}`);
  }
}

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
const ymdIn = (n) => { const d = new Date(Date.now() + n * 86400000); return `1990-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// 1×1 PNG
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082', 'hex');

async function main() {
  const { migrate } = require('../server/database/migrate');
  await migrate({ reset: true, log: () => {} });
  await startApp();
  console.log(`Testing against database ${process.env.DB_NAME}\n`);

  const A = client();
  const B = client();
  let aUser; let family; let friend; let cats;

  await test('1. A user can register, sign out and sign in', async () => {
    let r = await A.post('/auth/register', { name: 'Amina Test', email: 'Amina@Example.com', password: 'correct-horse-1', timezone: 'Africa/Kigali' });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.body.user.email, 'amina@example.com');
    assert.equal(r.body.user.password_hash, undefined, 'password hash must never be returned');
    aUser = r.body.user;
    r = await A.post('/auth/register', { name: 'Dup', email: 'amina@example.com', password: 'whatever-123' });
    assert.equal(r.status, 409);
    r = await A.post('/auth/logout');
    assert.equal(r.status, 200);
    r = await A.get('/dashboard');
    assert.equal(r.status, 401);
    r = await A.post('/auth/login', { email: 'amina@example.com', password: 'wrong-password' });
    assert.equal(r.status, 401);
    r = await A.post('/auth/login', { email: 'AMINA@example.com', password: 'correct-horse-1' });
    assert.equal(r.status, 200);
    r = await A.get('/auth/me');
    assert.equal(r.body.user.id, aUser.id);
    await B.post('/auth/register', { name: 'Bruno Other', email: 'bruno@example.com', password: 'another-pass-2' });
  });

  await test('Onboarding saves groups, people, availability and preferences', async () => {
    const r = await A.post('/account/onboarding', {
      groups: ['family', 'friends'], people: [{ name: 'Onboard Person', kind: 'friends' }],
      availability: ['evenings', 'weekends'], preferences: { gentle_reminders: true, games_enabled: false },
    });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.user.onboarding_completed, 1);
    const av = await A.get('/availability');
    assert.ok(av.body.slots.length >= 5);
    const me = await A.get('/auth/me');
    assert.equal(me.body.preferences.games_enabled, 0);
  });

  await test('2. A user can add a family member', async () => {
    cats = (await A.get('/categories')).body.categories;
    assert.equal(cats.length, 6);
    const fam = cats.find((c) => c.kind === 'family');
    const r = await A.post('/contacts', { name: 'Mama Grace', category_ids: [fam.id], phone: '+250 788 123 456', birthday: ymdIn(3) });
    assert.equal(r.status, 201, r.text);
    family = r.body.contact;
    assert.deepEqual(family.categories.map((c) => c.kind), ['family']);
    assert.equal(family.effective_frequency, 7);
  });

  await test('3. A user can add a friend (quick add with just a name)', async () => {
    const fr = cats.find((c) => c.kind === 'friends');
    let r = await A.post('/contacts', { name: 'Daniel', category_ids: [fr.id] });
    assert.equal(r.status, 201, r.text);
    friend = r.body.contact;
    r = await A.post('/contacts', { name: 'No Group Person' });
    assert.equal(r.body.contact.categories[0].kind, 'other', 'defaults to Other');
  });

  await test('4. A user can update a person (details, groups, rhythm, birthday sync)', async () => {
    const fam = cats.find((c) => c.kind === 'family');
    const fr = cats.find((c) => c.kind === 'friends');
    let r = await A.patch(`/contacts/${friend.id}`, { email: 'daniel@example.com', category_ids: [fr.id, fam.id], preferred_contact_frequency: 14, interests: 'football, photography', birthday: '1995-01-15' });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.contact.categories.length, 2);
    assert.equal(r.body.contact.effective_frequency, 14);
    const dates = (await A.get(`/contacts/${friend.id}`)).body.important_dates;
    assert.equal(dates.filter((d) => d.date_type === 'birthday').length, 1);
    r = await A.patch(`/contacts/${friend.id}`, { birthday: null });
    assert.equal((await A.get(`/contacts/${friend.id}`)).body.important_dates.length, 0, 'clearing birthday removes the date');
  });

  await test('5. A user can record a conversation', async () => {
    let r = await A.post('/interactions', { contact_id: friend.id, interaction_type: 'call', interaction_date: daysAgo(40), initiated_by: 'me', is_meaningful: true, description: 'Talked about his new job' });
    assert.equal(r.status, 201, r.text);
    for (const n of [50, 60]) await A.post('/interactions', { contact_id: friend.id, interaction_type: 'message', interaction_date: daysAgo(n), initiated_by: 'me' });
    r = await A.get(`/contacts/${friend.id}`);
    assert.equal(r.body.interactions.length, 3);
    assert.match(r.body.insights.insights[0].text, /initiated most of your recent recorded conversations/);
    r = await A.post('/interactions', { contact_id: friend.id, interaction_type: 'call', interaction_date: new Date(Date.now() + 5 * 86400000).toISOString() });
    assert.equal(r.status, 400, 'future dates are rejected');
  });

  await test('6. The dashboard suggests someone to reconnect with, and dismissing works', async () => {
    let r = await A.get('/dashboard');
    assert.equal(r.status, 200, r.text);
    const all = (await A.get('/suggestions')).body.suggestions;
    const rec = all.find((s) => s.type === 'reconnect' && s.contact.id === friend.id);
    assert.ok(rec, `expected a reconnect suggestion for Daniel, got ${JSON.stringify(all.map((s) => s.key))}`);
    assert.equal(rec.source, 'suggestion');
    assert.match(rec.basis, /Last recorded conversation/);
    r = await A.post('/suggestions/respond', { key: rec.key, action: 'dismissed' });
    assert.equal(r.status, 200);
    assert.ok(!(await A.get('/suggestions')).body.suggestions.find((s) => s.key === rec.key), 'dismissed suggestion is hidden');
    r = await A.post('/suggestions/pause', { days: 3 });
    assert.ok(r.body.paused_until);
    const paused = await A.get('/suggestions');
    assert.equal(paused.body.paused, true);
    assert.ok(!paused.body.suggestions.some((s) => s.type === 'reconnect'));
    await A.post('/suggestions/pause', { days: 0 });
  });

  await test('7. A user can create, postpone and complete a reminder', async () => {
    let r = await A.post('/reminders', { contact_id: family.id, title: 'Call Mama', reminder_date: new Date(Date.now() - 60000).toISOString(), reminder_type: 'call' });
    assert.equal(r.status, 201, r.text);
    const rem = r.body.reminder;
    let s = (await A.get('/suggestions')).body.suggestions;
    assert.ok(s.find((x) => x.key === `reminder:${rem.id}`), 'due reminder appears in suggestions');
    r = await A.post(`/reminders/${rem.id}/postpone`, { days: 1 });
    assert.ok(new Date(r.body.reminder.reminder_date) > new Date());
    r = await A.patch(`/reminders/${rem.id}`, { status: 'done' });
    assert.equal(r.body.reminder.status, 'done');
    s = (await A.get('/reminders')).body.reminders;
    assert.ok(!s.find((x) => x.id === rem.id));
  });

  await test('8. A user can see an upcoming birthday', async () => {
    const r = await A.get('/dates?within_days=30');
    const b = r.body.dates.find((d) => d.contact_id === family.id && d.date_type === 'birthday');
    assert.ok(b, 'birthday listed');
    assert.ok(b.next.daysAway >= 2 && b.next.daysAway <= 4, `daysAway ${b.next.daysAway}`);
    const d = await A.get('/dashboard');
    assert.ok(d.body.upcoming_dates.some((x) => x.id === b.id));
    assert.ok((await A.get('/suggestions')).body.suggestions.some((x) => x.type === 'birthday'));
  });

  await test('9. A user can generate, save and rate conversation starters', async () => {
    const seen = new Set();
    let personal = false;
    for (let i = 0; i < 12; i += 1) {
      const r = await A.get(`/starters?contact_id=${friend.id}&depth=light`);
      assert.equal(r.status, 200, r.text);
      seen.add(r.body.starter.text);
      if (r.body.starter.source === 'personal') personal = true;
    }
    assert.ok(seen.size > 2, 'starters vary');
    assert.ok(personal, 'personal starters use interests');
    const r = await A.get('/starters?kind=faith&depth=meaningful');
    assert.ok(['faith', 'any'].includes(r.body.starter.kind));
    const s = await A.post('/starters/saved', { text: r.body.starter.text, is_useful: true });
    assert.equal(s.status, 201);
    assert.equal((await A.get('/starters/saved')).body.starters.length, 1);
  });

  let sessionState; let joinToken; let guestToken;
  await test('10. A user can play a game (local deck, custom card, history, mood deck)', async () => {
    let r = await A.get('/games');
    assert.ok(r.body.games.length >= 25);
    for (const cat of ['family', 'friends', 'couples', 'colleagues', 'faith']) assert.ok(r.body.games.some((g) => g.category === cat), cat);
    r = await A.get('/games/bible-trivia/deck?count=5');
    assert.equal(r.body.questions.length, 5);
    for (const q of r.body.questions) assert.ok(q.options.includes(q.correct_answer));
    r = await A.post('/games/bible-trivia/questions', { text: 'Custom: who walked on water with Jesus?', options: ['Peter', 'John'], correct_answer: 'Peter' });
    assert.equal(r.status, 201, r.text);
    const bOwn = await B.get('/games/bible-trivia');
    assert.equal(bOwn.body.custom_questions.length, 0, 'custom cards are private');
    r = await A.get('/games/mood?mood=deep&category=couples&count=5');
    assert.ok(r.body.questions.length >= 1);
    r = await A.get('/games/friends-would-you-rather/deck?count=3');
    assert.equal(r.body.questions[0].options.length, 2);
    r = await A.post('/games/bible-trivia/plays', { players: ['Amina', 'Daniel'], questions_played: 5, summary: 'Amina 3, Daniel 2', contact_id: friend.id });
    assert.equal(r.status, 201);
    assert.equal((await A.get('/games/history')).body.plays.length, 1);
  });

  await test('10b. Group game: QR/code join as a guest, answer, reveal, score, finish', async () => {
    let r = await A.post('/sessions', { slug: 'bible-trivia', count: 2, host_plays: true, host_name: 'Amina' });
    assert.equal(r.status, 201, r.text);
    sessionState = r.body.state;
    assert.match(sessionState.session.qr, /^data:image\/png;base64,/);
    joinToken = new URL(sessionState.session.join_url).searchParams.get('t');
    const guest = client();
    r = await guest.post('/public/sessions/lookup', { code: sessionState.session.code.toLowerCase() });
    assert.equal(r.body.token, joinToken);
    r = await guest.post(`/public/sessions/${joinToken}/join`, { display_name: 'Youth Leader' });
    assert.equal(r.status, 201, r.text);
    guestToken = r.body.participant_token;
    const H = { headers: { 'X-Participant-Token': guestToken } };
    r = await guest.get(`/public/sessions/${joinToken}/state`, H);
    assert.equal(r.body.state.status, 'lobby');
    assert.ok(!JSON.stringify(r.body).includes('amina@example.com'), 'no host account details leak');
    r = await guest.get(`/sessions/${sessionState.session.id}`);
    assert.equal(r.status, 401, 'guests cannot use host endpoints');
    r = await B.post(`/sessions/${sessionState.session.id}/control`, { action: 'start' });
    assert.equal(r.status, 403, 'other users cannot control the session');
    await A.post(`/sessions/${sessionState.session.id}/control`, { action: 'start' });
    r = await guest.get(`/public/sessions/${joinToken}/state`, H);
    const q = r.body.state.question;
    assert.equal(q.correct_answer, undefined, 'answer hidden before reveal');
    const first = await guest.get(`/public/sessions/${joinToken}/state`, H);
    assert.deepEqual(first.body.state.question.options, q.options, 'option order is stable between polls');
    const qRow = await require('../server/config/db').one('SELECT correct_answer FROM questions WHERE id = ?', [q.id]);
    r = await guest.post(`/public/sessions/${joinToken}/answer`, { question_id: q.id, answer: qRow.correct_answer }, H);
    assert.equal(r.status, 200, r.text);
    r = await guest.post(`/public/sessions/${joinToken}/answer`, { question_id: q.id, answer: qRow.correct_answer }, H);
    assert.equal(r.status, 400, 'one answer per question');
    await A.post(`/sessions/${sessionState.session.id}/control`, { action: 'reveal' });
    r = await guest.get(`/public/sessions/${joinToken}/state`, H);
    assert.equal(r.body.state.question.correct_answer, qRow.correct_answer);
    assert.equal(r.body.state.me.is_correct, true);
    assert.equal(r.body.state.participants.find((p) => p.name === 'Youth Leader').score, 1);
    await A.post(`/sessions/${sessionState.session.id}/control`, { action: 'next' });
    await A.post(`/sessions/${sessionState.session.id}/control`, { action: 'next' });
    r = await guest.get(`/public/sessions/${joinToken}/state`, H);
    assert.equal(r.body.state.status, 'finished');
    r = await guest.get(`/public/sessions/${joinToken}/state`, { headers: { 'X-Participant-Token': 'f'.repeat(64) } });
    assert.equal(r.status, 401, 'bad participant tokens are rejected');
    r = await guest.get('/public/sessions/0123456789abcdef0123456789abcdef/state', H);
    assert.equal(r.status, 404);
  });

  let memory;
  await test('11. A user can record a memory with a photo, and it drives a follow-up', async () => {
    const fd = new FormData();
    fd.append('title', 'Daniel was preparing for an important interview');
    fd.append('memory_type', 'plan');
    fd.append('contact_id', String(friend.id));
    fd.append('memory_date', new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10));
    fd.append('follow_up_date', new Date(Date.now() - 86400000).toISOString().slice(0, 10));
    fd.append('image', new Blob([PNG], { type: 'image/png' }), 'photo.png');
    let r = await A.post('/memories', undefined, { form: fd });
    assert.equal(r.status, 201, r.text);
    memory = r.body.memory;
    assert.match(memory.image_path, /^\/media\/\d+\/[a-f0-9]{32}\.png$/);
    const img = await A.raw('GET', memory.image_path);
    assert.equal(img.status, 200);
    const s = (await A.get('/suggestions')).body.suggestions.find((x) => x.key === `followup:${memory.id}`);
    assert.ok(s, 'follow-up suggestion created');
    assert.match(s.title, /important interview/);
    const bad = new FormData();
    bad.append('title', 'Not an image');
    bad.append('memory_date', '2026-01-01');
    bad.append('image', new Blob([Buffer.from('<script>alert(1)</script> padding padding')], { type: 'image/png' }), 'x.png');
    r = await A.post('/memories', undefined, { form: bad });
    assert.equal(r.status, 400, 'fake images are rejected by content, not by name');
  });

  await test('12. A user cannot access another user’s private information', async () => {
    const checks = [
      ['get', `/contacts/${family.id}`], ['patch', `/contacts/${family.id}`, { name: 'Hacked' }], ['del', `/contacts/${family.id}`],
      ['patch', `/memories/${memory.id}`, { title: 'Hacked' }], ['del', `/memories/${memory.id}`],
      ['post', `/contacts/${family.id}/archive`, {}],
    ];
    for (const [m, u, b] of checks) {
      const r = await B[m](u, b);
      assert.equal(r.status, 404, `${m.toUpperCase()} ${u} should be 404 for another user, got ${r.status}`);
    }
    let r = await B.post('/interactions', { contact_id: family.id, interaction_date: daysAgo(1) });
    assert.equal(r.status, 404, 'cannot log interactions against someone else’s contact');
    r = await B.post('/reminders', { contact_id: family.id, title: 'x', reminder_date: daysAgo(-1) });
    assert.equal(r.status, 404);
    r = await B.get('/contacts');
    assert.equal(r.body.contacts.length, 0);
    r = await B.get('/memories');
    assert.equal(r.body.memories.length, 0);
    r = await B.get(`/starters?contact_id=${friend.id}`);
    assert.equal(r.status, 404);
    const img = await B.raw('GET', memory.image_path);
    assert.equal(img.status, 404, 'private photos are not served to others');
    const anon = await client().raw('GET', memory.image_path);
    assert.equal(anon.status, 404);
    r = await B.get(`/interactions?contact_id=${friend.id}`);
    assert.equal(r.body.interactions.length, 0);
    assert.equal((await A.get(`/contacts/${family.id}`)).body.contact.name, 'Mama Grace', 'data untouched');
  });

  await test('Notifications are generated once (deduplicated) and can be read', async () => {
    const svc = require('../server/services/notificationService');
    const db = require('../server/config/db');
    await db.query("UPDATE user_preferences SET quiet_start = NULL, quiet_end = NULL WHERE user_id = ?", [aUser.id]);
    await db.query("DELETE FROM availability WHERE user_id = ?", [aUser.id]);
    const first = await svc.runForUser(aUser.id);
    const second = await svc.runForUser(aUser.id);
    assert.ok(first >= 1, `expected notifications, got ${first}`);
    assert.equal(second, 0, 'no duplicates on re-run');
    const r = await A.get('/notifications');
    assert.ok(r.body.unread >= 1);
    await A.post('/notifications/read-all');
    assert.equal((await A.get('/notifications')).body.unread, 0);
  });

  await test('15a. Invalid input is rejected with clear field errors', async () => {
    let r = await A.post('/contacts', { name: '' });
    assert.equal(r.status, 400);
    assert.ok(r.body.details.fields.name);
    r = await A.post('/contacts', { name: 'X', email: 'not-an-email' });
    assert.equal(r.body.details.fields.email, 'Please enter a valid email address.');
    r = await A.post('/contacts', { name: 'X', birthday: '2026-02-30' });
    assert.equal(r.status, 400);
    r = await A.post('/auth/register', { name: 'x', email: 'x@example.com', password: 'short' });
    assert.equal(r.status, 400);
    r = await A.get('/contacts/abc');
    assert.equal(r.status, 400);
    r = await A.post('/contacts', { name: 'No CSRF header' }, { csrf: false });
    assert.equal(r.status, 403, 'requests without the app header are blocked');
    r = await A.post('/contacts', { name: "Robert'); DROP TABLE contacts;--" });
    assert.equal(r.status, 201, 'SQL-looking input is stored safely as text');
    r = await A.get(`/contacts?q=${encodeURIComponent("' OR 1=1 --")}`);
    assert.equal(r.body.contacts.length, 0);
  });

  await test('Data export and archive', async () => {
    let r = await A.get('/account/export');
    assert.equal(r.status, 200);
    assert.ok(r.body.people.length >= 3 && r.body.memories.length === 1);
    r = await A.post(`/contacts/${family.id}/archive`, { archived: true });
    assert.equal(r.body.contact.is_archived, 1);
    assert.ok(!(await A.get('/contacts')).body.contacts.some((c) => c.id === family.id));
    assert.ok((await A.get('/contacts?archived=1')).body.contacts.some((c) => c.id === family.id));
    await A.post(`/contacts/${family.id}/archive`, { archived: false });
  });

  await test('14. Data persists after restarting the server', async () => {
    await stopApp();
    await startApp();
    const r = await A.get(`/contacts/${friend.id}`);
    assert.equal(r.status, 200, 'session survives restart (stored in MySQL)');
    assert.equal(r.body.contact.email, 'daniel@example.com');
    assert.equal(r.body.interactions.length, 3);
  });

  await test('15b. A failed database connection is handled gracefully (503, friendly message)', async () => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], {
      env: { ...process.env, NODE_ENV: 'development', PORT: '0', DB_PORT: '1', SCHEDULER_ENABLED: 'false', PORT_FILE: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const port = await new Promise((resolve, reject) => {
      let out = '';
      const t = setTimeout(() => reject(new Error(`server did not start: ${out}`)), 10000);
      const onData = (d) => {
        out += d;
        const m = /listening on port (\d+)/.exec(out);
        if (m) { clearTimeout(t); resolve(m[1]); }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
    });
    try {
      let res = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(res.status, 503);
      res = await fetch(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'kindred' }, body: JSON.stringify({ email: 'a@b.co', password: 'x' }) });
      const body = await res.json();
      assert.equal(res.status, 503);
      assert.match(body.error, /trouble reaching our database/);
      res = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(res.status, 200, 'static pages still load');
    } finally { child.kill(); }
  });

  await test('A user can delete their account and all data', async () => {
    let r = await B.del('/account', { password: 'wrong' });
    assert.equal(r.status, 401);
    r = await B.del('/account', { password: 'another-pass-2' });
    assert.equal(r.status, 200);
    r = await B.post('/auth/login', { email: 'bruno@example.com', password: 'another-pass-2' });
    assert.equal(r.status, 401);
  });

  await stopApp();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  process.exit(1);
});
