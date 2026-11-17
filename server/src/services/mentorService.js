const db = require('../config/db');
const User = require('../models/User');
const search = require('../utils/search');
const { bad, forbidden, notFound } = require('../utils/errors');

// Faculty <-> student assignment (done by the HOD, usually from a spreadsheet) and the progress screens built on it:
//   * "my students": the students an HOD assigned to a faculty member, whatever courses they take
//   * "scholars": the students enrolled in a course the faculty member owns (any department)
const ASSIGNERS = ['admin', 'principal', 'hod'];
const MAX_ROWS = 5000;

const ph = (n) => Array(n).fill('?').join(',');
const pct = (done, total) => (total ? Math.round((Number(done) / Number(total)) * 100) : 0);
const DEPTS = '(SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = s.id)';
const MARKS = '(SELECT ROUND(AVG(100 * t.score / NULLIF(t.total, 0)), 1) FROM test_attempts t WHERE t.student_id = s.id AND t.submitted_at IS NOT NULL AND t.counted = 1 AND t.total > 0)';
const split = (v) => (v ? String(v).split(',') : []);

const assertAssigner = (actor) => { if (!ASSIGNERS.includes(actor.role)) throw forbidden('Your current role cannot assign students to faculty', 'role_not_allowed'); };
const scopeOf = async (actor) => (actor.role === 'hod' ? User.departmentIds(actor.id) : null); // null = every department

// ---- assignment (HOD / Principal / Admin) -----------------------------------------------------------------------------------

// Active faculty the actor may manage (an HOD: those of their own departments), with how many students each has.
async function facultyList(actor) {
  assertAssigner(actor);
  const scope = await scopeOf(actor);
  if (scope && !scope.length) return { faculty: [] };
  const p = [actor.tenantId];
  let w = "s.tenant_id = ? AND s.active = 1 AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'faculty')";
  if (scope) { w += ` AND EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = s.id AND ud.department_id IN (${ph(scope.length)}))`; p.push(...scope); }
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name, ${DEPTS} AS depts, (SELECT COUNT(*) FROM faculty_students fs WHERE fs.faculty_id = s.id) AS students
       FROM students s WHERE ${w} ORDER BY s.name`, p);
  return { faculty: rows.map((r) => ({ ...r, depts: split(r.depts), students: Number(r.students) })) };
}

async function facultyFor(actor, facultyId) {
  const f = await db.one(
    `SELECT s.id, s.reg_id AS regId, s.name FROM students s WHERE s.id = ? AND s.tenant_id = ? AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'faculty')`, [facultyId, actor.tenantId]);
  if (!f) throw notFound('Faculty member not found');
  const scope = await scopeOf(actor);
  if (scope && !(await User.departmentIds(f.id)).some((d) => scope.includes(d))) throw forbidden('That faculty member is outside your departments', 'dept_out_of_scope');
  return f;
}

async function studentsOf(actor, facultyId) {
  assertAssigner(actor);
  const f = await facultyFor(actor, facultyId);
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name, s.year, ${DEPTS} AS depts FROM faculty_students fs JOIN students s ON s.id = fs.student_id WHERE fs.faculty_id = ? ORDER BY s.reg_id`, [f.id]);
  return { faculty: f, students: rows.map((r) => ({ ...r, depts: split(r.depts) })) };
}

