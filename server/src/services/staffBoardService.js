const db = require('../config/db');
const cache = require('../config/cache');
const User = require('../models/User');
const { forbidden, bad } = require('../utils/errors');

// The staff leaderboard: real names (anonymous mode only hides a student from other students), ranked by the measure the viewer picks.
//   faculty                        -> the students enrolled in a subject they teach; all figures are about those subjects only; no department comparison
//   hod                            -> the students of their own departments, plus a comparison of those departments
//   admin / principal / management -> every student and every department
// One query gets every figure for the whole scope (cached 60 s); ranking, filtering and paging then happen in memory.
const ROLES = ['faculty', 'hod', 'admin', 'principal', 'management'];
const MEASURES = {
  xp:         { label: 'XP',              unit: 'XP' },
  quiz:       { label: 'Quiz average',    unit: '%' },
  attendance: { label: 'Attendance',      unit: '%' },
  progress:   { label: 'Course progress', unit: '%' },
  videos:     { label: 'Videos watched',  unit: 'videos' },
  streak:     { label: 'Best streak',     unit: 'days' },
  badges:     { label: 'Badges earned',   unit: 'badges' },
};
const WEIGHTS = { xp: 0.30, quiz: 0.25, attendance: 0.20, progress: 0.15, participation: 0.10 };
const MAX_ROWS = 6000;
const ph = (n) => Array(n).fill('?').join(',');
const pct = (done, total) => (total ? Math.round((Number(done) / Number(total)) * 100) : 0);
const avg = (list) => { const v = list.filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

// Every figure of every student in scope. `courses` (array or null) limits the subject-based figures; `deptScope` (array or null) limits the students.
async function load(tenantId, deptScope, courses, year) {
  const p = [];
  const inCourses = (col) => { if (!courses) return ''; p.push(...courses); return ` AND ${col} IN (${ph(courses.length)})`; };
  const quiz = courses
    ? `(SELECT ROUND(AVG(100 * a.score / NULLIF(a.total, 0)), 1) FROM test_attempts a JOIN tests t ON t.id = a.test_id WHERE a.student_id = s.id AND a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0${inCourses('t.course_id')})`
    : '(SELECT ROUND(AVG(100 * a.score / NULLIF(a.total, 0)), 1) FROM test_attempts a WHERE a.student_id = s.id AND a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0)';
  const total = `(SELECT COUNT(*) FROM enrollments e JOIN topics t ON t.course_id = e.course_id WHERE e.student_id = s.id${inCourses('e.course_id')})`;
  const done = `(SELECT COUNT(*) FROM topic_progress tp JOIN enrollments e ON e.course_id = tp.course_id AND e.student_id = tp.student_id WHERE tp.student_id = s.id AND tp.done = 1${inCourses('tp.course_id')})`;
  const videos = `(SELECT COUNT(*) FROM item_progress ip JOIN topic_items ti ON ti.id = ip.item_id WHERE ip.student_id = s.id AND ip.done = 1 AND ti.kind = 'video'${inCourses('ip.course_id')})`;
  let w = 'x.tenant_id = ? AND s.deleted_at IS NULL AND s.active = 1';
  const wp = [tenantId];
  if (deptScope) { w += ` AND x.department_id IN (${ph(deptScope.length)})`; wp.push(...deptScope); }
  if (year) { w += ' AND s.year = ?'; wp.push(year); }
  if (courses) { w += ` AND EXISTS (SELECT 1 FROM enrollments en WHERE en.student_id = s.id AND en.course_id IN (${ph(courses.length)}))`; wp.push(...courses); }
  const rows = await db.query(
    `SELECT s.id, s.reg_id AS regId, s.name, s.year, x.department_id AS deptId, d.code AS dept, x.xp, x.best_streak AS streak, s.attendance,
            ${quiz} AS quiz, ${total} AS topicsTotal, ${done} AS topicsDone, ${videos} AS videos,
            (SELECT COUNT(*) FROM student_badges sb WHERE sb.student_id = s.id) AS badges,
            EXISTS (SELECT 1 FROM activity_days ad WHERE ad.student_id = s.id AND ad.logins > 0 AND ad.day >= CURDATE() - INTERVAL 6 DAY) AS active7
       FROM student_xp x JOIN students s ON s.id = x.student_id JOIN departments d ON d.id = x.department_id
      WHERE ${w} ORDER BY s.reg_id LIMIT ${MAX_ROWS}`, [...p, ...wp]);
  return rows.map((r) => ({
    id: r.id, regId: r.regId, name: r.name, year: r.year, deptId: r.deptId, dept: r.dept,
    xp: Number(r.xp), quiz: r.quiz == null ? null : Number(r.quiz), attendance: r.attendance == null ? null : Number(r.attendance),
    progress: Number(r.topicsTotal) ? pct(r.topicsDone, r.topicsTotal) : null, videos: Number(r.videos), streak: Number(r.streak), badges: Number(r.badges), active: !!r.active7,
  }));
}

// Department against department. Averages are per student (so a big department does not win by size); participation is the share active in the last 7 days.
function compare(rows) {
  const by = new Map();
  for (const r of rows) { if (!by.has(r.deptId)) by.set(r.deptId, { id: r.deptId, code: r.dept, rows: [] }); by.get(r.deptId).rows.push(r); }
  const list = [...by.values()].map((d) => ({
    id: d.id, code: d.code, students: d.rows.length,
    xp: Math.round(avg(d.rows.map((r) => r.xp)) || 0), quiz: round1(avg(d.rows.map((r) => r.quiz))), attendance: round1(avg(d.rows.map((r) => r.attendance))),
    progress: round1(avg(d.rows.map((r) => r.progress))), participation: Math.round((100 * d.rows.filter((r) => r.active).length) / d.rows.length),
  }));
  const topXp = Math.max(1, ...list.map((d) => d.xp));
  for (const d of list) {
    d.score = Math.round(WEIGHTS.xp * (100 * d.xp / topXp) + WEIGHTS.quiz * (d.quiz || 0) + WEIGHTS.attendance * (d.attendance || 0) + WEIGHTS.progress * (d.progress || 0) + WEIGHTS.participation * d.participation);
  }
  return list;
}

const intOrNull = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

async function staffBoard(user, q = {}) {
  if (!ROLES.includes(user.role)) throw forbidden('The staff leaderboard is for faculty, HOD, admin, principal and management', 'role_not_allowed');
  const by = MEASURES[q.by] ? q.by : 'xp';
  const show = ['top', 'attention'].includes(q.show) ? q.show : 'all';
  const limit = Math.max(1, Math.min(100, Number(q.limit) || 50)), offset = Math.max(0, Number(q.offset) || 0);
  const year = intOrNull(q.year), deptId = intOrNull(q.dept), courseId = q.course ? String(q.course).slice(0, 16) : '';

  // who the viewer may see
  const scopeDepts = user.role === 'hod' ? await User.departmentIds(user.id) : null;   // null = every department
  const allDepts = (await User.departments(user.tenantId)).filter((d) => !scopeDepts || scopeDepts.includes(d.id));
  let subjects;
  if (user.role === 'faculty') subjects = await db.query('SELECT id, code, title FROM courses WHERE tenant_id = ? AND owner_id = ? AND deleted_at IS NULL ORDER BY title', [user.tenantId, user.id]);
  else subjects = await db.query('SELECT id, code, title FROM courses WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY title', [user.tenantId]);
  const meta = { role: user.role, deptOptions: allDepts.map((d) => ({ id: d.id, code: d.code, name: d.name })), courses: subjects, measures: Object.entries(MEASURES).map(([key, m]) => ({ key, ...m })), weights: WEIGHTS };
  if (courseId && !subjects.some((c) => c.id === courseId)) throw bad('That subject is not in your list', 'validation');
  if (deptId && !allDepts.some((d) => d.id === deptId)) throw bad('That department is not in your list', 'validation');
  if (scopeDepts && !scopeDepts.length) return { ...meta, years: [], total: 0, offset, rows: [], departments: [] };

  // faculty: only their own subjects; everyone else: the subject they picked, if any
  const courses = courseId ? [courseId] : user.role === 'faculty' ? subjects.map((c) => c.id) : null;
  if (courses && !courses.length) return { ...meta, years: [], total: 0, offset, rows: [], departments: [] };

  const key = `staffboard:${user.tenantId}:${scopeDepts ? scopeDepts.join('-') : 'all'}:${courses ? courses.join('-') : 'all'}:${year || 0}`;
  const base = await cache.wrap(key, 60, () => load(user.tenantId, scopeDepts, courses, year));
  const years = [...new Set(base.map((r) => r.year).filter(Boolean))].sort((a, b) => a - b);
  const departments = user.role === 'faculty' ? [] : compare(base);   // the comparison ignores the department filter, as it is the thing being compared
  const pool = deptId ? base.filter((r) => r.deptId === deptId) : base;

  // rank: the measure's value, best first; students without a value (no quiz taken, no attendance yet) are listed last and unranked
  const val = (r) => (by === 'xp' ? r.xp : by === 'quiz' ? r.quiz : by === 'attendance' ? r.attendance : by === 'progress' ? r.progress : by === 'videos' ? r.videos : by === 'streak' ? r.streak : r.badges);
  const ranked = pool.filter((r) => val(r) != null).sort((a, b) => val(b) - val(a) || a.regId.localeCompare(b.regId));
  const unranked = pool.filter((r) => val(r) == null).sort((a, b) => a.regId.localeCompare(b.regId));
  let rank = 0;
  const withRank = ranked.map((r, i) => { if (i === 0 || val(r) !== val(ranked[i - 1])) rank = i + 1; return { ...r, rank }; });
  let list = [...withRank, ...unranked.map((r) => ({ ...r, rank: null }))];
  if (show === 'top') list = withRank.slice(0, 10);
  else if (show === 'attention') list = withRank.slice(-10).reverse();   // the lowest ten, worst first
  const page = list.slice(offset, offset + limit).map((r) => ({ rank: r.rank, id: r.id, regId: r.regId, name: r.name, year: r.year, dept: r.dept, value: val(r), xp: r.xp, quiz: r.quiz, attendance: r.attendance, progress: r.progress, videos: r.videos, streak: r.streak, badges: r.badges, active: r.active }));
  return { ...meta, years, by, show, total: list.length, offset, rows: page, departments };
}

module.exports = { staffBoard, MEASURES };
