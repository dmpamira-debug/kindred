'use strict';
/** My Circle: people, groups, recorded interactions and important dates. */
const contactsModel = require('../models/contacts');
const categories = require('../models/categories');
const interactions = require('../models/interactions');
const importantDates = require('../models/importantDates');
const memories = require('../models/memories');
const reminders = require('../models/reminders');
const users = require('../models/users');
const insights = require('../services/insightsService');
const { saveImage, deleteImage } = require('../middleware/upload');
const { badRequest, notFound } = require('../utils/errors');
const { nextOccurrence, todayIn } = require('../utils/dates');

// ── Groups ──
const listCategories = async (req, res) => res.json({ categories: await categories.list(req.userId) });
const createCategory = async (req, res) => res.status(201).json({ category: await categories.create(req.userId, req.body) });
const updateCategory = async (req, res) => res.json({ category: await categories.update(req.userId, Number(req.params.id), req.body) });
async function deleteCategory(req, res) {
  await categories.remove(req.userId, Number(req.params.id));
  res.json({ ok: true });
}

// ── People ──
async function listContacts(req, res) {
  const { category_id: categoryId, q, archived } = req.query;
  const list = await contactsModel.list(req.userId, {
    categoryId: categoryId ? Number(categoryId) : null,
    search: typeof q === 'string' ? q.slice(0, 100) : '',
    archived: archived === '1' || archived === 'true',
  });
  res.json({ contacts: list });
}

async function getContact(req, res) {
  const id = Number(req.params.id);
  const contact = await contactsModel.mustGet(req.userId, id);
  const user = await users.findById(req.userId);
  const today = todayIn(user.timezone);
  const [recent, dates, mems, rems, ins] = await Promise.all([
    interactions.list(req.userId, { contactId: id, limit: 20 }),
    importantDates.list(req.userId, { contactId: id }),
    memories.list(req.userId, { contactId: id, limit: 50 }),
    reminders.list(req.userId, { contactId: id, status: 'pending' }),
    insights.forContact(req.userId, id),
  ]);
  const withNext = dates.map((d) => ({ ...d, next: nextOccurrence(d.event_date, d.recurring, today, d.birthday_has_year !== 0) }));
  res.json({ contact, interactions: recent, important_dates: withNext, memories: mems, reminders: rems, insights: ins });
}

async function createContact(req, res) {
  const data = { ...req.body };
  if (!data.category_ids || !data.category_ids.length) {
    const other = (await categories.list(req.userId)).find((c) => c.kind === 'other');
    if (other) data.category_ids = [other.id];
  }
  res.status(201).json({ contact: await contactsModel.create(req.userId, data) });
}

const updateContact = async (req, res) => res.json({ contact: await contactsModel.update(req.userId, Number(req.params.id), req.body) });

async function archiveContact(req, res) {
  const archived = req.body && req.body.archived !== undefined ? Boolean(req.body.archived) : true;
  res.json({ contact: await contactsModel.update(req.userId, Number(req.params.id), { is_archived: archived ? 1 : 0 }) });
}

async function deleteContact(req, res) {
  const c = await contactsModel.remove(req.userId, Number(req.params.id));
  await deleteImage(c.profile_picture, req.userId);
  res.json({ ok: true });
}

async function uploadContactPhoto(req, res) {
  const id = Number(req.params.id);
  const current = await contactsModel.mustGet(req.userId, id);
  if (!req.file) throw badRequest('Please choose a photo.');
  const path = await saveImage(req.file, req.userId);
  await contactsModel.update(req.userId, id, { profile_picture: path });
  await deleteImage(current.profile_picture, req.userId);
  res.json({ contact: await contactsModel.get(req.userId, id) });
}

async function removeContactPhoto(req, res) {
  const id = Number(req.params.id);
  const current = await contactsModel.mustGet(req.userId, id);
  await contactsModel.update(req.userId, id, { profile_picture: null });
  await deleteImage(current.profile_picture, req.userId);
  res.json({ contact: await contactsModel.get(req.userId, id) });
}

/** Import people the user explicitly selected from a contacts file / picker on their device. */
async function bulkImport(req, res) {
  const { contacts, category_id: categoryId } = req.body;
  let catIds = categoryId ? await categories.ownedIds(req.userId, [categoryId]) : [];
  if (!catIds.length) {
    const other = (await categories.list(req.userId)).find((c) => c.kind === 'other');
    catIds = other ? [other.id] : [];
  }
  const existing = new Set((await contactsModel.list(req.userId)).map((c) => c.name.toLowerCase()));
  let created = 0;
  let skipped = 0;
  for (const c of contacts) {
    if (existing.has(c.name.toLowerCase())) { skipped += 1; continue; }
    const phone = c.phone && /^[+0-9 ()\-.]{4,40}$/.test(c.phone) ? c.phone : null;
    const email = c.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email) ? c.email.toLowerCase() : null;
    await contactsModel.create(req.userId, { name: c.name, phone, email, birthday: c.birthday || null, category_ids: catIds });
    existing.add(c.name.toLowerCase());
    created += 1;
  }
  res.status(201).json({ created, skipped });
}

// ── Interactions ──
async function listInteractions(req, res) {
  const contactId = req.query.contact_id ? Number(req.query.contact_id) : null;
  res.json({ interactions: await interactions.list(req.userId, { contactId, limit: Number(req.query.limit) || 50 }) });
}

async function createInteraction(req, res) {
  if (!(await contactsModel.owns(req.userId, req.body.contact_id))) throw notFound('That person is not in your circle.');
  res.status(201).json({ interaction: await interactions.create(req.userId, req.body) });
}
const updateInteraction = async (req, res) => res.json({ interaction: await interactions.update(req.userId, Number(req.params.id), req.body) });
async function deleteInteraction(req, res) {
  await interactions.remove(req.userId, Number(req.params.id));
  res.json({ ok: true });
}

// ── Important dates ──
async function listDates(req, res) {
  const user = await users.findById(req.userId);
  const today = todayIn(user.timezone);
  const rows = await importantDates.list(req.userId);
  const dates = rows
    .map((d) => ({ ...d, next: nextOccurrence(d.event_date, d.recurring, today, d.birthday_has_year !== 0) }))
    .filter((d) => d.next && d.next.daysAway >= 0)
    .sort((a, b) => a.next.daysAway - b.next.daysAway);
  const limit = Number(req.query.within_days) || null;
  res.json({ dates: limit ? dates.filter((d) => d.next.daysAway <= limit) : dates, past: rows.length - dates.length });
}

async function createDate(req, res) {
  if (req.body.contact_id && !(await contactsModel.owns(req.userId, req.body.contact_id))) throw notFound('That person is not in your circle.');
  res.status(201).json({ date: await importantDates.create(req.userId, req.body) });
}
async function updateDate(req, res) {
  if (req.body.contact_id && !(await contactsModel.owns(req.userId, req.body.contact_id))) throw notFound('That person is not in your circle.');
  res.json({ date: await importantDates.update(req.userId, Number(req.params.id), req.body) });
}
async function deleteDate(req, res) {
  await importantDates.remove(req.userId, Number(req.params.id));
  res.json({ ok: true });
}

module.exports = {
  listCategories, createCategory, updateCategory, deleteCategory,
  listContacts, getContact, createContact, updateContact, archiveContact, deleteContact, uploadContactPhoto, removeContactPhoto, bulkImport,
  listInteractions, createInteraction, updateInteraction, deleteInteraction,
  listDates, createDate, updateDate, deleteDate,
};
