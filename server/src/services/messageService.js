const fsp = require('fs/promises');
const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const env = require('../config/env');
const storageGuard = require('./storageGuard');
const cache = require('../config/cache');
const User = require('../models/User');
const { bad, forbidden, notFound } = require('../utils/errors');
const { plain } = require('../utils/text');

const ph = (n) => Array(n).fill('?').join(',');

// Who may message whom. Admin does not broadcast (not part of the brief).
const CAN_REACH = { faculty: ['student'], management: ['principal', 'hod', 'faculty', 'student'], principal: ['hod', 'faculty', 'student'], hod: ['faculty', 'student'] };
const CATEGORIES = { faculty: ['message'], management: ['message', 'circular'], principal: ['message', 'memo', 'directive', 'circular'], hod: ['message', 'memo', 'circular'] };
const MAGIC = [['%PDF-', 0, 'pdf'], ['PK', 0, 'zip'], ['\xd0\xcf\x11\xe0', 0, 'ole'], ['\x89PNG', 0, 'png'], ['\xff\xd8\xff', 0, 'jpg']];

// A faculty member reaches the students assigned to them and the students enrolled in the subjects they own.
async function facultyReach(u) {
  const [assigned, enrolled] = await Promise.all([
    db.query('SELECT student_id AS id FROM faculty_students WHERE faculty_id = ?', [u.id]),
    db.query('SELECT e.course_id AS courseId, e.student_id AS id FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.owner_id = ? AND c.tenant_id = ? AND c.deleted_at IS NULL', [u.id, u.tenantId]),
  ]);
  const byCourse = new Map();
  for (const r of enrolled) { if (!byCourse.has(r.courseId)) byCourse.set(r.courseId, []); byCourse.get(r.courseId).push(r.id); }
  const all = new Set([...assigned.map((r) => r.id), ...enrolled.map((r) => r.id)]);
  return { assigned: assigned.map((r) => r.id), byCourse, all };
}

const scopeOf = async (u) => (u.role === 'hod' ? User.departmentIds(u.id) : null);

async function audience(user) {
  const deps = await User.departmentIds(user.id);
  return { roles: user.roles, deps: deps.length ? deps : [0] };
}
// SQL fragment + params: does message m have a target rule matching this person?
const matches = (a, userId) => ({
  sql: `EXISTS (SELECT 1 FROM message_targets t WHERE t.message_id = m.id AND (t.user_id = ? OR (t.user_id IS NULL AND (t.role IS NULL OR t.role IN (${ph(a.roles.length)}))
        AND (t.dept_id IS NULL OR t.dept_id IN (${ph(a.deps.length)})))))`,
  params: [userId, ...a.roles, ...a.deps],
});

