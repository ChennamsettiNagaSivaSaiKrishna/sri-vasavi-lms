const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const env = require('../config/env');
const Subject = require('../models/Subject');
const db = require('../config/db');
const cache = require('../config/cache');
const User = require('../models/User');
const { bad, forbidden, notFound, conflict } = require('../utils/errors');

const HUES = [['#f6b26b', '#e2703a'], ['#8e7cf0', '#4a3aa8'], ['#ef8fb1', '#c2456f'], ['#5cc6b5', '#227a74'], ['#7fb1f5', '#3a66c4']];
const GLYPHS = ['∑', '{ }', 'अ', '|ψ⟩', 'Ω', 'π', '⚙', '∫'];

// Subjects (courses) are created and assigned to faculty by Admin, Principal or an HOD (HODs: only their own departments).
// A faculty member can add content only to the subjects assigned to them (see authorService.ownCourse).
async function scope(actor) { return actor.role === 'hod' ? User.departmentIds(actor.id) : null; }

// deleted subjects are not found unless { deleted: true } asks for them (restore, delete for good)
async function loadSubject(actor, id, { deleted = false } = {}) {
  const c = await db.one(
    `SELECT c.id, c.tenant_id AS tenantId, c.department_id AS departmentId, c.title, c.code, c.owner_id AS ownerId, c.published, c.department AS departmentName, d.code AS departmentCode, f.name AS facultyName,
            (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id) AS topics
       FROM courses c LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN students f ON f.id = c.owner_id WHERE c.id = ? AND c.deleted_at IS ${deleted ? 'NOT ' : ''}NULL`, [id]);
  if (!c || c.tenantId !== actor.tenantId) throw notFound(deleted ? 'That subject is not in the deleted list' : 'Subject not found');
  const sc = await scope(actor);
  if (sc && !sc.includes(c.departmentId)) throw forbidden('That subject belongs to another department', 'dept_out_of_scope');
  return c;
}

async function list(actor) {
  const sc = await scope(actor);
  if (sc && !sc.length) return { subjects: [] };
  const p = [actor.tenantId];
  let w = 'c.tenant_id = ? AND c.deleted_at IS NULL';
  if (sc) { w += ` AND c.department_id IN (${sc.map(() => '?').join(',')})`; p.push(...sc); }
  const rows = await db.query(
    `SELECT c.id, c.code, c.title, c.department_id AS departmentId, d.code AS departmentCode, c.owner_id AS facultyId, f.name AS facultyName, f.reg_id AS facultyReg,
            c.published, (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id) AS topics, (SELECT COUNT(*) FROM enrollments e JOIN students es ON es.id = e.student_id WHERE e.course_id = c.id AND es.deleted_at IS NULL) AS students
       FROM courses c LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN students f ON f.id = c.owner_id WHERE ${w} ORDER BY d.code, c.code`, p);
  return { subjects: rows.map((r) => ({ ...r, published: !!r.published, topics: Number(r.topics), students: Number(r.students) })) };
}