// rows: [{ facultyId, studentId }] as written in the sheet (registration / employee IDs). Good rows are saved, bad rows reported.
async function assign(actor, rows) {
  assertAssigner(actor);
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) throw bad(`Send between 1 and ${MAX_ROWS} rows`, 'validation');
  const scope = await scopeOf(actor);
  const clean = rows.map((r, i) => ({ row: i + 2, f: String((r && r.facultyId) || '').trim().toUpperCase(), s: String((r && r.studentId) || '').trim().toUpperCase() }));
  const regs = [...new Set(clean.flatMap((r) => [r.f, r.s]).filter(Boolean))];
  const people = new Map();
  for (let i = 0; i < regs.length; i += 500) {
    const chunk = regs.slice(i, i + 500);
    const found = await db.query(
      `SELECT s.id, s.reg_id AS regId, s.active,
              EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'faculty') AS isFaculty,
              EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'student') AS isStudent,
              (SELECT GROUP_CONCAT(ud.department_id) FROM user_departments ud WHERE ud.user_id = s.id) AS depts
         FROM students s WHERE s.tenant_id = ? AND s.reg_id IN (${ph(chunk.length)})`, [actor.tenantId, ...chunk]);
    for (const p of found) people.set(p.regId, { ...p, isFaculty: !!p.isFaculty, isStudent: !!p.isStudent, depts: split(p.depts).map(Number) });
  }
  const inScope = (p) => !scope || p.depts.some((d) => scope.includes(d));
  const errors = [], pairs = [], seen = new Set();
  for (const r of clean) {
    const fail = (message) => errors.push({ row: r.row, facultyId: r.f, studentId: r.s, message });
    if (!r.f || !r.s) { fail('Both the faculty ID and the student ID are needed'); continue; }
    const f = people.get(r.f), s = people.get(r.s);
    if (!f) { fail(`Unknown faculty ID ${r.f}`); continue; }
    if (!s) { fail(`Unknown student ID ${r.s}`); continue; }
    if (!f.isFaculty) { fail(`${r.f} does not hold the Faculty role`); continue; }
    if (!f.active) { fail(`${r.f} is deactivated`); continue; }
    if (!s.isStudent) { fail(`${r.s} is not a student`); continue; }
    if (!inScope(f)) { fail(`${r.f} is outside your departments`); continue; }
    if (!inScope(s)) { fail(`${r.s} is outside your departments`); continue; }
    const key = `${f.id}:${s.id}`;
    if (seen.has(key)) { fail('Listed twice in this file'); continue; }
    seen.add(key); pairs.push([f.id, s.id]);
  }
  let created = 0;
  for (let i = 0; i < pairs.length; i += 500) {
    const chunk = pairs.slice(i, i + 500);
    const r = await db.query(`INSERT IGNORE INTO faculty_students (faculty_id, student_id, assigned_by) VALUES ${chunk.map(() => '(?,?,?)').join(',')}`, chunk.flatMap(([f, s]) => [f, s, actor.id]));
    created += r.affectedRows;
  }
  return { created, existing: pairs.length - created, errors };
}

