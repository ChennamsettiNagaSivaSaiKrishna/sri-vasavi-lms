const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const Author = require('../models/Author');
const Student = require('../models/Student');
const cache = require('../config/cache');
const env = require('../config/env');
const storageGuard = require('./storageGuard');
const { bad, forbidden, notFound } = require('../utils/errors');

const KINDS = ['video', 'material', 'note', 'assignment', 'quiz'];
const YT = /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?(.*&)?v=|embed\/|shorts\/)|youtu\.be\/)[\w-]{11}/;
const rid = (p) => p + crypto.randomBytes(5).toString('hex'); // 11 chars, fits VARCHAR(16/24)

const isAdmin = (u) => u.role === 'admin';

// Faculty may change only their own courses; admin may change any.
async function ownCourse(user, courseId) {
  const c = await Author.course(courseId);
  if (!c || c.tenantId !== user.tenantId) throw notFound('Course not found');
  if (!isAdmin(user) && c.ownerId !== user.id) throw forbidden('This subject is not assigned to you', 'not_owner');
  return c;
}
async function ownUnit(user, unitId) {
  const u = await Author.unit(unitId);
  if (!u) throw notFound('Unit not found');
  await ownCourse(user, u.courseId);
  return u;
}
async function ownTopic(user, topicId) {
  const t = await Author.topic(topicId);
  if (!t) throw notFound('Topic not found');
  await ownCourse(user, t.courseId);
  return t;
}
// Cached lookups are keyed by item id and (for the single-content shortcut) by topic id, so both are dropped.
const bust = (courseId, ids = []) => cache.del(`catalog:${courseId}`, ...ids.map((i) => `item:${i}`));
// Moves change cached positions of their siblings, so every topic and item of the course is invalidated.
// the faculty member's Home lists study PDFs without their file: it is redrawn at once after adding, uploading or removing one (key as in homeService)
const homeDirty = (user) => cache.del(`home:${user.tenantId}:${user.id}:${user.role}`);
const bustAll = async (courseId, extra = []) => bust(courseId, [...(await Author.topicIds(courseId)), ...(await Author.itemIds(courseId)), ...extra]);

// One piece of content inside a topic. `kind` decides which fields matter.
async function cleanItem(user, raw, kind) {
  let title = String(raw.title || '').trim();
  const out = { title, src: null, duration: null, pages: null, body: null, testId: null };
  if (kind === 'video') {
    const src = String(raw.src || '').trim();
    if (!(YT.test(src) || /^https:\/\/[^\s]+\.(mp4|webm|m3u8)(\?.*)?$/i.test(src))) throw bad('Enter a YouTube link or an https video file URL', 'validation');
    const d = Number(raw.duration);
    if (!Number.isInteger(d) || d < 5 || d > 86400) throw bad('Duration (seconds) must be a whole number from 5 to 86400', 'validation');
    out.src = src; out.duration = d;
  } else if (kind === 'material') {
    out.pages = raw.pages === '' || raw.pages == null ? null : Math.max(1, Math.min(2000, Number(raw.pages) | 0));
  } else if (kind === 'quiz') {
    const q = await Author.quizOwnedBy(user.tenantId, String(raw.testId || ''), isAdmin(user) ? null : user.id);
    if (!q) throw bad('Choose one of your own quizzes', 'validation');
    out.testId = q.id;
    if (!title) title = q.title;
    out.title = title;
  } else {
    const body = String(raw.body || '').trim();
    if (!body || body.length > 20000) throw bad(kind === 'note' ? 'Notes must be 1-20000 characters' : 'Add the assignment brief (up to 20000 characters)', 'validation');
    out.body = body;
  }
  if (title.length < 2 || title.length > 200) throw bad('Title must be 2-200 characters', 'validation');
  return out;
}

const listCourses = (user) => Author.courses(user.tenantId, isAdmin(user) ? null : user.id);

async function getCourse(user, courseId) {
  const c = await ownCourse(user, courseId);
  return { course: { ...c, hue: [c.hue1, c.hue2] }, ...(await Author.structure(courseId)) };
}

// Publish / unpublish: a published subject can be found and enrolled in by any student of any department.
async function setPublished(user, courseId, on) {
  await ownCourse(user, courseId);
  if (on && !(await Author.topicIds(courseId)).length) throw bad('Add at least one topic before publishing', 'validation');
  await Author.setPublished(courseId, !!on);
  await cache.del(`browse:${user.tenantId}`); // the student catalogue is cached
  return { published: !!on };
}

async function addUnit(user, courseId, title) {
  await ownCourse(user, courseId);
  const t = String(title || '').trim();
  if (t.length < 2 || t.length > 200) throw bad('Unit title must be 2-200 characters', 'validation');
  const id = await Author.addUnit(courseId, t); await bust(courseId);
  return { id };
}
async function renameUnit(user, unitId, title) {
  const u = await ownUnit(user, unitId);
  const t = String(title || '').trim();
  if (t.length < 2 || t.length > 200) throw bad('Unit title must be 2-200 characters', 'validation');
  await Author.renameUnit(unitId, t); await bust(u.courseId);
  return { ok: true };
}
async function deleteUnit(user, unitId) {
  const u = await ownUnit(user, unitId);
  const topicIds = await Author.deleteUnit(u); await bustAll(u.courseId, topicIds);
  return { ok: true };
}
async function moveUnit(user, unitId, dir) {
  const u = await ownUnit(user, unitId);
  await Author.moveUnit(u, dir < 0 ? -1 : 1); await bustAll(u.courseId);
  return { ok: true };
}