// Faculty who can teach a department: people holding the faculty role attached to that department.
async function faculty(actor, departmentId) {
  const sc = await scope(actor);
  const dep = Number(departmentId);
  if (!dep) throw bad('departmentId is required', 'validation');
  if (sc && !sc.includes(dep)) throw forbidden('That department is outside your assigned departments', 'dept_out_of_scope');
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name FROM students s JOIN user_roles r ON r.user_id = s.id AND r.role = 'faculty' JOIN user_departments ud ON ud.user_id = s.id
      WHERE s.tenant_id = ? AND s.active = 1 AND ud.department_id = ? ORDER BY s.name`, [actor.tenantId, dep]);
  return { faculty: rows };
}

function clean(raw) {
  const title = String(raw.title || '').trim(), code = String(raw.code || '').trim().toUpperCase();
  if (title.length < 3 || title.length > 160) throw bad('Title must be 3-160 characters', 'validation');
  if (!/^[A-Z0-9-]{3,16}$/.test(code)) throw bad('Subject code must be 3-16 letters/digits', 'validation');
  return { title, code };
}

async function assertFacultyOf(actor, facultyId, departmentId) {
  if (facultyId == null) return;
  const ok = await db.one(
    `SELECT 1 AS x FROM students s JOIN user_roles r ON r.user_id = s.id AND r.role = 'faculty' JOIN user_departments ud ON ud.user_id = s.id AND ud.department_id = ?
      WHERE s.id = ? AND s.tenant_id = ? AND s.active = 1`, [departmentId, facultyId, actor.tenantId]);
  if (!ok) throw bad('That person is not an active faculty member of the subject department', 'validation');
}

async function create(actor, raw) {
  const dep = Number(raw.departmentId);
  const sc = await scope(actor);
  const d = await db.one('SELECT id, name FROM departments WHERE id = ? AND tenant_id = ?', [dep, actor.tenantId]);
  if (!d) throw bad('Choose a department', 'validation');
  if (sc && !sc.includes(dep)) throw forbidden('That department is outside your assigned departments', 'dept_out_of_scope');
  const { title, code } = clean(raw);
  if (await db.one('SELECT 1 AS x FROM courses WHERE tenant_id = ? AND code = ?', [actor.tenantId, code])) throw conflict('That subject code already exists', 'duplicate');
  const facultyId = raw.facultyId ? Number(raw.facultyId) : null;
  await assertFacultyOf(actor, facultyId, dep);
  const fac = facultyId ? await db.one('SELECT name FROM students WHERE id = ?', [facultyId]) : null;
  const h = HUES[title.length % HUES.length], id = 'c' + crypto.randomBytes(5).toString('hex');
  try {
    await db.query('INSERT INTO courses (id, tenant_id, code, title, instructor, department, hue1, hue2, glyph, position, owner_id, department_id) VALUES (?,?,?,?,?,?,?,?,?,100,?,?)',
      [id, actor.tenantId, code, title, fac ? fac.name : '-', d.name, h[0], h[1], GLYPHS[title.length % GLYPHS.length], facultyId, dep]);
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw conflict('That subject code already exists', 'duplicate'); throw e; }
  return { id };
}

async function isFacultyOf(actor, facultyId, departmentId) {
  return !!(await db.one(
    `SELECT 1 AS x FROM students s JOIN user_roles r ON r.user_id = s.id AND r.role = 'faculty' JOIN user_departments ud ON ud.user_id = s.id AND ud.department_id = ?
      WHERE s.id = ? AND s.tenant_id = ? AND s.active = 1`, [departmentId, facultyId, actor.tenantId]));
}

// One change set for one subject: any of title, code, departmentId, facultyId (null = unassign), published. Used by the single edit and the bulk edit.
// With dryRun nothing is written: the answer is the list of changes it would make (the preview).
async function applyPatch(actor, id, patch, { dryRun = false } = {}) {
  const c = await loadSubject(actor, id);
  const sc = await scope(actor);
  const sets = {}, diff = [];
  let dept = { id: c.departmentId, name: c.departmentName, code: c.departmentCode };
  if ('departmentId' in patch && Number(patch.departmentId) !== c.departmentId) {
    const d = await db.one('SELECT id, code, name FROM departments WHERE id = ? AND tenant_id = ?', [Number(patch.departmentId), actor.tenantId]);
    if (!d) throw bad('Choose a department', 'validation');
    if (sc && !sc.includes(d.id)) throw forbidden('That department is outside your assigned departments', 'dept_out_of_scope');
    sets.department_id = d.id; sets.department = d.name; dept = d;
    diff.push({ field: 'Department', from: c.departmentCode || '–', to: d.code });
  }
  if ('facultyId' in patch) {
    const fid = patch.facultyId == null || patch.facultyId === '' ? null : Number(patch.facultyId);
    if (fid !== null) await assertFacultyOf(actor, fid, dept.id);
    if (fid !== c.ownerId) {
      const f = fid ? await db.one('SELECT name FROM students WHERE id = ?', [fid]) : null;
      sets.owner_id = fid; sets.instructor = f ? f.name : '-';
      diff.push({ field: 'Faculty', from: c.facultyName || 'Not assigned', to: f ? f.name : 'Not assigned' });
    }
  } else if (sets.department_id && c.ownerId && !(await isFacultyOf(actor, c.ownerId, dept.id))) {
    sets.owner_id = null; sets.instructor = '-'; // the department changed and the faculty member does not belong to the new one
    diff.push({ field: 'Faculty', from: c.facultyName || '–', to: 'Not assigned (not in the new department)' });
  }
  if ('title' in patch || 'code' in patch) {
    const { title, code } = clean({ title: 'title' in patch ? patch.title : c.title, code: 'code' in patch ? patch.code : c.code });
    if (title !== c.title) { sets.title = title; diff.push({ field: 'Title', from: c.title, to: title }); }
    if (code !== c.code) {
      if (await db.one('SELECT 1 AS x FROM courses WHERE tenant_id = ? AND code = ? AND id <> ?', [actor.tenantId, code, id])) throw conflict('That subject code already exists', 'duplicate');
      sets.code = code; diff.push({ field: 'Code', from: c.code, to: code });
    }
  }
  if ('published' in patch) {
    const p = !!patch.published;
    if (p !== !!c.published) {
      if (p && !Number(c.topics)) throw bad('Add at least one topic before showing a subject', 'validation');
      sets.published = p ? 1 : 0; diff.push({ field: 'Visibility', from: c.published ? 'Published' : 'Hidden', to: p ? 'Published' : 'Hidden' });
    }
  }
  if (!diff.length) return { id, code: c.code, title: c.title, status: 'unchanged', changes: [] };
  if (!dryRun) {
    const cols = Object.keys(sets);
    try { await db.query(`UPDATE courses SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...cols.map((k) => sets[k]), id]); } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw conflict('That subject code already exists', 'duplicate'); throw e; }
    await cache.del(`catalog:${id}`, `browse:${actor.tenantId}`);
  }
  return { id, code: sets.code || c.code, title: sets.title || c.title, status: dryRun ? 'will_update' : 'updated', changes: diff };
}