// Type-ahead for the "type the students" box: students of the actor's departments with what was typed anywhere in their name, roll number, mobile, email or
// department (every typed word must be found). Names that start with it come first. Students already assigned to the chosen faculty member are flagged.
async function searchStudents(actor, q) {
  assertAssigner(actor);
  const text = String(q.q || '').trim().slice(0, 40);
  if (text.length < 1) return { students: [] };
  const scope = await scopeOf(actor);
  if (scope && !scope.length) return { students: [] };
  const esc = text.replace(/[\\%_]/g, (c) => `\\${c}`); // LIKE wildcards typed by the user are literal
  const p = [actor.tenantId];
  let w = "s.tenant_id = ? AND s.active = 1 AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'student')";
  if (scope) { w += ` AND EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = s.id AND ud.department_id IN (${ph(scope.length)}))`; p.push(...scope); }
  const m = search.matchAll(text, search.person('s')); // the typed words may be anywhere in the roll number, name, phone, email or department
  w += ` AND ${m.sql}`;
  p.push(...m.params);
  const fid = Number(q.facultyId) || 0;
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name, s.year, s.programme, s.batch, pr.phone, pr.email, ${DEPTS} AS depts,
            EXISTS (SELECT 1 FROM faculty_students fs WHERE fs.faculty_id = ? AND fs.student_id = s.id) AS assigned
       FROM students s JOIN student_profiles pr ON pr.student_id = s.id WHERE ${w}
      ORDER BY (s.name LIKE ?) DESC, s.name LIMIT 12`, [fid, ...p, `${esc}%`]);
  return { students: rows.map((r) => ({ id: r.id, regId: r.regId, name: r.name, year: r.year, phone: r.phone === '0000000000' ? '' : r.phone, email: r.email || '', programme: r.programme, batch: r.batch, depts: split(r.depts), assigned: !!r.assigned })) };
}

async function unassign(actor, facultyId, studentId) {
  assertAssigner(actor);
  const f = await facultyFor(actor, facultyId);
  const scope = await scopeOf(actor);
  if (scope && !(await User.departmentIds(studentId)).some((d) => scope.includes(d))) throw forbidden('That student is outside your departments', 'dept_out_of_scope');
  await db.query('DELETE FROM faculty_students WHERE faculty_id = ? AND student_id = ?', [f.id, studentId]);
  return { removed: true };
}

// ---- progress (Faculty; Admin may look at any faculty member) ---------------------------------------------------------------

const isFacultyView = (u) => u.role === 'faculty' || u.role === 'admin';

async function myStudents(user, q = {}) {
  if (!isFacultyView(user)) throw forbidden('Your current role cannot open this screen', 'role_not_allowed');
  const facultyId = user.role === 'admin' ? Number(q.facultyId) || 0 : user.id;
  if (!facultyId) return { students: [] };
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name, s.year, s.attendance, s.active, ${DEPTS} AS depts, ${MARKS} AS marks,
            (SELECT COUNT(*) FROM enrollments e WHERE e.student_id = s.id) AS courses,
            (SELECT COUNT(*) FROM enrollments e JOIN topics t ON t.course_id = e.course_id WHERE e.student_id = s.id) AS topicsTotal,
            (SELECT COUNT(*) FROM topic_progress tp JOIN enrollments e ON e.course_id = tp.course_id AND e.student_id = tp.student_id WHERE tp.student_id = s.id AND tp.done = 1) AS topicsDone,
            (SELECT MAX(d.day) FROM activity_days d WHERE d.student_id = s.id AND d.logins > 0) AS lastActive
       FROM faculty_students fs JOIN students s ON s.id = fs.student_id WHERE fs.faculty_id = ? ORDER BY s.reg_id LIMIT 2000`, [facultyId]);
  return { students: rows.map((r) => ({
    id: r.id, regId: r.regId, name: r.name, year: r.year, active: !!r.active, depts: split(r.depts), attendance: r.attendance == null ? null : Number(r.attendance), marks: r.marks == null ? null : Number(r.marks),
    courses: Number(r.courses), progress: pct(r.topicsDone, r.topicsTotal), topicsDone: Number(r.topicsDone), topicsTotal: Number(r.topicsTotal),
    lastActive: r.lastActive ? new Date(r.lastActive).toISOString().slice(0, 10) : null,
  })) };
}

