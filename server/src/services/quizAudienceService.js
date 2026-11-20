// Quizzes made for chosen students, and the attempts each student may take.
//  - pick / resolve: the student picker (filter by roll number, name, department, year, course) and the roll-number upload that fills it.
//  - getAudience / setAudience: the students a 'selected' quiz was made for.
//  - sheet / grant: one row per student who can take the quiz with their attempts used and allowed, and extra attempts given by staff
//    (a lost connection, a broken device ...). The quiz's own limit is tests.max_attempts; extra attempts are added on top for that student only.
// Who may do what is the same everywhere: the quiz's manager (quizService.canManage: its faculty, the HOD of its department, the admin) and,
// for choosing students, only students of the manager's own departments (the admin: everyone).
const db = require('../config/db');
const User = require('../models/User');
const Test = require('../models/Test');
const search = require('../utils/search');
const { bad, forbidden } = require('../utils/errors');

const MAX_PICK_PAGE = 100, MAX_IDS = 2000, MAX_AUDIENCE = 5000, MAX_GRANT_IDS = 500, MAX_EXTRA = 20, MAX_STEP = 10;
const ph = (n) => Array(n).fill('?').join(',');
const quiz = () => require('./quizService'); // loaded when needed: quizService also loads this file

// null = every department (the admin); otherwise the departments the actor belongs to
const scopeOf = async (user) => (user.role === 'admin' ? null : User.departmentIds(user.id));

// the SQL for "an active student of this college inside the actor's departments"
function studentWhere(user, scope, alias = 's') {
  const w = [`${alias}.tenant_id = ?`, `${alias}.deleted_at IS NULL`, `EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = ${alias}.id AND ur.role = 'student')`], p = [user.tenantId];
  if (scope) { w.push(`EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = ${alias}.id AND ud.department_id IN (${scope.length ? ph(scope.length) : 'NULL'}))`); p.push(...scope); }
  return { w, p };
}
const DEPTS = (alias = 's') => `(SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = ${alias}.id)`;
const person = (r) => ({ id: Number(r.id), regId: r.regId, name: r.name, year: r.year, depts: r.depts ? r.depts.split(',') : [] });

// ---------------------------------------------------------------- the picker
async function pick(user, q) {
  const scope = await scopeOf(user);
  const { w, p } = studentWhere(user, scope);
  w.push('s.active = 1');
  const deptId = q.deptId ? Number(q.deptId) : null;
  if (deptId) {
    if (scope && !scope.includes(deptId)) throw forbidden('That department is outside your departments', 'dept_out_of_scope');
    w.push('EXISTS (SELECT 1 FROM user_departments ud2 WHERE ud2.user_id = s.id AND ud2.department_id = ?)'); p.push(deptId);
  }
  const year = q.year ? Number(q.year) : null;
  if (year) { w.push('s.year = ?'); p.push(year); }
  if (q.courseId) { w.push('EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.course_id = ?)'); p.push(String(q.courseId)); }
  search.add(w, p, q.q, search.person('s', { contact: false })); // faculty choosing students do not search by email or phone
  const W = w.join(' AND ');
  const total = Number((await db.one(`SELECT COUNT(*) AS n FROM students s WHERE ${W}`, p)).n);
  // "select everyone who matches": the ids of up to MAX_IDS matching students, so the browser can tick them all across pages
  if (q.all) { const rows = (await db.query(`SELECT s.id, s.reg_id AS regId, s.name, s.year, ${DEPTS()} AS depts FROM students s WHERE ${W} ORDER BY s.reg_id LIMIT ${MAX_IDS}`, p)).map(person); return { total, ids: rows.map((r) => r.id), rows, capped: total > MAX_IDS }; }
  const limit = Math.max(1, Math.min(MAX_PICK_PAGE, Number(q.limit) || 25)), offset = Math.max(0, Number(q.offset) || 0);
  const rows = await db.query(`SELECT s.id, s.reg_id AS regId, s.name, s.year, ${DEPTS()} AS depts FROM students s WHERE ${W} ORDER BY s.reg_id LIMIT ${limit} OFFSET ${offset}`, p);
  return { total, rows: rows.map(person) };
}

