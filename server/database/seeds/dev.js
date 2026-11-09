'use strict';
/**
 * DEVELOPMENT SAMPLE DATA — creates a clearly labelled demo account so you can explore the app.
 *   Email:    demo@kindred.local
 *   Password: demo-password-123
 * Refuses to run when NODE_ENV=production. Safe to re-run: the demo account is rebuilt each time.
 */
const bcrypt = require('bcryptjs');
const config = require('../../config/env');
const db = require('../../config/db');
const users = require('../../models/users');
const contactsModel = require('../../models/contacts');
const { availability } = require('../../models/misc');
const { slotsFromPresets } = require('../../services/availabilityService');
const { dayjs } = require('../../utils/dates');

const DEMO_EMAIL = 'demo@kindred.local';
const DEMO_PASSWORD = 'demo-password-123';

async function seedDev() {
  if (config.isProd) throw new Error('Refusing to create sample data in production.');
  const existing = await users.findByEmail(DEMO_EMAIL);
  if (existing) await users.remove(existing.id);

  const userId = await users.create({
    name: 'Demo User (sample)', email: DEMO_EMAIL, passwordHash: await bcrypt.hash(DEMO_PASSWORD, 10), timezone: 'Africa/Kigali',
  });
  await users.update(userId, { onboarding_completed: 1 });
  await availability.replace(userId, slotsFromPresets(['evenings', 'weekends']));

  const cats = await db.query('SELECT id, kind FROM relationship_categories WHERE user_id = ?', [userId]);
  const cat = (kind) => cats.find((c) => c.kind === kind).id;
  const ago = (days, hour = 18) => dayjs.utc().subtract(days, 'day').hour(hour).minute(0).second(0).toDate();
  const inDays = (days) => dayjs().add(days, 'day');
  const bday = (days, year) => `${year}-${inDays(days).format('MM-DD')}`;

  const people = [
    { name: 'Mama Grace', category_ids: [cat('family')], phone: '+250 788 000 001', birthday: bday(4, 1965), preferred_contact_method: 'call', is_priority: 1, interests: 'gardening, church choir' },
    { name: 'Daniel Mugisha', category_ids: [cat('friends')], phone: '+250 788 000 002', interests: 'football, photography', conversation_topics: 'new job search' },
    { name: 'Aline Uwase', category_ids: [cat('family')], birthday: bday(19, 1998), preferred_contact_method: 'whatsapp', phone: '+250 788 000 003' },
    { name: 'James Okello', category_ids: [cat('friends')], email: 'james@example.com' },
    { name: 'Sarah Kim', category_ids: [cat('colleagues')], email: 'sarah@example.com', interests: 'running' },
    { name: 'Pastor Eric', category_ids: [cat('faith')] },
    { name: 'Esther N.', category_ids: [cat('faith'), cat('friends')], phone: '+250 788 000 006' },
  ];
  const ids = {};
  for (const p of people) ids[p.name.split(' ')[0]] = (await contactsModel.create(userId, p)).id;

  const log = (contact, daysAgo, type, by, desc, meaningful = 0) => db.query(
    'INSERT INTO interactions (user_id, contact_id, interaction_type, interaction_date, initiated_by, is_meaningful, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [userId, ids[contact], type, ago(daysAgo), by, meaningful, desc]
  );
  await log('Mama', 12, 'call', 'me', 'Sunday call — she told me about the garden.', 1);
  await log('Mama', 40, 'in_person', 'mutual', 'Lunch at home.', 1);
  await log('Daniel', 8, 'message', 'them', 'He asked for CV tips.');
  await log('Daniel', 30, 'call', 'me', 'Caught up about work.');
  await log('Daniel', 55, 'message', 'me', null);
  await log('Daniel', 70, 'message', 'me', null);
  await log('James', 35, 'message', 'me', 'Wished him luck with the move.');
  await log('James', 60, 'call', 'me', null);
  await log('James', 95, 'message', 'me', null);
  await log('Sarah', 6, 'in_person', 'mutual', 'Coffee after the team meeting.');
  await log('Pastor', 45, 'in_person', 'them', 'Chatted after the service.');
  await log('Esther', 38, 'message', 'them', 'Shared a prayer request.', 1);
  await log('Aline', 3, 'video', 'them', 'Video call about her exams.');

  await db.query(
    "INSERT INTO important_dates (user_id, contact_id, title, date_type, event_date, recurring, reminder_enabled, reminder_days_before) VALUES (?, ?, 'Parents’ wedding anniversary', 'anniversary', ?, 1, 1, 5)",
    [userId, ids.Mama, `1990-${inDays(10).format('MM-DD')}`]
  );
  await db.query(
    `INSERT INTO memories (user_id, contact_id, memory_type, title, description, memory_date, follow_up_date) VALUES
      (?, ?, 'plan', 'Daniel was preparing for an important interview', 'He was nervous but excited about the role.', ?, ?),
      (?, ?, 'experience', 'Hike up Mount Kigali', 'Sunrise hike, then breakfast in town.', ?, NULL),
      (?, ?, 'achievement', 'Aline passed her driving test', NULL, ?, NULL)`,
    [userId, ids.Daniel, dayjs().subtract(9, 'day').format('YYYY-MM-DD'), dayjs().subtract(1, 'day').format('YYYY-MM-DD'),
      userId, ids.James, dayjs().subtract(120, 'day').format('YYYY-MM-DD'),
      userId, ids.Aline, dayjs().subtract(20, 'day').format('YYYY-MM-DD')]
  );
  await db.query(
    "INSERT INTO reminders (user_id, contact_id, title, reminder_date, reminder_type) VALUES (?, ?, 'Call Mama Grace about Sunday lunch', ?, 'call'), (?, ?, 'Send Sarah the article about trail running', ?, 'message')",
    [userId, ids.Mama, dayjs.utc().add(2, 'day').hour(16).minute(0).toDate(), userId, ids.Sarah, dayjs.utc().add(5, 'day').hour(9).toDate()]
  );
  return { email: DEMO_EMAIL, password: DEMO_PASSWORD };
}

module.exports = { seedDev, DEMO_EMAIL };

if (require.main === module) {
  seedDev()
    .then((creds) => {
      console.log('Sample data created (development only).');
      console.log(`  Sign in with ${creds.email} / ${creds.password}`);
      return db.close();
    })
    .catch((err) => {
      console.error('Seeding failed:', err.message);
      process.exit(1);
    });
}