async function send(user, raw) {
  const reach = CAN_REACH[user.role];
  if (!reach) throw forbidden('Your current role cannot send messages');
  const subject = plain(raw.subject), body = plain(raw.body);
  if (subject.length < 2 || subject.length > 200) throw bad('Subject must be 2-200 characters', 'validation');
  if (!body || body.length > 10000) throw bad('Write a message (up to 10000 characters)', 'validation');
  const category = CATEGORIES[user.role].includes(raw.category) ? raw.category : 'message';
  const scope = await scopeOf(user);
  const depts = await User.departments(user.tenantId);
  const deptOk = (id) => depts.some((d) => d.id === id) && (!scope || scope.includes(id));

  const rules = [], peopleIds = new Set();
  const fr = user.role === 'faculty' ? await facultyReach(user) : null;
  if (fr && !fr.all.size) throw forbidden('No students are assigned to you and none are enrolled in your subjects yet', 'no_students');
  for (const g of Array.isArray(raw.groups) ? raw.groups : []) {
    if (fr) { // faculty: their assigned students, the scholars of one of their subjects, or both
      if (g.role !== 'student') throw forbidden('Faculty can message students only', 'role_not_allowed');
      if (g.courseId) {
        const ids = fr.byCourse.get(String(g.courseId));
        if (!ids) throw forbidden('That subject is not one of yours, or nobody is enrolled yet', 'dept_out_of_scope');
        ids.forEach((id) => peopleIds.add(id));
      } else (g.scope === 'assigned' ? fr.assigned : [...fr.all]).forEach((id) => peopleIds.add(id));
      continue;
    }
    if (!reach.includes(g.role)) throw forbidden(`As ${user.role} you cannot message: ${g.role}`, 'role_not_allowed');
    const dept = g.deptId ? Number(g.deptId) : null;
    if (dept && !deptOk(dept)) throw forbidden('That department is outside your scope', 'dept_out_of_scope');
    if (!dept && scope) { // an HOD addressing "all" means all of their own departments
      for (const d of scope) rules.push({ role: g.role, dept: d });
    } else rules.push({ role: g.role, dept });
  }
  const regIds = [...new Set((Array.isArray(raw.regIds) ? raw.regIds : []).map((r) => String(r).trim().toUpperCase()).filter(Boolean))].slice(0, 100);
  for (const reg of regIds) {
    const t = await db.one('SELECT s.id FROM students s WHERE s.tenant_id = ? AND s.reg_id = ? AND s.deleted_at IS NULL', [user.tenantId, reg]);
    if (!t) throw bad(`Unknown ID: ${reg}`, 'validation');
    const [roles, tdeps] = await Promise.all([db.query('SELECT role FROM user_roles WHERE user_id = ?', [t.id]), User.departmentIds(t.id)]);
    if (!roles.some((r) => reach.includes(r.role))) throw forbidden(`You cannot message ${reg}`, 'role_not_allowed');
    if (scope && !tdeps.some((d) => scope.includes(d))) throw forbidden(`${reg} is outside your departments`, 'dept_out_of_scope');
    if (fr && !fr.all.has(t.id)) throw forbidden(`${reg} is neither assigned to you nor enrolled in one of your subjects`, 'dept_out_of_scope');
    peopleIds.add(t.id);
  }
  const people = [...peopleIds];
  if (!rules.length && !people.length) throw bad('Choose at least one recipient group or person', 'validation');

  const id = await db.tx(async (t) => {
    const r = await t.query('INSERT INTO messages (tenant_id, sender_id, category, subject, body) VALUES (?,?,?,?,?)', [user.tenantId, user.id, category, subject, body]);
    for (const x of rules) await t.query('INSERT INTO message_targets (message_id, role, dept_id) VALUES (?,?,?)', [r.insertId, x.role, x.dept]);
    for (let i = 0; i < people.length; i += 500) { // individual recipients, in chunks (a subject can have thousands of scholars)
      const chunk = people.slice(i, i + 500);
      await t.query(`INSERT INTO message_targets (message_id, user_id) VALUES ${chunk.map(() => '(?,?)').join(',')}`, chunk.flatMap((uid) => [r.insertId, uid]));
    }
    return r.insertId;
  });
  await bumpEpoch(user.tenantId);
  return { id };
}

const cols = `m.id, m.category, m.subject, LEFT(m.body, 160) AS preview, m.file_name AS fileName, UNIX_TIMESTAMP(m.created_at) * 1000 AS at, s.name AS sender, s.reg_id AS senderReg`;