// A list of roll numbers (from an uploaded sheet) turned into students; the ones that cannot be used come back with the reason.
async function resolve(user, rawRolls) {
  if (!Array.isArray(rawRolls) || !rawRolls.length || rawRolls.length > MAX_IDS) throw bad(`Send between 1 and ${MAX_IDS} roll numbers`, 'validation');
  const rolls = [...new Set(rawRolls.map((r) => String(r == null ? '' : r).trim().toUpperCase()).filter(Boolean))];
  if (!rolls.length) throw bad('No roll numbers found in the file', 'validation');
  const scope = await scopeOf(user);
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name, s.year, s.active, ${DEPTS()} AS depts,
            EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = s.id AND ur.role = 'student') AS isStudent,
            (SELECT GROUP_CONCAT(ud.department_id) FROM user_departments ud WHERE ud.user_id = s.id) AS deptIds
       FROM students s WHERE s.tenant_id = ? AND s.deleted_at IS NULL AND s.reg_id IN (${ph(rolls.length)})`, [user.tenantId, ...rolls]);
  const byRoll = new Map(rows.map((r) => [r.regId, r]));
  const found = [], skipped = [];
  for (const roll of rolls) {
    const r = byRoll.get(roll);
    if (!r || !Number(r.isStudent)) { skipped.push({ roll, reason: 'No such student' }); continue; }
    if (!Number(r.active)) { skipped.push({ roll, reason: 'Account is inactive' }); continue; }
    if (scope && !(r.deptIds || '').split(',').map(Number).some((d) => scope.includes(d))) { skipped.push({ roll, reason: 'Not in your departments' }); continue; }
    found.push(person(r));
  }
  return { found, skipped };
}

// ---------------------------------------------------------------- the students a quiz was made for
async function getAudience(user, testId) {
  await quiz().assertOwn(user, testId);
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name, s.year, ${DEPTS()} AS depts FROM test_audience ta JOIN students s ON s.id = ta.student_id
      WHERE ta.test_id = ? AND s.deleted_at IS NULL ORDER BY s.reg_id LIMIT ${MAX_AUDIENCE}`, [testId]);
  return { students: rows.map(person) };
}

// Replaces the list. Only the students who are being ADDED have to be inside the actor's departments: an HOD saving a quiz the admin made
// for students of several departments keeps the ones that were already there.
async function setAudience(user, testId, rawIds) {
  if (!Array.isArray(rawIds) || rawIds.length > MAX_AUDIENCE) throw bad(`Choose up to ${MAX_AUDIENCE} students`, 'validation');
  const ids = [...new Set(rawIds.map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n < 1)) throw bad('Invalid student selection', 'validation');
  if (!ids.length) throw bad('Choose at least one student for this quiz', 'validation');
  const before = new Set((await db.query('SELECT student_id AS id FROM test_audience WHERE test_id = ?', [testId])).map((r) => Number(r.id)));
  const added = ids.filter((i) => !before.has(i));
  if (added.length) {
    const { w, p } = studentWhere(user, await scopeOf(user));
    let ok = 0;
    for (let i = 0; i < added.length; i += 500) {
      const part = added.slice(i, i + 500);
      ok += Number((await db.one(`SELECT COUNT(*) AS n FROM students s WHERE ${w.join(' AND ')} AND s.id IN (${ph(part.length)})`, [...p, ...part])).n);
    }
    if (ok !== added.length) throw bad('Some of the chosen people are not students of your departments', 'validation');
  }
  await db.tx(async (t) => {
    await t.query('DELETE FROM test_audience WHERE test_id = ?', [testId]);
    for (let i = 0; i < ids.length; i += 500) {
      const part = ids.slice(i, i + 500);
      await t.query(`INSERT INTO test_audience (test_id, student_id) VALUES ${part.map(() => '(?,?)').join(',')}`, part.flatMap((id) => [testId, id]));
    }
  });
  return ids.length;
}

