const crypto = require('crypto');
const db = require('../config/db');
const Achievement = require('../models/Achievement');
const Progress = require('../models/Progress');
const Course = require('../models/Course');
const courseService = require('./courseService');
const { hashStr } = require('../utils/prng');
const { bad, forbidden, notFound } = require('../utils/errors');

// Learning paths: a named bundle of published courses (for example "Data Science starter"). A student enrols in the whole path in one click,
// sees one progress figure, and earns one certificate when every course in it is finished. Faculty, HODs, the Principal and the Admin build them.
const BUILDERS = ['faculty', 'hod', 'principal', 'admin'];
const SEE_ALL = ['principal', 'admin'];
const ph = (n) => Array(n).fill('?').join(',');
const pct = (done, total) => (total ? Math.round((Number(done) / Number(total)) * 100) : 0);

const assertBuilder = (u) => { if (!BUILDERS.includes(u.role)) throw forbidden('Your current role cannot build learning paths', 'role_not_allowed'); };

function cleanPath(raw) {
  const title = String(raw.title || '').trim(), description = String(raw.description || '').trim();
  if (title.length < 3 || title.length > 160) throw bad('Title must be 3-160 characters', 'validation');
  if (description.length > 400) throw bad('Description is limited to 400 characters', 'validation');
  const courseIds = [...new Set((Array.isArray(raw.courseIds) ? raw.courseIds : []).map(String))];
  if (courseIds.length < 1 || courseIds.length > 12) throw bad('Choose between 1 and 12 courses', 'validation');
  return { title, description, courseIds, published: raw.published ? 1 : 0 };
}

async function loadCourses(pathIds) {
  if (!pathIds.length) return new Map();
  const rows = await db.query(
    `SELECT pc.path_id AS pathId, c.id, c.code, c.title, c.department, c.published
       FROM learning_path_courses pc JOIN courses c ON c.id = pc.course_id WHERE pc.path_id IN (${ph(pathIds.length)}) AND c.deleted_at IS NULL ORDER BY pc.position`, pathIds);
  const m = new Map();
  for (const r of rows) { if (!m.has(r.pathId)) m.set(r.pathId, []); m.get(r.pathId).push({ id: r.id, code: r.code, title: r.title, department: r.department, published: !!r.published }); }
  return m;
}

// Published courses that can go into a path.
async function courseOptions(user) {
  assertBuilder(user);
  return { courses: await db.query('SELECT id, code, title, department FROM courses WHERE tenant_id = ? AND published = 1 ORDER BY department, title', [user.tenantId]) };
}

async function list(user) {
  if (user.role === 'student') return { paths: await listForStudent(user), canBuild: false };
  assertBuilder(user);
  const own = SEE_ALL.includes(user.role) ? '' : ' AND p.owner_id = ?';
  const rows = await db.query(
    `SELECT p.id, p.title, p.description, p.published, p.owner_id AS ownerId, o.name AS owner, UNIX_TIMESTAMP(p.created_at) * 1000 AS at
       FROM learning_paths p JOIN students o ON o.id = p.owner_id WHERE p.tenant_id = ?${own} ORDER BY p.created_at DESC`, own ? [user.tenantId, user.id] : [user.tenantId]);
  const courses = await loadCourses(rows.map((r) => r.id));
  const learners = rows.length ? await db.query(
    `SELECT pc.path_id AS pathId, COUNT(*) AS n FROM (
       SELECT e.student_id, pc2.path_id FROM learning_path_courses pc2 JOIN enrollments e ON e.course_id = pc2.course_id WHERE pc2.path_id IN (${ph(rows.length)})
        GROUP BY e.student_id, pc2.path_id HAVING COUNT(*) = (SELECT COUNT(*) FROM learning_path_courses x WHERE x.path_id = pc2.path_id)) pc GROUP BY pc.path_id`, rows.map((r) => r.id)) : [];
  const learnerOf = new Map(learners.map((l) => [l.pathId, Number(l.n)]));
  return { canBuild: true, paths: rows.map((r) => ({ id: r.id, title: r.title, description: r.description, published: !!r.published, owner: r.owner, mine: r.ownerId === user.id, at: Number(r.at), courses: courses.get(r.id) || [], learners: learnerOf.get(r.id) || 0 })) };
}

async function listForStudent(user) {
  const rows = await db.query('SELECT p.id, p.title, p.description, o.name AS owner FROM learning_paths p JOIN students o ON o.id = p.owner_id WHERE p.tenant_id = ? AND p.published = 1 ORDER BY p.title', [user.tenantId]);
  const courses = await loadCourses(rows.map((r) => r.id));
  const mine = new Set(await Course.enrolledIds(user.id));
  const certs = new Map((await Achievement.certificates(user.id)).filter((c) => c.pid).map((c) => [c.pid, c]));
  const out = [];
  for (const r of rows) {
    const cs = [];
    for (const c of (courses.get(r.id) || []).filter((x) => x.published || mine.has(x.id))) {
      const enrolled = mine.has(c.id);
      const counts = enrolled ? await Progress.courseCounts(user.id, c.id) : { total: 0, done: 0 };
      cs.push({ ...c, enrolled, progress: pct(counts.done, counts.total) });
    }
    if (!cs.length) continue;
    const progress = Math.round(cs.reduce((a, c) => a + c.progress, 0) / cs.length);
    let cert = certs.get(r.id) || null;
    if (!cert && cs.every((c) => c.enrolled && c.progress === 100)) cert = await issuePath(user, r.id);
    out.push({ id: r.id, title: r.title, description: r.description, owner: r.owner, courses: cs, progress, enrolledAll: cs.every((c) => c.enrolled), certificate: !!cert });
  }
  return out;
}