// One student's progress, course by course. A faculty member may open students assigned to them (every course the student takes) and
// students enrolled in a course they own (only those courses).
async function studentProgress(user, studentId) {
  if (!isFacultyView(user)) throw forbidden('Your current role cannot open this screen', 'role_not_allowed');
  const s = await db.one(`SELECT s.id, s.reg_id AS regId, s.name, s.year, s.attendance, ${DEPTS} AS depts, ${MARKS} AS marks FROM students s WHERE s.id = ? AND s.tenant_id = ?`, [studentId, user.tenantId]);
  if (!s) throw notFound('Student not found');
  const admin = user.role === 'admin';
  const assigned = admin || !!(await db.one('SELECT 1 AS x FROM faculty_students WHERE faculty_id = ? AND student_id = ?', [user.id, studentId]));
  const rows = await db.query(
    `SELECT c.id, c.code, c.title, c.department, c.owner_id AS ownerId,
            (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id) AS total,
            (SELECT COUNT(*) FROM topic_progress tp WHERE tp.student_id = ? AND tp.course_id = c.id AND tp.done = 1) AS done,
            (SELECT ROUND(AVG(100 * a.score / NULLIF(a.total, 0)), 1) FROM test_attempts a JOIN tests t ON t.id = a.test_id WHERE a.student_id = ? AND t.course_id = c.id AND a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0) AS quizAvg,
            (SELECT MAX(tp.updated_at) FROM topic_progress tp WHERE tp.student_id = ? AND tp.course_id = c.id) AS last
       FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ? AND c.deleted_at IS NULL ORDER BY c.title`, [studentId, studentId, studentId, studentId]);
  const visible = assigned ? rows : rows.filter((r) => r.ownerId === user.id);
  if (!assigned && !visible.length) throw forbidden('That student is neither assigned to you nor enrolled in one of your courses', 'not_yours');
  return {
    student: { id: s.id, regId: s.regId, name: s.name, year: s.year, depts: split(s.depts), attendance: s.attendance == null ? null : Number(s.attendance), marks: s.marks == null ? null : Number(s.marks), assigned },
    courses: visible.map((r) => ({ id: r.id, code: r.code, title: r.title, department: r.department, mine: r.ownerId === user.id, done: Number(r.done), total: Number(r.total), progress: pct(r.done, r.total), quizAvg: r.quizAvg == null ? null : Number(r.quizAvg), last: r.last ? new Date(r.last).toISOString() : null })),
  };
}

// Everyone enrolled in one of the faculty member's courses, with their progress in that course.
async function scholars(user, courseId) {
  if (!isFacultyView(user)) throw forbidden('Your current role cannot open this screen', 'role_not_allowed');
  const c = await db.one('SELECT id, tenant_id AS tenantId, owner_id AS ownerId, code, title, published, (SELECT COUNT(*) FROM topics t WHERE t.course_id = courses.id) AS total FROM courses WHERE id = ? AND deleted_at IS NULL', [courseId]);
  if (!c || c.tenantId !== user.tenantId) throw notFound('Course not found');
  if (user.role !== 'admin' && c.ownerId !== user.id) throw forbidden('This subject is not assigned to you', 'not_owner');
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name, s.year, ${DEPTS} AS depts,
            (SELECT COUNT(*) FROM topic_progress tp WHERE tp.student_id = s.id AND tp.course_id = ? AND tp.done = 1) AS done,
            (SELECT ROUND(AVG(100 * a.score / NULLIF(a.total, 0)), 1) FROM test_attempts a JOIN tests t ON t.id = a.test_id WHERE a.student_id = s.id AND t.course_id = ? AND a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0) AS quizAvg,
            (SELECT MAX(tp.updated_at) FROM topic_progress tp WHERE tp.student_id = s.id AND tp.course_id = ?) AS last
       FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? ORDER BY s.reg_id LIMIT 5000`, [courseId, courseId, courseId, courseId]);
  const list = rows.map((r) => ({ id: r.id, regId: r.regId, name: r.name, year: r.year, depts: split(r.depts), done: Number(r.done), progress: pct(r.done, c.total), quizAvg: r.quizAvg == null ? null : Number(r.quizAvg), last: r.last ? new Date(r.last).toISOString() : null }));
  return {
    course: { id: c.id, code: c.code, title: c.title, published: !!c.published, topics: Number(c.total) },
    summary: { enrolled: list.length, avgProgress: list.length ? Math.round(list.reduce((a, r) => a + r.progress, 0) / list.length) : 0, completed: list.filter((r) => c.total && r.done >= c.total).length, notStarted: list.filter((r) => !r.done).length },
    scholars: list,
  };
}

module.exports = { facultyList, studentsOf, searchStudents, assign, unassign, myStudents, studentProgress, scholars };