// ---------------------------------------------------------------- attempts: who has used how many, and extra attempts
// The students who can take the quiz. Same three audiences as Test.listForStudent (enrolled / all, by department and year / selected).
function rosterWhere(t) {
  const w = ['s.tenant_id = ?', 's.deleted_at IS NULL', "EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = s.id AND ur.role = 'student')"], p = [t.tenantId];
  if (t.visibility === 'selected') { w.push('EXISTS (SELECT 1 FROM test_audience ta WHERE ta.test_id = ? AND ta.student_id = s.id)'); p.push(t.id); }
  else if (t.visibility === 'all') {
    w.push('s.active = 1');
    if (t.deptId) { w.push('EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = s.id AND ud.department_id = ?)'); p.push(t.deptId); }
    if (t.year) { w.push('s.year = ?'); p.push(t.year); }
  } else { w.push('EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.course_id = ?)'); p.push(t.courseId); }
  return { w, p };
}

async function sheet(user, testId, q) {
  await quiz().assertOwn(user, testId);
  const t = await db.one("SELECT id, tenant_id AS tenantId, title, course_id AS courseId, visibility, target_department_id AS deptId, target_year AS year, max_attempts AS maxAttempts, IF(closes_at IS NOT NULL AND closes_at <= NOW(3), 'completed', status) AS status FROM tests WHERE id = ?", [testId]);
  const { w, p } = rosterWhere(t);
  search.add(w, p, q.q, search.person('s', { contact: false }));
  const inner = `SELECT s.id, s.reg_id AS regId, s.name, s.year,
      (SELECT COUNT(*) FROM test_attempts x WHERE x.test_id = ? AND x.student_id = s.id) AS used,
      (SELECT COUNT(*) FROM test_attempts x WHERE x.test_id = ? AND x.student_id = s.id AND x.submitted_at IS NULL) AS open,
      COALESCE((SELECT g.extra FROM test_attempt_grants g WHERE g.test_id = ? AND g.student_id = s.id), 0) AS extra,
      (SELECT x.score FROM test_attempts x WHERE x.test_id = ? AND x.student_id = s.id AND x.counted = 1 AND x.submitted_at IS NOT NULL LIMIT 1) AS best,
      (SELECT x.total FROM test_attempts x WHERE x.test_id = ? AND x.student_id = s.id AND x.counted = 1 AND x.submitted_at IS NOT NULL LIMIT 1) AS outOf
    FROM students s WHERE ${w.join(' AND ')}`;
  const ip = [testId, testId, testId, testId, testId, ...p];
  const show = ['noneLeft', 'notAttempted', 'someLeft'].includes(q.show) ? q.show : 'all';
  const cond = show === 'noneLeft' ? 'WHERE r.used >= ? + r.extra' : show === 'someLeft' ? 'WHERE r.used > 0 AND r.used < ? + r.extra' : show === 'notAttempted' ? 'WHERE r.used = 0' : '';
  const cp = show === 'noneLeft' || show === 'someLeft' ? [t.maxAttempts] : [];
  const total = Number((await db.one(`SELECT COUNT(*) AS n FROM (${inner}) r ${cond}`, [...ip, ...cp])).n);
  const quizInfo = { id: t.id, title: t.title, maxAttempts: Number(t.maxAttempts), status: t.status };
  if (q.all) return { quiz: quizInfo, total, ids: (await db.query(`SELECT r.id FROM (${inner}) r ${cond} ORDER BY r.regId LIMIT ${MAX_IDS}`, [...ip, ...cp])).map((r) => Number(r.id)) };
  const limit = Math.max(1, Math.min(100, Number(q.limit) || 50)), offset = Math.max(0, Number(q.offset) || 0);
  const rows = await db.query(`SELECT r.* FROM (${inner}) r ${cond} ORDER BY r.regId LIMIT ${limit} OFFSET ${offset}`, [...ip, ...cp]);
  return {
    quiz: quizInfo, total,
    rows: rows.map((r) => ({ id: Number(r.id), regId: r.regId, name: r.name, year: r.year, used: Number(r.used), open: Number(r.open) > 0, extra: Number(r.extra), allowed: Math.max(Number(t.maxAttempts) + Number(r.extra), Number(r.used)), best: r.best == null ? null : Number(r.best), outOf: r.outOf == null ? null : Number(r.outOf) })),
  };
}