async function setCourses(t, pathId, courseIds) {
  await t.query('DELETE FROM learning_path_courses WHERE path_id = ?', [pathId]);
  await t.query(`INSERT INTO learning_path_courses (path_id, course_id, position) VALUES ${courseIds.map(() => '(?,?,?)').join(',')}`, courseIds.flatMap((c, i) => [pathId, c, i]));
}
async function assertCourses(user, courseIds) {
  const ok = await db.query(`SELECT id FROM courses WHERE tenant_id = ? AND published = 1 AND id IN (${ph(courseIds.length)})`, [user.tenantId, ...courseIds]);
  if (ok.length !== courseIds.length) throw bad('Only published courses of this college can be added', 'validation');
}

async function create(user, raw) {
  assertBuilder(user);
  const p = cleanPath(raw);
  await assertCourses(user, p.courseIds);
  const id = 'lp' + crypto.randomBytes(5).toString('hex');
  await db.tx(async (t) => {
    await t.query('INSERT INTO learning_paths (id, tenant_id, title, description, owner_id, published) VALUES (?,?,?,?,?,?)', [id, user.tenantId, p.title, p.description, user.id, p.published]);
    await setCourses(t, id, p.courseIds);
  });
  return { id };
}

async function loadOwned(user, id) {
  const p = await db.one('SELECT id, tenant_id AS tenantId, owner_id AS ownerId FROM learning_paths WHERE id = ?', [id]);
  if (!p || p.tenantId !== user.tenantId) throw notFound('Learning path not found');
  if (!SEE_ALL.includes(user.role) && p.ownerId !== user.id) throw forbidden('This learning path belongs to someone else', 'not_owner');
  return p;
}

async function update(user, id, raw) {
  assertBuilder(user);
  await loadOwned(user, id);
  const p = cleanPath(raw);
  await assertCourses(user, p.courseIds);
  await db.tx(async (t) => {
    await t.query('UPDATE learning_paths SET title = ?, description = ?, published = ? WHERE id = ?', [p.title, p.description, p.published, id]);
    await setCourses(t, id, p.courseIds);
  });
  return { ok: true };
}

async function remove(user, id) {
  assertBuilder(user);
  await loadOwned(user, id);
  await db.query('DELETE FROM learning_paths WHERE id = ?', [id]); // its course links go with it; certificates already issued stay
  return { ok: true };
}

// One click enrols the student in every (published) course of the path.
async function enrol(user, id) {
  const p = await db.one('SELECT id FROM learning_paths WHERE id = ? AND tenant_id = ? AND published = 1', [id, user.tenantId]);
  if (!p) throw notFound('Learning path not found');
  const rows = await db.query('SELECT c.id FROM learning_path_courses pc JOIN courses c ON c.id = pc.course_id WHERE pc.path_id = ? AND c.published = 1', [id]);
  for (const r of rows) await Course.enrol(user.id, r.id);
  await courseService.dropList(user.id);
  return { enrolled: rows.length };
}

const codeFor = (studentId, pathId) => `VA-PATH-${new Date().getUTCFullYear()}-${String((hashStr(`${studentId}:${pathId}`) % 9000) + 1000)}`;

// Issues the path certificate when every course of the path is enrolled in and finished (idempotent).
async function issuePath(user, pathId) {
  const p = await db.one('SELECT p.id, p.title, o.name AS owner FROM learning_paths p JOIN students o ON o.id = p.owner_id WHERE p.id = ?', [pathId]);
  if (!p) return null;
  await db.query('INSERT IGNORE INTO certificates (tenant_id, student_id, course_id, path_id, course_title, instructor, code, issued_on) VALUES (?,?,NULL,?,?,?,?,CURDATE())', [user.tenantId, user.id, p.id, p.title, p.owner, codeFor(user.id, p.id)]);
  return (await Achievement.certificates(user.id)).find((c) => c.pid === pathId) || null;
}

async function certificate(user, id) {
  const rows = await db.query('SELECT c.id FROM learning_path_courses pc JOIN courses c ON c.id = pc.course_id WHERE pc.path_id = ? AND c.deleted_at IS NULL', [id]);
  if (!rows.length) throw notFound('Learning path not found');
  const mine = new Set(await Course.enrolledIds(user.id));
  for (const r of rows) {
    const counts = mine.has(r.id) ? await Progress.courseCounts(user.id, r.id) : null;
    if (!counts || !counts.total || Number(counts.done) < counts.total) throw forbidden('Finish every course of the path to earn its certificate', 'not_complete');
  }
  return { certificate: await issuePath(user, id) };
}

// Called when a course is finished: any path that has now been completed in full gets its certificate.
async function onCourseComplete(student, courseId) {
  const paths = await db.query('SELECT DISTINCT pc.path_id AS id FROM learning_path_courses pc JOIN learning_paths p ON p.id = pc.path_id WHERE pc.course_id = ? AND p.published = 1', [courseId]);
  for (const p of paths) await certificate({ id: student.id, tenantId: student.tenantId }, p.id).catch(() => {});
}

module.exports = { list, create, update, remove, enrol, certificate, courseOptions, onCourseComplete };
