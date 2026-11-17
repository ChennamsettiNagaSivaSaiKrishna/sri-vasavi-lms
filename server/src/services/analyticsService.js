const db = require('../config/db');
const cache = require('../config/cache');
const User = require('../models/User');
const { forbidden } = require('../utils/errors');

const VIEW = ['management', 'principal', 'hod', 'admin'];
const ph = (n) => Array(n).fill('?').join(',');

// College-wide for Management / Principal / Admin; an HOD sees only the departments they head.
async function scopeOf(user) {
  if (!VIEW.includes(user.role)) throw forbidden('Your current role cannot view analytics');
  return user.role === 'hod' ? User.departmentIds(user.id) : null;
}

async function compute(tenantId, scope) {
  const inScope = scope ? ` AND d.id IN (${ph(scope.length)})` : '';
  const sp = scope || [];
  const depts = await db.query(`SELECT d.id, d.code, d.name FROM departments d WHERE d.tenant_id = ?${inScope} ORDER BY d.code`, [tenantId, ...sp]);
  if (!depts.length) return { kpis: {}, departments: [], trend: [], days: [] };
  const ids = depts.map((d) => d.id), IN = ph(ids.length);

  const byDept = async (sql, params = []) => new Map((await db.query(sql, [...params, ...ids])).map((r) => [r.dept, r]));
  const studentJoin = `JOIN user_roles r ON r.user_id = ud.user_id AND r.role = 'student' JOIN students s ON s.id = ud.user_id AND s.active = 1`;

  const [students, faculty, today, marks, done, possible] = await Promise.all([
    byDept(`SELECT ud.department_id AS dept, COUNT(*) AS n, ROUND(AVG(s.attendance), 1) AS att FROM user_departments ud ${studentJoin} WHERE ud.department_id IN (${IN}) GROUP BY ud.department_id`),
    byDept(`SELECT ud.department_id AS dept, COUNT(*) AS n FROM user_departments ud JOIN user_roles r ON r.user_id = ud.user_id AND r.role = 'faculty' JOIN students s ON s.id = ud.user_id AND s.active = 1 WHERE ud.department_id IN (${IN}) GROUP BY ud.department_id`),
    byDept(`SELECT ud.department_id AS dept, COUNT(*) AS logged, COALESCE(SUM(a.present), 0) AS present FROM user_departments ud ${studentJoin} JOIN activity_days a ON a.student_id = ud.user_id AND a.day = CURDATE() AND a.logins > 0 WHERE ud.department_id IN (${IN}) GROUP BY ud.department_id`),
    byDept(`SELECT ud.department_id AS dept, ROUND(AVG(100 * t.score / NULLIF(t.total, 0)), 1) AS pct, COUNT(*) AS n FROM user_departments ud ${studentJoin} JOIN test_attempts t ON t.student_id = ud.user_id AND t.submitted_at IS NOT NULL AND t.counted = 1 AND t.total > 0 WHERE ud.department_id IN (${IN}) GROUP BY ud.department_id`),
    byDept(`SELECT ud.department_id AS dept, COUNT(*) AS n FROM user_departments ud ${studentJoin} JOIN topic_progress tp ON tp.student_id = ud.user_id AND tp.done = 1 WHERE ud.department_id IN (${IN}) GROUP BY ud.department_id`),
    byDept(`SELECT ud.department_id AS dept, COALESCE(SUM(tc.n), 0) AS n FROM user_departments ud ${studentJoin} JOIN enrollments e ON e.student_id = ud.user_id JOIN (SELECT course_id, COUNT(*) AS n FROM topics GROUP BY course_id) tc ON tc.course_id = e.course_id WHERE ud.department_id IN (${IN}) GROUP BY ud.department_id`),
  ]);

  const departments = depts.map((d) => {
    const st = students.get(d.id), tg = today.get(d.id), pos = Number(possible.get(d.id)?.n || 0);
    return {
      id: d.id, code: d.code, name: d.name, students: Number(st?.n || 0), faculty: Number(faculty.get(d.id)?.n || 0),
      loggedToday: Number(tg?.logged || 0), presentToday: Number(tg?.present || 0), avgAttendance: st?.att == null ? null : Number(st.att),
      avgMarks: marks.get(d.id)?.pct == null ? null : Number(marks.get(d.id).pct), quizzes: Number(marks.get(d.id)?.n || 0),
      progress: pos ? Math.round((Number(done.get(d.id)?.n || 0) / pos) * 1000) / 10 : 0,
    };
  });

  const trend = await db.query(
    `SELECT DATE_FORMAT(a.day, "%Y-%m-%d") AS day, ud.department_id AS dept, COUNT(*) AS n FROM user_departments ud ${studentJoin}
       JOIN activity_days a ON a.student_id = ud.user_id AND a.day > CURDATE() - INTERVAL 14 DAY AND a.logins > 0
      WHERE ud.department_id IN (${IN}) GROUP BY a.day, ud.department_id ORDER BY a.day`, ids);

  const sum = (k) => departments.reduce((a, d) => a + d[k], 0);
  const wavg = (k, w) => { const tot = departments.reduce((a, d) => a + (d[k] == null ? 0 : d[w]), 0); return tot ? Math.round((departments.reduce((a, d) => a + (d[k] == null ? 0 : d[k] * d[w]), 0) / tot) * 10) / 10 : null; };
  const days = [...new Set(trend.map((t) => t.day))];
  return {
    kpis: { students: sum('students'), faculty: sum('faculty'), loggedToday: sum('loggedToday'), presentToday: sum('presentToday'), avgAttendance: wavg('avgAttendance', 'students'), avgMarks: wavg('avgMarks', 'quizzes'),
      progress: (() => { const w = departments.filter((d) => d.students); return w.length ? Math.round((w.reduce((a, d) => a + d.progress * d.students, 0) / w.reduce((a, d) => a + d.students, 0)) * 10) / 10 : 0; })() },
    departments, days, trend: trend.map((t) => ({ day: t.day, dept: t.dept, n: Number(t.n) })),
  };
}

async function overview(user) {
  const scope = await scopeOf(user);
  const key = `analytics:${user.tenantId}:${scope ? scope.join('-') : 'all'}`;
  return cache.wrap(key, 60, () => compute(user.tenantId, scope));
}

module.exports = { overview, VIEW };