// Changes each student's attempts by `add`: more (1 to 10) or fewer (-1 to -10). It never takes away attempts a student has already used (they stay allowed
// at least as many as they have started), and anyone who could not take the quiz anyway (not in its audience) is skipped with the reason.
async function grant(user, testId, rawIds, rawAdd) {
  await quiz().assertOwn(user, testId);
  if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > MAX_GRANT_IDS) throw bad(`Choose between 1 and ${MAX_GRANT_IDS} students`, 'validation');
  const ids = [...new Set(rawIds.map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n < 1)) throw bad('Invalid selection', 'validation');
  const add = Number(rawAdd);
  if (!Number.isInteger(add) || add === 0 || Math.abs(add) > MAX_STEP) throw bad(`Add or remove between 1 and ${MAX_STEP} attempts`, 'validation');
  const base = Number((await db.one('SELECT max_attempts AS n FROM tests WHERE id = ?', [testId])).n);
  const names = new Map((await db.query(`SELECT id, reg_id AS regId, name FROM students WHERE tenant_id = ? AND id IN (${ph(ids.length)})`, [user.tenantId, ...ids])).map((r) => [Number(r.id), r]));
  const results = [];
  for (const id of ids) {
    const who = names.get(id) || {};
    const rowBase = { id, regId: who.regId || null, name: who.name || null };
    if (!who.regId) { results.push({ ...rowBase, status: 'skipped', reason: 'No such student' }); continue; }
    if (!(await Test.findForStudent(id, testId))) { results.push({ ...rowBase, status: 'skipped', reason: 'This quiz is not open to them' }); continue; }
    const used = Number((await db.one('SELECT COUNT(*) AS n FROM test_attempts WHERE test_id = ? AND student_id = ?', [testId, id])).n);
    const cur = Number(((await db.one('SELECT extra FROM test_attempt_grants WHERE test_id = ? AND student_id = ?', [testId, id])) || { extra: 0 }).extra);
    let next = cur + add;
    if (base + next < used) next = used - base;      // attempts already taken cannot be taken back
    if (next > MAX_EXTRA) next = MAX_EXTRA;
    if (next === cur) { results.push({ ...rowBase, status: 'skipped', reason: add < 0 ? 'Already down to the attempts they have used' : `Already at the most (${MAX_EXTRA} extra)` }); continue; }
    await db.query(
      `INSERT INTO test_attempt_grants (test_id, student_id, extra, granted_by) VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE extra = VALUES(extra), granted_by = VALUES(granted_by)`, [testId, id, next, user.id]);
    results.push({ ...rowBase, status: 'changed', change: next - cur, extra: next, allowed: Math.max(base + next, used) });
  }
  return { changed: results.filter((r) => r.status === 'changed').length, skipped: results.filter((r) => r.status === 'skipped').length, results };
}

// How many students can take the quiz (t: id, tenantId, courseId, visibility, deptId, year): the faculty's Home shows "not started" from it.
async function rosterCount(t) {
  const { w, p } = rosterWhere(t);
  return Number((await db.one(`SELECT COUNT(*) AS n FROM students s WHERE ${w.join(' AND ')}`, p)).n);
}

module.exports = { pick, resolve, getAudience, setAudience, sheet, grant, rosterCount, rosterWhere, MAX_EXTRA };