async function update(actor, id, raw) {
  const patch = {};
  for (const k of ['title', 'code', 'departmentId', 'facultyId', 'published']) if (k in raw) patch[k] = raw[k];
  const r = await applyPatch(actor, id, patch);
  return { ok: true, changes: r.changes };
}

const MAX = 500;
function cleanIds(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX) throw bad(`Choose between 1 and ${MAX} subjects`, 'validation');
  const out = [...new Set(ids.map((x) => String(x)))];
  if (out.some((x) => !/^[A-Za-z0-9_-]{1,16}$/.test(x))) throw bad('Invalid selection', 'validation');
  return out;
}

// Change the same thing on many subjects: departmentId, facultyId (null = unassign) and published (false = hide). One problem never stops the rest.
async function bulkUpdate(actor, rawIds, raw, { dryRun = false } = {}) {
  const ids = cleanIds(rawIds);
  const patch = {};
  for (const k of ['departmentId', 'facultyId', 'published']) if (raw && k in raw) patch[k] = raw[k];
  if (!Object.keys(patch).length) throw bad('Choose at least one thing to change', 'validation');
  const results = [];
  for (const id of ids) {
    try { results.push(await applyPatch(actor, id, patch, { dryRun })); } catch (e) { results.push({ id, status: 'skipped', reason: e.message, changes: [] }); }
  }
  const n = (s) => results.filter((r) => r.status === s).length;
  return { dryRun, summary: { change: n(dryRun ? 'will_update' : 'updated'), unchanged: n('unchanged'), skipped: n('skipped') }, results };
}

// The cost of deleting: per subject what goes with it, plus the quiz items other subjects hold that point at these quizzes.
async function impact(actor, rawIds) {
  const ids = cleanIds(rawIds);
  const found = [], skipped = [];
  for (const id of ids) {
    try { const c = await loadSubject(actor, id); found.push({ id, code: c.code, title: c.title, departmentCode: c.departmentCode, published: !!c.published }); } catch (e) { skipped.push({ id, reason: e.message }); }
  }
  const per = await Subject.impact(found.map((f) => f.id));
  const subjects = found.map((f, i) => ({ ...f, ...per[i], id: f.id }));
  const sum = (k) => subjects.reduce((n, s) => n + s[k], 0);
  return { subjects, skipped, totals: { enrolled: sum('enrolled'), topics: sum('topics'), items: sum('items'), quizzes: sum('quizzes'), attempts: sum('attempts'), certificates: sum('certificates'), pathLinks: sum('pathLinks') },
    outsideQuizItems: await Subject.outsideQuizItems(found.map((f) => f.id)) };
}

async function bulkRemove(actor, rawIds) {
  const ids = cleanIds(rawIds);
  const results = [];
  for (const id of ids) {
    try {
      const c = await loadSubject(actor, id);
      if (!(await Subject.softDelete(actor.tenantId, id, actor.id))) throw notFound('Subject not found');
      results.push({ id, code: c.code, title: c.title, status: 'deleted' });
    } catch (e) { results.push({ id, status: 'skipped', reason: e.message }); }
  }
  return { deleted: results.filter((r) => r.status === 'deleted').length, skipped: results.filter((r) => r.status === 'skipped').length, results };
}

// The Deleted subjects list (admin).
async function listDeleted(actor) { return { subjects: await Subject.listDeleted(actor.tenantId) }; }

// Brings deleted subjects back exactly as they were; `purge` deletes them for good (the subject, its content, student progress, quizzes and attempts).
async function bulkOnDeleted(actor, rawIds, act, label) {
  const ids = cleanIds(rawIds);
  const results = [];
  for (const id of ids) {
    try {
      const c = await loadSubject(actor, id, { deleted: true });
      await act(actor, id);
      results.push({ id, code: c.code, title: c.title, status: label });
    } catch (e) { results.push({ id, status: 'skipped', reason: e.message }); }
  }
  const done = results.filter((r) => r.status === label).length;
  return { done, skipped: results.length - done, results };
}
const bulkRestore = (actor, ids) => bulkOnDeleted(actor, ids, async (a, id) => { if (!(await Subject.restore(a.tenantId, id))) throw notFound('That subject is not in the deleted list'); }, 'restored');
const bulkPurge = (actor, ids) => bulkOnDeleted(actor, ids, async (a, id) => {
  const files = await Subject.remove(a.tenantId, id);
  await Promise.all(files.map((f) => fsp.rm(path.join(env.storageDir, f), { force: true }).catch(() => {})));
}, 'purged');

async function assign(actor, id, facultyId) {
  const c = await loadSubject(actor, id);
  const fid = facultyId == null || facultyId === '' ? null : Number(facultyId);
  await assertFacultyOf(actor, fid, c.departmentId);
  const fac = fid ? await db.one('SELECT name FROM students WHERE id = ?', [fid]) : null;
  await db.query('UPDATE courses SET owner_id = ?, instructor = ? WHERE id = ?', [fid, fac ? fac.name : '-', id]);
  await cache.del(`catalog:${id}`, `browse:${actor.tenantId}`);
  return { ok: true };
}

module.exports = { list, faculty, create, update, assign, bulkUpdate, impact, bulkRemove, listDeleted, bulkRestore, bulkPurge };