// A topic is a titled container. Everything the student studies under it is an item (video, PDF, notes, assignment, quiz).
// For convenience one call can also create the first item: send the item fields (type, src, ...) together with the topic title.
async function addTopic(user, unitId, raw) {
  const u = await ownUnit(user, unitId);
  const title = String(raw.title || '').trim();
  if (title.length < 2 || title.length > 200) throw bad('Topic title must be 2-200 characters', 'validation');
  const kind = raw.type ? String(raw.type) : null;
  if (kind && !KINDS.includes(kind)) throw bad('Unknown content type', 'validation');
  const data = kind ? await cleanItem(user, raw, kind) : null; // validate before writing anything
  const id = rid('t');
  await Author.addTopic(u, id, title);
  let itemId = null;
  if (data) { itemId = rid('i'); await Author.addItem({ id, courseId: u.courseId }, itemId, { kind, ...data }); }
  await bust(u.courseId, [id]);
  return { id, itemId };
}
async function renameTopic(user, topicId, raw) {
  const t = await ownTopic(user, topicId);
  const title = String(raw.title || '').trim();
  if (title.length < 2 || title.length > 200) throw bad('Topic title must be 2-200 characters', 'validation');
  await Author.renameTopic(topicId, title); await bust(t.courseId, [topicId]);
  return { ok: true };
}
async function deleteTopic(user, topicId) {
  const t = await ownTopic(user, topicId);
  const files = (await Author.itemFiles(topicId));
  const itemIds = (await Author.itemsOf(topicId)).map((i) => i.id);
  await Author.deleteTopic(t);
  await Promise.all(files.map((f) => fsp.rm(path.join(env.storageDir, f), { force: true })));
  await bust(t.courseId, [topicId, ...itemIds]);
  return { ok: true };
}
async function moveTopic(user, topicId, dir) {
  const t = await ownTopic(user, topicId);
  await Author.moveTopic(t, dir < 0 ? -1 : 1); await bustAll(t.courseId);
  return { ok: true };
}

// ---- items
async function addItem(user, topicId, raw) {
  const t = await ownTopic(user, topicId);
  const kind = String(raw.kind || raw.type || '');
  if (!KINDS.includes(kind)) throw bad('Choose what to add: video, study material, notes, assignment or quiz', 'validation');
  const data = await cleanItem(user, raw, kind);
  const id = rid('i');
  await Author.addItem({ id: topicId, courseId: t.courseId }, id, { kind, ...data });
  await bust(t.courseId, [topicId, id]); await homeDirty(user);
  return { id };
}
// An item id, or the id of a topic (its first item) so a topic created with one piece of content still answers to its own id.
async function resolveItem(user, id) {
  const item = (await Author.item(id)) || (await (async () => { const first = (await Author.itemsOf(id))[0]; return first ? Author.item(first.id) : null; })());
  if (!item) throw notFound('Content not found');
  await ownCourse(user, item.courseId);
  return item;
}
async function updateItem(user, id, raw) {
  const item = await resolveItem(user, id);
  const data = await cleanItem(user, raw, item.kind);
  await Author.updateItem(item.id, data); await bust(item.courseId, [item.id, item.topicId]);
  if (item.kind === 'video') await require('./progressService').releaseReached(user.tenantId, item, data.duration);
  return { ok: true };
}
async function deleteItem(user, id) {
  const item = await resolveItem(user, id);
  await Author.deleteItem(item);
  if (item.filePath) await fsp.rm(path.join(env.storageDir, item.filePath), { force: true });
  await bust(item.courseId, [item.id, item.topicId]); await homeDirty(user);
  return { ok: true };
}
async function moveItem(user, id, dir) {
  const item = await resolveItem(user, id);
  await Author.moveItem(item, dir < 0 ? -1 : 1); await bustAll(item.courseId);
  return { ok: true };
}

// PDF upload (raw body). Only real PDFs are accepted (magic bytes), stored under STORAGE_DIR/materials.
async function saveFile(user, id, buf, name) {
  const item = await resolveItem(user, id);
  if (!['material', 'assignment'].includes(item.kind)) throw bad('Only study material and assignments carry a PDF', 'validation');
  if (!Buffer.isBuffer(buf) || buf.length < 8 || buf.subarray(0, 5).toString() !== '%PDF-') throw bad('Upload a PDF file (max 15 MB)', 'validation');
  const rel = path.join('materials', `${item.id}.pdf`);
  await fsp.mkdir(path.join(env.storageDir, 'materials'), { recursive: true });
  await storageGuard.assertRoom(buf.length); // refuses the upload once STORAGE_MAX_MB is reached
  await fsp.writeFile(path.join(env.storageDir, rel), buf);
  await Author.setItemFile(item.id, rel.replace(/\\/g, '/'), String(name || 'material.pdf').replace(/[^\w. -]/g, '_').slice(0, 200));
  await bust(item.courseId, [item.id, item.topicId]); await homeDirty(user);
  return { ok: true };
}

const absolute = (rel) => path.join(env.storageDir, rel);
const exists = (p) => fs.existsSync(p);

module.exports = { cleanItem, listCourses, getCourse, setPublished, addUnit, renameUnit, deleteUnit, moveUnit, addTopic, renameTopic, deleteTopic, moveTopic, addItem, updateItem, deleteItem, moveItem, resolveItem, saveFile, ownCourse, ownTopic, absolute, exists };