async function inbox(user, q) {
  const a = await audience(user), mt = matches(a, user.id);
  const limit = Math.min(100, Math.max(1, Number(q.limit) || 30)) | 0, offset = Math.max(0, Number(q.offset) || 0) | 0;
  const rows = await db.query(
    `SELECT ${cols}, (r.user_id IS NOT NULL) AS isRead FROM messages m JOIN students s ON s.id = m.sender_id LEFT JOIN message_reads r ON r.message_id = m.id AND r.user_id = ?
      WHERE m.tenant_id = ? AND ${mt.sql}${q.category ? ' AND m.category = ?' : ''} ORDER BY m.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    [user.id, user.tenantId, ...mt.params, ...(q.category ? [String(q.category)] : [])]);
  return { messages: rows.map((r) => ({ ...r, at: Number(r.at), isRead: !!r.isRead })) };
}

// The badge is polled by every open tab, so each user's count is cached for 20 s. A tenant 'epoch' (set when anything is
// sent) is part of the key, and reading a message drops that user's entry, so new mail and read mail show up at once on
// the worker that handled it (and within 20 s elsewhere when no shared Redis is configured).
const epochKey = (tenantId) => `msgepoch:${tenantId}`;
const unreadKey = (user, epoch) => `unread:${user.id}:${epoch || 0}`;
const bumpEpoch = (tenantId) => cache.set(epochKey(tenantId), Date.now(), 86400);

async function unread(user) {
  const epoch = await cache.get(epochKey(user.tenantId));
  return cache.wrap(unreadKey(user, epoch), 20, () => countUnread(user));
}

async function countUnread(user) {
  const a = await audience(user), mt = matches(a, user.id);
  const r = await db.one(`SELECT COUNT(*) AS n FROM messages m LEFT JOIN message_reads r ON r.message_id = m.id AND r.user_id = ? WHERE m.tenant_id = ? AND r.user_id IS NULL AND ${mt.sql}`, [user.id, user.tenantId, ...mt.params]);
  return { unread: Number(r.n) };
}

async function sent(user) {
  const rows = await db.query(
    `SELECT ${cols}, (SELECT COUNT(*) FROM message_reads r WHERE r.message_id = m.id) AS readCount FROM messages m JOIN students s ON s.id = m.sender_id WHERE m.sender_id = ? ORDER BY m.created_at DESC LIMIT 100`, [user.id]);
  return { messages: rows.map((r) => ({ ...r, at: Number(r.at), readCount: Number(r.readCount) })) };
}

async function canSee(user, id) {
  const m = await db.one(`SELECT m.id, m.sender_id AS senderId, m.file_path AS filePath, m.file_name AS fileName FROM messages m WHERE m.id = ? AND m.tenant_id = ?`, [id, user.tenantId]);
  if (!m) throw notFound('Message not found');
  if (m.senderId === user.id) return m;
  const a = await audience(user), mt = matches(a, user.id);
  if (!(await db.one(`SELECT 1 AS x FROM messages m WHERE m.id = ? AND ${mt.sql}`, [id, ...mt.params]))) throw notFound('Message not found');
  return m;
}

async function read(user, id) {
  const m = await canSee(user, id);
  const row = await db.one(`SELECT ${cols}, m.body, m.category FROM messages m JOIN students s ON s.id = m.sender_id WHERE m.id = ?`, [id]);
  if (m.senderId !== user.id) {
    await db.query('INSERT IGNORE INTO message_reads (user_id, message_id) VALUES (?,?)', [user.id, id]);
    await cache.del(unreadKey(user, await cache.get(epochKey(user.tenantId))));
  }
  return { message: { ...row, at: Number(row.at) } };
}

async function attach(user, id, buf, name) {
  const m = await db.one('SELECT sender_id AS senderId FROM messages WHERE id = ?', [id]);
  if (!m || m.senderId !== user.id) throw forbidden('Only the sender can attach a file', 'not_owner');
  const head = Buffer.isBuffer(buf) ? buf.subarray(0, 8).toString('latin1') : '';
  if (!Buffer.isBuffer(buf) || buf.length < 8 || buf.length > 10 * 1024 * 1024 || !MAGIC.some(([sig]) => head.startsWith(sig))) throw bad('Attach a PDF, Word, Excel, PowerPoint, PNG or JPEG file (max 10 MB)', 'validation');
  const safe = String(name || 'document').replace(/[^\w. -]/g, '_').slice(0, 150);
  const rel = `documents/${id}-${safe}`;
  await fsp.mkdir(path.join(env.storageDir, 'documents'), { recursive: true });
  await storageGuard.assertRoom(buf.length); // refuses the upload once STORAGE_MAX_MB is reached
  await fsp.writeFile(path.join(env.storageDir, rel), buf);
  await db.query('UPDATE messages SET file_path = ?, file_name = ? WHERE id = ?', [rel, safe, id]);
  return { ok: true };
}

async function file(user, id) {
  const m = await canSee(user, id);
  if (!m.filePath) throw notFound('No attachment');
  const abs = path.join(env.storageDir, m.filePath);
  if (!fs.existsSync(abs)) throw notFound('The attachment file is missing');
  return { abs, name: m.fileName };
}

// Reach options for the compose form (what this role may address).
async function options(user) {
  const reach = CAN_REACH[user.role];
  if (!reach) return { canSend: false };
  if (user.role === 'faculty') {
    const fr = await facultyReach(user);
    const courses = fr.byCourse.size ? await db.query(`SELECT id, code, title FROM courses WHERE id IN (${ph(fr.byCourse.size)}) ORDER BY title`, [...fr.byCourse.keys()]) : [];
    return { canSend: true, roles: ['student'], categories: CATEGORIES.faculty, departments: [], assigned: fr.assigned.length, courses: courses.map((c) => ({ ...c, students: fr.byCourse.get(c.id).length })) };
  }
  const scope = await scopeOf(user);
  const depts = (await User.departments(user.tenantId)).filter((d) => !scope || scope.includes(d.id));
  return { canSend: true, roles: reach, categories: CATEGORIES[user.role], departments: depts };
}

module.exports = { send, inbox, unread, sent, read, attach, file, options };
