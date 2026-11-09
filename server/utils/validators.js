'use strict';
const { z } = require('zod');
const { isValidTimezone } = require('./dates');

const emptyToNull = (v) => (typeof v === 'string' && v.trim() === '' ? null : v);
const toBool = (v) => {
  if (v === true || v === 'true' || v === '1' || v === 1 || v === 'on') return true;
  if (v === false || v === 'false' || v === '0' || v === 0 || v === '' || v === 'off') return false;
  return v;
};

const bool = () => z.preprocess(toBool, z.boolean());
const optText = (max, label = 'This field') => z.preprocess(emptyToNull, z.string().trim().max(max, `${label} is too long (max ${max} characters).`).nullable()).optional();
const reqText = (max, label) => z.string({ error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(max, `${label} is too long (max ${max} characters).`);

const ymd = (label = 'Date') => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label} must be a valid date.`).refine((s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && Number(s.slice(0, 4)) >= 1900 && Number(s.slice(0, 4)) <= 2200;
}, `${label} must be a valid date.`);
const optYmd = (label) => z.preprocess(emptyToNull, ymd(label).nullable()).optional();
const dateTime = (label = 'Date and time') => z.coerce.date({ error: `${label} must be a valid date and time.` }).refine((d) => !Number.isNaN(d.getTime()), `${label} must be a valid date and time.`);
const optId = () => z.preprocess(emptyToNull, z.coerce.number().int().positive().nullable()).optional();
const time = () => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Times must look like 18:30.');

const email = z.string().trim().toLowerCase().pipe(z.email('Please enter a valid email address.')).pipe(z.string().max(190));
const password = z.string().min(8, 'Passwords need at least 8 characters.').max(200, 'That password is too long.');
const timezone = z.string().max(64).refine(isValidTimezone, 'Unknown timezone.');

const schemas = {
  register: z.object({ name: reqText(100, 'Your name'), email, password, timezone: timezone.optional() }),
  login: z.object({ email, password: z.string().min(1, 'Please enter your password.').max(200) }),
  profile: z.object({
    name: reqText(100, 'Your name').optional(), email: email.optional(), timezone: timezone.optional(),
    avatar_seed: z.preprocess(emptyToNull, z.string().regex(/^[a-z0-9]{4,24}$/, 'Please choose a picture.').nullable()).optional(),
  }),
  changePassword: z.object({ current_password: z.string().min(1, 'Please enter your current password.'), new_password: password }),
  deleteAccount: z.object({ password: z.string().min(1, 'Please enter your password to confirm.') }),

  preferences: z.object({
    gentle_reminders: bool().optional(), birthday_reminders: bool().optional(), conversation_suggestions: bool().optional(),
    games_enabled: bool().optional(), notifications_enabled: bool().optional(), notify_reconnect: bool().optional(),
    notify_dates: bool().optional(), notify_reminders: bool().optional(), notify_followups: bool().optional(), notify_games: bool().optional(),
    quiet_start: z.preprocess(emptyToNull, time().nullable()).optional(), quiet_end: z.preprocess(emptyToNull, time().nullable()).optional(),
    max_daily_suggestions: z.coerce.number().int().min(1).max(10).optional(), schedule_varies: bool().optional(),
    large_text: bool().optional(), ai_consent: bool().optional(),
  }),
  pause: z.object({ days: z.coerce.number().int().min(0).max(90) }),
  onboarding: z.object({
    groups: z.array(z.enum(['family', 'friends', 'couples', 'colleagues', 'faith'])).max(5).default([]),
    availability: z.array(z.enum(['mornings', 'afternoons', 'evenings', 'weekends', 'varies'])).max(5).default([]),
    preferences: z.object({
      gentle_reminders: bool(), birthday_reminders: bool(), conversation_suggestions: bool(), games_enabled: bool(),
    }).partial().default({}),
    people: z.array(z.object({ name: reqText(120, 'Name'), kind: z.enum(['family', 'friends', 'couples', 'colleagues', 'faith', 'other']) })).max(30).default([]),
  }),
  availability: z.object({
    slots: z.array(z.object({ day_of_week: z.coerce.number().int().min(0).max(6), start_time: time(), end_time: time(), is_available: bool().default(true) })
      .refine((s) => s.start_time < s.end_time, 'Each time range must end after it starts.')).max(70),
    schedule_varies: bool().optional(),
  }),

  category: z.object({
    name: reqText(60, 'Group name'),
    kind: z.enum(['family', 'friends', 'couples', 'colleagues', 'faith', 'other']).default('other'),
    default_frequency_days: z.coerce.number().int().min(1).max(365).default(30),
  }),
  categoryUpdate: z.object({
    name: reqText(60, 'Group name').optional(), kind: z.enum(['family', 'friends', 'couples', 'colleagues', 'faith', 'other']).optional(),
    default_frequency_days: z.coerce.number().int().min(1).max(365).optional(),
  }),

  contact: z.object({
    name: reqText(120, 'Name'),
    phone: z.preprocess(emptyToNull, z.string().trim().regex(/^[+0-9 ()\-.]{4,40}$/, 'Please enter a valid phone number.').nullable()).optional(),
    email: z.preprocess(emptyToNull, email.nullable()).optional(),
    birthday: optYmd('Birthday'),
    birthday_has_year: bool().optional(),
    preferred_contact_method: z.enum(['any', 'call', 'message', 'whatsapp', 'email', 'video', 'in_person']).optional(),
    preferred_contact_frequency: z.preprocess(emptyToNull, z.coerce.number().int().min(1, 'Choose at least every day.').max(365).nullable()).optional(),
    is_priority: bool().optional(),
    notes: optText(5000, 'Notes'), interests: optText(1000, 'Interests'), conversation_topics: optText(1000, 'Topics'),
    category_ids: z.array(z.coerce.number().int().positive()).max(20).optional(),
    avatar_seed: z.preprocess(emptyToNull, z.string().regex(/^[a-z0-9]{4,24}$/, 'Please choose a picture.').nullable()).optional(),
  }),
  contactBulk: z.object({
    contacts: z.array(z.object({
      name: reqText(120, 'Name'),
      phone: z.preprocess(emptyToNull, z.string().trim().max(40).nullable()).optional(),
      email: z.preprocess(emptyToNull, z.string().trim().max(190).nullable()).optional(),
      birthday: optYmd('Birthday'),
    })).min(1, 'Choose at least one person.').max(500),
    category_id: optId(),
  }),

  interaction: z.object({
    contact_id: z.coerce.number().int().positive('Choose a person.'),
    interaction_type: z.enum(['call', 'message', 'video', 'in_person', 'other']).default('message'),
    interaction_date: dateTime('When it happened').refine((d) => d <= new Date(Date.now() + 60 * 60 * 1000), 'Conversations can’t be recorded in the future.'),
    initiated_by: z.enum(['me', 'them', 'mutual', 'unknown']).default('unknown'),
    is_meaningful: bool().default(false),
    description: optText(2000, 'Notes'),
  }),
  interactionUpdate: z.object({
    interaction_type: z.enum(['call', 'message', 'video', 'in_person', 'other']).optional(),
    interaction_date: dateTime().optional(), initiated_by: z.enum(['me', 'them', 'mutual', 'unknown']).optional(),
    is_meaningful: bool().optional(), description: optText(2000, 'Notes'),
  }),

  importantDate: z.object({
    contact_id: optId(), title: reqText(150, 'Title'),
    date_type: z.enum(['anniversary', 'event', 'other']).default('event'),
    event_date: ymd('Date'), recurring: bool().default(true), reminder_enabled: bool().default(true),
    reminder_days_before: z.coerce.number().int().min(0).max(30).default(3),
  }),
  importantDateUpdate: z.object({
    contact_id: optId(), title: reqText(150, 'Title').optional(), date_type: z.enum(['anniversary', 'event', 'other']).optional(),
    event_date: ymd('Date').optional(), recurring: bool().optional(), reminder_enabled: bool().optional(),
    reminder_days_before: z.coerce.number().int().min(0).max(30).optional(),
  }),

  memory: z.object({
    contact_id: optId(), category_id: optId(),
    memory_type: z.enum(['conversation', 'meeting', 'event', 'experience', 'achievement', 'gift', 'milestone', 'plan', 'other']).default('experience'),
    title: reqText(200, 'What happened'), description: optText(5000, 'Description'), notes: optText(5000, 'Private notes'),
    memory_date: ymd('Date'), follow_up_date: optYmd('Follow-up date'), follow_up_done: bool().optional(),
    remove_image: bool().optional(),
  }),

  reminder: z.object({
    contact_id: optId(), title: reqText(200, 'Reminder'),
    reminder_date: dateTime('When'),
    reminder_type: z.enum(['call', 'message', 'meet', 'check_in', 'follow_up', 'other']).default('check_in'),
  }),
  reminderUpdate: z.object({
    contact_id: optId(), title: reqText(200, 'Reminder').optional(), reminder_date: dateTime('When').optional(),
    reminder_type: z.enum(['call', 'message', 'meet', 'check_in', 'follow_up', 'other']).optional(),
    status: z.enum(['pending', 'done', 'dismissed']).optional(),
  }),
  postpone: z.object({ days: z.coerce.number().int().min(1).max(60).default(1) }),

  suggestionResponse: z.object({
    key: z.string().max(100), action: z.enum(['dismissed', 'snoozed', 'done']), days: z.coerce.number().int().min(1).max(60).optional(),
  }),

  starterQuery: z.object({
    contact_id: optId(), kind: z.enum(['family', 'friends', 'couples', 'colleagues', 'faith', 'other', 'any']).optional(),
    depth: z.enum(['light', 'meaningful']).default('light'),
    exclude: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.string().max(500)).max(50)),
  }),
  savedStarter: z.object({ text: reqText(500, 'Conversation starter'), contact_id: optId(), is_useful: bool().default(false) }),

  deckQuery: z.object({
    count: z.coerce.number().int().min(1).max(50).default(10),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).optional(),
  }),
  moodQuery: z.object({
    mood: z.enum(['quick', 'funny', 'light', 'personal', 'deep', 'memory', 'wyr', 'guess', 'story']),
    category: z.enum(['family', 'friends', 'couples', 'colleagues', 'faith']).optional(),
    count: z.coerce.number().int().min(1).max(50).default(12),
  }),
  customQuestion: z.object({
    text: optText(600, 'Question'),
    options: z.array(z.string().trim().min(1).max(300)).min(2).max(6).optional(),
    correct_answer: optText(300, 'Correct answer'),
  }),
  gamePlay: z.object({
    contact_id: optId(), players: z.array(z.string().trim().max(40)).max(30).default([]),
    questions_played: z.coerce.number().int().min(0).max(500).default(0), summary: optText(300, 'Summary'),
  }),
  createSession: z.object({
    slug: z.string().max(60), count: z.coerce.number().int().min(1).max(40).default(10),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).optional(), host_plays: bool().default(true),
    host_name: optText(30, 'Your name'),
  }),
  sessionControl: z.object({ action: z.enum(['start', 'reveal', 'next', 'end']) }),
  joinSession: z.object({ display_name: reqText(30, 'Your name') }),
  lookupCode: z.object({ code: z.string().trim().min(1, 'Please enter the game code.').max(12) }),
  answer: z.object({ question_id: z.coerce.number().int().positive(), answer: reqText(600, 'Answer'), share: bool().default(true) }),
};

module.exports = { z, schemas };
