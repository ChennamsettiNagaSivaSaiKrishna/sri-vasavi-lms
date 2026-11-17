const db = require('../config/db');
const cache = require('../config/cache');
const User = require('../models/User');
const uiService = require('./uiService');
const { VIEW } = require('./analyticsService');
const { forbidden } = require('../utils/errors');

const ph = (n) => Array(n).fill('?').join(',');
const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PASS_PCT = 40;

// The numbers behind the statistics widgets (pie charts, bar charts, summary cards and tables built in the UI Builder).
// Every dataset is a flat list of { dept, label, value } rows, so a filter on the page ("Department") can narrow any of them in the browser and the
// widget regroups what is left. Scope is the same as the analytics screen: the whole college, or an HOD's own departments.
async function compute(tenantId, scope) {
  const depts = await db.query(`SELECT d.id, d.code, d.name FROM departments d WHERE d.tenant_id = ?${scope ? ` AND d.id IN (${ph(scope.length)})` : ''} ORDER BY d.code`, [tenantId, ...(scope || [])]);
  if (!depts.length) return { departments: [], sets: {} };
  const ids = depts.map((d) => d.id), IN = ph(ids.length);
  const labels = await uiService.roleLabels(tenantId);
  // a person's department(s): the dimension every dataset is cut by
  const who = (col) => `JOIN user_departments ud ON ud.user_id = ${col} JOIN departments d ON d.id = ud.department_id AND d.id IN (${IN})`;
  const rows = async (sql, params = []) => (await db.query(sql, [...params, ...ids])).map((r) => ({ dept: r.dept, label: String(r.label), value: Number(r.value) }));

  const active = 'JOIN students s ON s.id = ud.user_id AND s.active = 1';
  const [studentsByDept, facultyByDept, roleRows, enrolmentsByDept, quizBands, quizOutcome, completion, attendanceBands, logins, certs, topCourses, proctor, videoHours] = await Promise.all([
    rows(`SELECT d.code AS dept, d.code AS label, COUNT(*) AS value FROM departments d JOIN user_departments ud ON ud.department_id = d.id JOIN user_roles r ON r.user_id = ud.user_id AND r.role = 'student' ${active} WHERE d.id IN (${IN}) GROUP BY d.code`),
    rows(`SELECT d.code AS dept, d.code AS label, COUNT(*) AS value FROM departments d JOIN user_departments ud ON ud.department_id = d.id JOIN user_roles r ON r.user_id = ud.user_id AND r.role = 'faculty' ${active} WHERE d.id IN (${IN}) GROUP BY d.code`),
    rows(`SELECT d.code AS dept, r.role AS label, COUNT(*) AS value FROM departments d JOIN user_departments ud ON ud.department_id = d.id JOIN user_roles r ON r.user_id = ud.user_id ${active} WHERE d.id IN (${IN}) GROUP BY d.code, r.role`),
    rows(`SELECT d.code AS dept, d.code AS label, COUNT(*) AS value FROM enrollments e ${who('e.student_id')} GROUP BY d.code`),
    rows(`SELECT d.code AS dept, CASE WHEN 100 * a.score / a.total < 40 THEN '0-39%' WHEN 100 * a.score / a.total < 60 THEN '40-59%' WHEN 100 * a.score / a.total < 80 THEN '60-79%' ELSE '80-100%' END AS label, COUNT(*) AS value
            FROM test_attempts a ${who('a.student_id')} WHERE a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0 GROUP BY d.code, label`),
    rows(`SELECT d.code AS dept, IF(100 * a.score / a.total >= ${PASS_PCT}, 'Passed', 'Failed') AS label, COUNT(*) AS value
            FROM test_attempts a ${who('a.student_id')} WHERE a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0 GROUP BY d.code, label`),
    rows(`SELECT d.code AS dept, IF(x.done >= x.total, 'Completed', IF(x.done > 0, 'In progress', 'Not started')) AS label, COUNT(*) AS value
            FROM (SELECT e.student_id, ct.n AS total, COALESCE(pd.n, 0) AS done FROM enrollments e
                    JOIN (SELECT course_id, COUNT(*) AS n FROM topics GROUP BY course_id) ct ON ct.course_id = e.course_id
                    LEFT JOIN (SELECT student_id, course_id, COUNT(*) AS n FROM topic_progress WHERE done = 1 GROUP BY student_id, course_id) pd ON pd.student_id = e.student_id AND pd.course_id = e.course_id) x
            ${who('x.student_id')} GROUP BY d.code, label`),
    rows(`SELECT d.code AS dept, CASE WHEN s.attendance < 60 THEN 'Below 60%' WHEN s.attendance < 75 THEN '60-74%' WHEN s.attendance < 90 THEN '75-89%' ELSE '90% and above' END AS label, COUNT(*) AS value
            FROM departments d JOIN user_departments ud ON ud.department_id = d.id JOIN user_roles r ON r.user_id = ud.user_id AND r.role = 'student' ${active} WHERE d.id IN (${IN}) AND s.attendance IS NOT NULL GROUP BY d.code, label`),
    rows(`SELECT d.code AS dept, WEEKDAY(a.day) AS label, COUNT(*) AS value FROM activity_days a ${who('a.student_id')} WHERE a.day >= CURDATE() - INTERVAL 28 DAY AND a.logins > 0 GROUP BY d.code, WEEKDAY(a.day)`),
    rows(`SELECT d.code AS dept, DATE_FORMAT(c.issued_on, '%Y-%m') AS label, COUNT(*) AS value FROM certificates c ${who('c.student_id')} WHERE c.issued_on >= CURDATE() - INTERVAL 6 MONTH GROUP BY d.code, label`),
    rows(`SELECT d.code AS dept, c.title AS label, COUNT(*) AS value FROM enrollments e JOIN courses c ON c.id = e.course_id AND c.deleted_at IS NULL JOIN departments d ON d.id = c.department_id AND d.id IN (${IN}) WHERE c.tenant_id = ${Number(tenantId)} GROUP BY c.id, d.code, c.title ORDER BY value DESC LIMIT 12`),
    rows(`SELECT d.code AS dept, ev.kind AS label, COUNT(*) AS value FROM proctor_events ev JOIN test_attempts a ON a.id = ev.attempt_id ${who('a.student_id')} GROUP BY d.code, ev.kind`),
    rows(`SELECT d.code AS dept, d.code AS label, ROUND(COALESCE(SUM(a.active_sec), 0) / 3600, 1) AS value FROM activity_days a ${who('a.student_id')} GROUP BY d.code`),
  ]);
  const roleSplit = roleRows.map((r) => ({ ...r, label: labels[r.label] || r.label }));
  const loginsByWeekday = logins.map((r) => ({ ...r, label: WEEKDAY[Number(r.label)] || r.label }));
  return {
    departments: depts.map((d) => ({ code: d.code, name: d.name })),
    sets: { studentsByDept, facultyByDept, roleSplit, enrolmentsByDept, quizBands, quizOutcome, completion, attendanceBands, loginsByWeekday, certificatesByMonth: certs, topCourses, proctorEvents: proctor, videoHours },
  };
}

async function overview(user) {
  if (!VIEW.includes(user.role)) throw forbidden('Your current role cannot view statistics');
  const scope = user.role === 'hod' ? await User.departmentIds(user.id) : null;
  return cache.wrap(`stats:${user.tenantId}:${scope ? scope.join('-') : 'all'}`, 60, () => compute(user.tenantId, scope));
}

module.exports = { overview };
