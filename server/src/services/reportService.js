const db = require('../config/db');
const { bad } = require('../utils/errors');

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ownerOf = (u) => (u.role === 'admin' ? null : u.id);
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

function range(q) {
  const from = q.from && DAY.test(q.from) ? q.from : daysAgo(30), to = q.to && DAY.test(q.to) ? q.to : today();
  if (from > to) throw bad('The start date is after the end date', 'validation');
  return { from, to };
}

// Reports return plain rows; the browser turns them into Excel / CSV / PDF (utils/exporter.js).
const DEPTS = '(SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = s.id)';

// A faculty member reports on students enrolled in their courses and students assigned to them; admin on everyone.
// Returns the WHERE fragment (people table aliased s) and its parameters, in order.
function peopleScope(user, q) {
  const w = ['s.tenant_id = ?', 's.deleted_at IS NULL'], p = [user.tenantId];
  if (ownerOf(user)) {
    w.push('(s.id IN (SELECT e.student_id FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.owner_id = ? AND c.deleted_at IS NULL) OR s.id IN (SELECT fs.student_id FROM faculty_students fs WHERE fs.faculty_id = ?))');
    p.push(user.id, user.id);
  }
  if (q.deptId) { w.push('EXISTS (SELECT 1 FROM user_departments udf WHERE udf.user_id = s.id AND udf.department_id = ?)'); p.push(Number(q.deptId) || 0); }
  return { sql: w.join(' AND '), p };
}

async function quizResults(user, q) {
  const p = [user.tenantId], w = ['a.submitted_at IS NOT NULL', 'a.counted = 1', 't.tenant_id = ?'];
  if (ownerOf(user)) { w.push('c.owner_id = ?'); p.push(user.id); }
  if (q.testId) { w.push('a.test_id = ?'); p.push(String(q.testId)); }
  if (q.deptId) { w.push('EXISTS (SELECT 1 FROM user_departments udf WHERE udf.user_id = s.id AND udf.department_id = ?)'); p.push(Number(q.deptId) || 0); }
  const rows = await db.query(
    `SELECT s.reg_id AS roll, s.name, ${DEPTS} AS dept, t.title AS quiz, a.score, a.total, ROUND(100 * a.score / NULLIF(a.total, 0), 1) AS percent, a.violations, a.reason,
            DATE_FORMAT(a.submitted_at, "%Y-%m-%d %H:%i") AS submitted
       FROM test_attempts a JOIN tests t ON t.id = a.test_id JOIN courses c ON c.id = t.course_id AND c.deleted_at IS NULL JOIN students s ON s.id = a.student_id
      WHERE ${w.join(' AND ')} ORDER BY t.title, s.reg_id LIMIT 5000`, p,
  );
  return { title: 'Quiz results', columns: ['Roll', 'Name', 'Department', 'Quiz', 'Score', 'Out of', '%', 'Violations', 'Submitted by', 'Submitted at'],
    rows: rows.map((r) => [r.roll, r.name, r.dept, r.quiz, r.score, r.total, r.percent, r.violations, r.reason, r.submitted]) };
}

async function activeHours(user, q) {
  const { from, to } = range(q);
  const sc = peopleScope(user, q);
  const rows = await db.query(
    `SELECT s.reg_id AS roll, s.name, ${DEPTS} AS dept, COALESCE(SUM(d.video_min), 0) AS minutes, COUNT(d.day) AS activeDays
       FROM students s LEFT JOIN activity_days d ON d.student_id = s.id AND d.day BETWEEN ? AND ? AND d.logins > 0
      WHERE ${sc.sql} AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = s.id AND ur.role = 'student')
      GROUP BY s.id ORDER BY s.reg_id LIMIT 5000`, [from, to, ...sc.p]);
  return { title: `Student active hours (${from} to ${to})`, columns: ['Roll', 'Name', 'Department', 'Active hours', 'Active days'],
    rows: rows.map((r) => [r.roll, r.name, r.dept, Math.round((Number(r.minutes) / 60) * 10) / 10, Number(r.activeDays)]) };
}

// Attendance is automatic: a student is present on a day when they stayed signed in (app visible) for the admin-set minutes.
async function attendanceReport(user, q) {
  const { from, to } = range(q);
  const sc = peopleScope(user, q);
  const total = Number((await db.one('SELECT COUNT(*) AS n FROM college_days WHERE tenant_id = ? AND day BETWEEN ? AND ?', [user.tenantId, from, to])).n);
  const rows = await db.query(
    `SELECT s.reg_id AS roll, s.name, ${DEPTS} AS dept, COALESCE(SUM(a.present), 0) AS present, COALESCE(ROUND(SUM(a.online_sec) / 3600, 1), 0) AS hours
       FROM students s LEFT JOIN activity_days a ON a.student_id = s.id AND a.day BETWEEN ? AND ?
      WHERE ${sc.sql} AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = s.id AND ur.role = 'student')
      GROUP BY s.id ORDER BY s.reg_id LIMIT 5000`, [from, to, ...sc.p]);
  return { title: `Attendance by login presence (${from} to ${to})`, columns: ['Roll', 'Name', 'Department', 'College days', 'Days present', 'Days absent', 'Attendance %', 'Hours online'],
    rows: rows.map((r) => [r.roll, r.name, r.dept, total, Number(r.present), Math.max(0, total - Number(r.present)), total ? Math.round((Number(r.present) / total) * 1000) / 10 : 0, Number(r.hours)]) };
}

module.exports = { quizResults, activeHours, attendanceReport };
