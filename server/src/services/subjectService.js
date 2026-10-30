const crypto = require('crypto');
const db = require('../config/db');
const cache = require('../config/cache');
const User = require('../models/User');
const { bad, forbidden, notFound, conflict } = require('../utils/errors');

const HUES = [['#f6b26b', '#e2703a'], ['#8e7cf0', '#4a3aa8'], ['#ef8fb1', '#c2456f'], ['#5cc6b5', '#227a74'], ['#7fb1f5', '#3a66c4']];
const GLYPHS = ['∑', '{ }', 'अ', '|ψ⟩', 'Ω', 'π', '⚙', '∫'];

// Subjects (courses) are created and assigned to faculty by Admin, Principal or an HOD (HODs: only their own departments).
// A faculty member can add content only to the subjects assigned to them (see authorService.ownCourse).
async function scope(actor) { return actor.role === 'hod' ? User.departmentIds(actor.id) : null; }

async function loadSubject(actor, id) {
  const c = await db.one('SELECT id, tenant_id AS tenantId, department_id AS departmentId FROM courses WHERE id = ?', [id]);
  if (!c || c.tenantId !== actor.tenantId) throw notFound('Subject not found');
  const sc = await scope(actor);
  if (sc && !sc.includes(c.departmentId)) throw forbidden('That subject belongs to another department', 'dept_out_of_scope');
  return c;
}

async function list(actor) {
  const sc = await scope(actor);
  if (sc && !sc.length) return { subjects: [] };
  const p = [actor.tenantId];
  let w = 'c.tenant_id = ?';
  if (sc) { w += ` AND c.department_id IN (${sc.map(() => '?').join(',')})`; p.push(...sc); }
  const rows = await db.query(
    `SELECT c.id, c.code, c.title, c.department_id AS departmentId, d.code AS departmentCode, c.owner_id AS facultyId, f.name AS facultyName, f.reg_id AS facultyReg,
            (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id) AS topics
       FROM courses c LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN students f ON f.id = c.owner_id WHERE ${w} ORDER BY d.code, c.code`, p);
  return { subjects: rows };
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

async function update(actor, id, raw) {
  const c = await loadSubject(actor, id);
  const { title, code } = clean(raw);
  await db.query('UPDATE courses SET title = ?, code = ? WHERE id = ?', [title, code, id]);
  await cache.del(`catalog:${c.id}`, `browse:${actor.tenantId}`);
  return { ok: true };
}

async function assign(actor, id, facultyId) {
  const c = await loadSubject(actor, id);
  const fid = facultyId == null || facultyId === '' ? null : Number(facultyId);
  await assertFacultyOf(actor, fid, c.departmentId);
  const fac = fid ? await db.one('SELECT name FROM students WHERE id = ?', [fid]) : null;
  await db.query('UPDATE courses SET owner_id = ?, instructor = ? WHERE id = ?', [fid, fac ? fac.name : '-', id]);
  await cache.del(`catalog:${id}`, `browse:${actor.tenantId}`);
  return { ok: true };
}

module.exports = { list, faculty, create, update, assign };
