const db = require('../config/db');
const cache = require('../config/cache');
const User = require('../models/User');
const Setting = require('../models/Setting');
const { bad, forbidden } = require('../utils/errors');

// Analytics for the leadership roles. An HOD sees the departments they head; Management, Principal and Admin see the whole college.
// Every number honours the filters (department, subject, year of study, period), so the charts on screen and the downloads always agree.
const VIEW = ['hod', 'principal', 'management', 'admin'];
const ph = (n) => Array(n).fill('?').join(',');
const num = (v) => Number(v || 0);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const HEAVY = 6000; // above this many students the per-student lists are skipped (the charts are aggregated in SQL and stay cheap)

async function scopeOf(user) {
  if (!VIEW.includes(user.role)) throw forbidden('Your current role cannot view analytics', 'role_not_allowed');
  return user.role === 'hod' ? User.departmentIds(user.id) : null;
}

async function resolveFilters(user, q) {
  const scope = await scopeOf(user);
  const depts = await User.departments(user.tenantId);
  const allowed = depts.filter((d) => !scope || scope.includes(d.id));
  let deptId = q.deptId ? Number(q.deptId) : null;
  if (deptId && !allowed.some((d) => d.id === deptId)) throw forbidden('That department is outside your scope', 'dept_out_of_scope');
  const deptIds = deptId ? [deptId] : scope; // null = every department
  if (deptIds && !deptIds.length) throw bad('You are not attached to any department yet', 'validation');
  const year = q.year ? Number(q.year) : null;
  if (year && !(year >= 1 && year <= 4)) throw bad('Year must be 1-4', 'validation');
  const days = [7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 30;
  let courseId = null;
  if (q.courseId) {
    const c = await db.one('SELECT id FROM courses WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL', [String(q.courseId), user.tenantId]);
    if (!c) throw bad('Unknown subject', 'validation');
    courseId = c.id;
  }
  return { scope, depts: allowed, deptId, deptIds, year, days, courseId };
}

// The students the numbers are about: active students of the chosen departments (and year).
function population(user, f) {
  const w = ['s.tenant_id = ?', 's.active = 1', "EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'student')"], p = [user.tenantId];
  if (f.deptIds) { w.push(`EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = s.id AND ud.department_id IN (${ph(f.deptIds.length)}))`); p.push(...f.deptIds); }
  if (f.year) { w.push('s.year = ?'); p.push(f.year); }
  return { sql: `SELECT s.id, s.reg_id, s.name, s.attendance, s.year FROM students s WHERE ${w.join(' AND ')}`, p };
}

const DEPT_CODES = '(SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = p.id)';

async function compute(user, f) {
  const pop = population(user, f);
  const th = (await Setting.all(user.tenantId)).attendance_threshold_pct;
  const cf = f.courseId ? ' WHERE e.course_id = ?' : '', cp = f.courseId ? [f.courseId] : [];
  const deptIn = f.deptIds ? ` AND ud.department_id IN (${ph(f.deptIds.length)})` : '', dp = f.deptIds || [];
  const courseDept = f.deptIds ? ` AND c.department_id IN (${ph(f.deptIds.length)})` : '';

  const [att, byGroup, perCourse, quiz, logins, enrols, facultyCount, subjects, workload, owned] = await Promise.all([
    db.one(`SELECT COUNT(*) AS n, ROUND(AVG(p.attendance), 1) AS avg, COALESCE(SUM(p.attendance < ?), 0) AS risk, COALESCE(SUM(p.attendance >= ? AND p.attendance < 90), 0) AS mid, COALESCE(SUM(p.attendance >= 90), 0) AS high FROM (${pop.sql}) p`, [th, th, ...pop.p]),
    f.deptIds && f.deptIds.length === 1
      ? db.query(`SELECT CONCAT('Year ', p.year) AS label, COUNT(*) AS n FROM (${pop.sql}) p WHERE p.year IS NOT NULL GROUP BY p.year ORDER BY p.year`, pop.p)
      : db.query(`SELECT d.code AS label, COUNT(*) AS n FROM (${pop.sql}) p JOIN user_departments ud ON ud.user_id = p.id${deptIn} JOIN departments d ON d.id = ud.department_id GROUP BY d.id ORDER BY n DESC`, [...pop.p, ...dp]),
    // one row per subject the population is enrolled in, with progress totals taken from topic_progress
    db.query(
      `SELECT x.cid, COUNT(*) AS enrolled, SUM(x.done) AS doneTopics, SUM(x.total) AS totalTopics,
              SUM(x.total > 0 AND x.done = 0) AS notStarted, SUM(x.total > 0 AND x.done > 0 AND x.done < x.total) AS inProgress, SUM(x.total > 0 AND x.done >= x.total) AS completed
         FROM (SELECT e.course_id AS cid,
                      (SELECT COUNT(*) FROM topic_progress tp WHERE tp.student_id = e.student_id AND tp.course_id = e.course_id AND tp.done = 1) AS done,
                      (SELECT COUNT(*) FROM topics t WHERE t.course_id = e.course_id) AS total
                 FROM enrollments e JOIN (${pop.sql}) p ON p.id = e.student_id${cf}) x GROUP BY x.cid`, [...pop.p, ...cp]),
    db.one(
      `SELECT COUNT(*) AS n, COALESCE(SUM(q.pct < 40), 0) AS low, COALESCE(SUM(q.pct >= 40 AND q.pct < 60), 0) AS fair, COALESCE(SUM(q.pct >= 60 AND q.pct < 80), 0) AS good, COALESCE(SUM(q.pct >= 80), 0) AS top, ROUND(AVG(q.pct), 1) AS avg
         FROM (SELECT p.id, AVG(100 * a.score / NULLIF(a.total, 0)) AS pct FROM (${pop.sql}) p JOIN test_attempts a ON a.student_id = p.id AND a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0
                ${f.courseId ? 'JOIN tests tt ON tt.id = a.test_id AND tt.course_id = ?' : ''} GROUP BY p.id) q`, [...pop.p, ...cp]),
    db.query(`SELECT DATE_FORMAT(a.day, '%Y-%m-%d') AS day, COUNT(DISTINCT a.student_id) AS n FROM activity_days a JOIN (${pop.sql}) p ON p.id = a.student_id WHERE a.day > CURDATE() - INTERVAL ? DAY AND a.logins > 0 GROUP BY a.day ORDER BY a.day`, [...pop.p, f.days]),
    db.query(`SELECT DATE_FORMAT(e.enrolled_at, '%Y-%m-%d') AS day, COUNT(*) AS n FROM enrollments e JOIN (${pop.sql}) p ON p.id = e.student_id WHERE e.enrolled_at > NOW() - INTERVAL ? DAY${f.courseId ? ' AND e.course_id = ?' : ''} GROUP BY DATE(e.enrolled_at) ORDER BY day`, [...pop.p, f.days, ...cp]),
    db.one(`SELECT COUNT(*) AS n FROM students s WHERE s.tenant_id = ? AND s.active = 1 AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'faculty')${f.deptIds ? ` AND EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = s.id AND ud.department_id IN (${ph(f.deptIds.length)}))` : ''}`, [user.tenantId, ...dp]),
    // the department's own subjects: who teaches them and how many students (of any department) are in them
    db.query(
      `SELECT c.id, c.code, c.title, d.code AS dept, c.published, f2.name AS faculty, f2.reg_id AS facultyReg,
              (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id) AS topics, (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS enrolledAll
         FROM courses c LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN students f2 ON f2.id = c.owner_id WHERE c.tenant_id = ? AND c.deleted_at IS NULL${courseDept}${f.courseId ? ' AND c.id = ?' : ''} ORDER BY d.code, c.title`,
      [user.tenantId, ...dp, ...cp]),
    // faculty workload: subjects they own, students assigned to them, scholars in their subjects and how far those scholars have got
    db.query(
      `SELECT f2.id, f2.reg_id AS regId, f2.name,
              (SELECT COUNT(*) FROM courses c WHERE c.owner_id = f2.id AND c.deleted_at IS NULL) AS subjects,
              (SELECT COUNT(*) FROM faculty_students fs WHERE fs.faculty_id = f2.id) AS assigned
         FROM students f2 WHERE f2.tenant_id = ? AND f2.active = 1 AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = f2.id AND r.role = 'faculty')
          ${f.deptIds ? `AND EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = f2.id AND ud.department_id IN (${ph(f.deptIds.length)}))` : ''} ORDER BY f2.name LIMIT 500`, [user.tenantId, ...dp]),
    db.query(
      `SELECT c.owner_id AS owner, COUNT(*) AS scholars, SUM(x.done) AS doneTopics, SUM(x.total) AS totalTopics
         FROM (SELECT e.course_id AS cid, (SELECT COUNT(*) FROM topic_progress tp WHERE tp.student_id = e.student_id AND tp.course_id = e.course_id AND tp.done = 1) AS done,
                      (SELECT COUNT(*) FROM topics t WHERE t.course_id = e.course_id) AS total FROM enrollments e) x JOIN courses c ON c.id = x.cid WHERE c.owner_id IS NOT NULL AND c.tenant_id = ? AND c.deleted_at IS NULL GROUP BY c.owner_id`, [user.tenantId]),
  ]);

  const courseInfo = new Map(subjects.map((s) => [s.id, s]));
  const missing = perCourse.map((r) => r.cid).filter((id) => !courseInfo.has(id));
  const extra = missing.length ? await db.query(`SELECT c.id, c.code, c.title, d.code AS dept FROM courses c LEFT JOIN departments d ON d.id = c.department_id WHERE c.id IN (${ph(missing.length)})`, missing) : [];
  const nameOf = new Map([...subjects, ...extra].map((s) => [s.id, s]));

  const bySubject = perCourse.map((r) => ({ id: r.cid, code: nameOf.get(r.cid)?.code, title: nameOf.get(r.cid)?.title, dept: nameOf.get(r.cid)?.dept, enrolled: num(r.enrolled), progress: pct(num(r.doneTopics), num(r.totalTopics)), completed: num(r.completed), inProgress: num(r.inProgress), notStarted: num(r.notStarted) }))
    .sort((a, b) => b.enrolled - a.enrolled);
  const sum = (k) => bySubject.reduce((a, r) => a + r[k], 0);
  const doneAll = perCourse.reduce((a, r) => a + num(r.doneTopics), 0), totalAll = perCourse.reduce((a, r) => a + num(r.totalTopics), 0);
  const students = num(att.n);
  const ownMap = new Map(owned.map((o) => [o.owner, o]));

  // students who need attention / who lead: only for populations small enough to rank cheaply
  let attention = [], leaders = [], truncated = false;
  if (students && students <= HEAVY) {
    const rows = await db.query(
      `SELECT p.id, p.reg_id AS regId, p.name, p.year, p.attendance, ${DEPT_CODES} AS dept,
              (SELECT COUNT(*) FROM enrollments e WHERE e.student_id = p.id${f.courseId ? ' AND e.course_id = ?' : ''}) AS courses,
              (SELECT COUNT(*) FROM enrollments e JOIN topics t ON t.course_id = e.course_id WHERE e.student_id = p.id${f.courseId ? ' AND e.course_id = ?' : ''}) AS total,
              (SELECT COUNT(*) FROM topic_progress tp JOIN enrollments e ON e.course_id = tp.course_id AND e.student_id = tp.student_id WHERE tp.student_id = p.id AND tp.done = 1${f.courseId ? ' AND e.course_id = ?' : ''}) AS done
         FROM (${pop.sql}) p LIMIT ${HEAVY}`, [...(f.courseId ? [f.courseId, f.courseId, f.courseId] : []), ...pop.p]);
    const scored = rows.map((r) => ({ regId: r.regId, name: r.name, year: r.year, dept: r.dept, attendance: r.attendance == null ? null : num(r.attendance), courses: num(r.courses), progress: pct(num(r.done), num(r.total)) }));
    const low = (r) => r.attendance != null && r.attendance < th; // a student with no counted college day yet is not "at risk"
    attention = scored.filter((r) => low(r) || (r.courses > 0 && r.progress < 35)).sort((a, b) => low(b) - low(a) || a.progress - b.progress).slice(0, 15)
      .map((r) => ({ ...r, why: [low(r) ? `attendance ${r.attendance}%` : null, r.courses > 0 && r.progress < 35 ? `progress ${r.progress}%` : null].filter(Boolean).join(' · ') }));
    leaders = scored.filter((r) => r.courses > 0).sort((a, b) => b.progress - a.progress || (b.attendance ?? 0) - (a.attendance ?? 0)).slice(0, 8);
  } else if (students) truncated = true;

  return {
    filters: { deptId: f.deptId, courseId: f.courseId, year: f.year, days: f.days, attendanceThreshold: th },
    kpis: {
      students, faculty: num(facultyCount.n), subjects: subjects.length, enrolments: sum('enrolled'), avgProgress: pct(doneAll, totalAll), avgQuiz: quiz.avg == null ? null : num(quiz.avg), avgAttendance: att.avg == null ? null : num(att.avg),
      activeStudents: Math.max(0, ...logins.map((l) => num(l.n))), topSubject: bySubject[0] ? { id: bySubject[0].id, code: bySubject[0].code, title: bySubject[0].title, enrolled: bySubject[0].enrolled } : null,
    },
    charts: {
      enrolBySubject: bySubject.map((s) => ({ id: s.id, label: s.code || s.title, title: s.title, value: s.enrolled })),
      studentsBy: { by: f.deptIds && f.deptIds.length === 1 ? 'year' : 'department', rows: byGroup.map((g) => ({ label: g.label, value: num(g.n) })) },
      progressBands: [{ label: 'Not started', value: sum('notStarted') }, { label: 'In progress', value: sum('inProgress') }, { label: 'Completed', value: sum('completed') }],
      quizBands: [{ label: 'Below 40%', value: num(quiz.low) }, { label: '40 – 59%', value: num(quiz.fair) }, { label: '60 – 79%', value: num(quiz.good) }, { label: '80% and above', value: num(quiz.top) }],
      attendanceBands: [{ label: `Below ${th}% (at risk)`, value: num(att.risk) }, { label: `${th} – 89%`, value: num(att.mid) }, { label: '90% and above', value: num(att.high) }],
      logins: logins.map((l) => ({ day: l.day, value: num(l.n) })), enrolments: enrols.map((l) => ({ day: l.day, value: num(l.n) })),
    },
    subjects: subjects.map((s) => {
      const agg = bySubject.find((b) => b.id === s.id);
      return { id: s.id, code: s.code, title: s.title, dept: s.dept, faculty: s.faculty, facultyReg: s.facultyReg, published: !!s.published, topics: num(s.topics), enrolledAll: num(s.enrolledAll), enrolled: agg ? agg.enrolled : 0, progress: agg ? agg.progress : 0, completed: agg ? agg.completed : 0 };
    }),
    bySubject,
    faculty: workload.map((w) => { const o = ownMap.get(w.id); return { id: w.id, regId: w.regId, name: w.name, subjects: num(w.subjects), assigned: num(w.assigned), scholars: o ? num(o.scholars) : 0, scholarProgress: o ? pct(num(o.doneTopics), num(o.totalTopics)) : 0 }; }),
    attention, leaders, truncated,
  };
}

async function overview(user, q) {
  const f = await resolveFilters(user, q);
  const key = `insights:${user.tenantId}:${f.deptIds ? f.deptIds.join('-') : 'all'}:${f.courseId || '-'}:${f.year || '-'}:${f.days}`;
  const data = await cache.wrap(key, 60, () => compute(user, f));
  return { ...data, options: { departments: f.depts.map((d) => ({ id: d.id, code: d.code, name: d.name })), courses: await courseOptions(user, f) } };
}

// Subjects offered in the filter: the ones the chosen departments own plus the ones their students enrol in.
async function courseOptions(user, f) {
  const w = ['c.tenant_id = ?', 'c.deleted_at IS NULL'], p = [user.tenantId];
  if (f.deptIds) { w.push(`(c.department_id IN (${ph(f.deptIds.length)}) OR EXISTS (SELECT 1 FROM enrollments e JOIN user_departments ud ON ud.user_id = e.student_id WHERE e.course_id = c.id AND ud.department_id IN (${ph(f.deptIds.length)})))`); p.push(...f.deptIds, ...f.deptIds); }
  return db.query(`SELECT c.id, c.code, c.title FROM courses c WHERE ${w.join(' AND ')} ORDER BY c.title`, p);
}

// ---- downloads --------------------------------------------------------------------------------------------------------------

const KINDS = ['overview', 'subjects', 'progress', 'enrolments', 'faculty', 'attention', 'feedback'];

async function report(user, q, kind) {
  if (!KINDS.includes(kind)) throw bad('Unknown report', 'validation');
  const f = await resolveFilters(user, q);
  if (kind === 'feedback') return require('./feedbackService').reportRows(user, q);
  const d = await compute(user, f);
  const label = [f.deptId ? f.depts.find((x) => x.id === f.deptId)?.code : (f.scope ? 'My departments' : 'All departments'), f.courseId ? `subject ${f.courseId}` : null, f.year ? `year ${f.year}` : null].filter(Boolean).join(', ');
  if (kind === 'overview') {
    const k = d.kpis;
    return { title: `Analytics overview (${label})`, columns: ['Measure', 'Value'], rows: [
      ['Students', k.students], ['Faculty', k.faculty], ['Subjects owned', k.subjects], ['Enrolments', k.enrolments], ['Average course progress %', k.avgProgress], ['Average quiz score %', k.avgQuiz ?? ''], ['Average attendance %', k.avgAttendance ?? ''],
      ['Highest enrolled subject', k.topSubject ? `${k.topSubject.title} (${k.topSubject.enrolled})` : ''],
      ...d.charts.progressBands.map((b) => [`Enrolments - ${b.label}`, b.value]), ...d.charts.quizBands.map((b) => [`Students quiz band - ${b.label}`, b.value]), ...d.charts.attendanceBands.map((b) => [`Students attendance - ${b.label}`, b.value]),
    ] };
  }
  if (kind === 'subjects') return { title: `Subjects assigned (${label})`, columns: ['Code', 'Subject', 'Department', 'Assigned faculty', 'Faculty ID', 'Published', 'Topics', 'Enrolled (all departments)', 'Enrolled (selected students)', 'Average progress %', 'Completed'], rows: d.subjects.map((s) => [s.code, s.title, s.dept, s.faculty || 'Not assigned', s.facultyReg || '', s.published ? 'Yes' : 'No', s.topics, s.enrolledAll, s.enrolled, s.progress, s.completed]) };
  if (kind === 'enrolments') return { title: `Enrolments by subject (${label})`, columns: ['Code', 'Subject', 'Department', 'Enrolled students', 'Share %', 'Average progress %', 'Not started', 'In progress', 'Completed'], rows: d.bySubject.map((s) => [s.code, s.title, s.dept, s.enrolled, pct(s.enrolled, d.kpis.enrolments), s.progress, s.notStarted, s.inProgress, s.completed]) };
  if (kind === 'faculty') return { title: `Faculty workload (${label})`, columns: ['Faculty ID', 'Name', 'Subjects owned', 'Assigned students', 'Scholars in their subjects', 'Scholar progress %'], rows: d.faculty.map((w) => [w.regId, w.name, w.subjects, w.assigned, w.scholars, w.scholarProgress]) };
  if (kind === 'attention') return { title: `Students needing attention (${label})`, columns: ['Roll', 'Name', 'Department', 'Year', 'Attendance %', 'Progress %', 'Why'], rows: d.attention.map((a) => [a.regId, a.name, a.dept, a.year ?? '', a.attendance, a.progress, a.why]) };
  // progress: one row per student per subject
  const pop = population(user, f);
  const rows = await db.query(
    `SELECT p.reg_id AS roll, p.name, ${DEPT_CODES} AS dept, p.year, c.code, c.title,
            (SELECT COUNT(*) FROM topic_progress tp WHERE tp.student_id = p.id AND tp.course_id = c.id AND tp.done = 1) AS done,
            (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id) AS total,
            (SELECT ROUND(AVG(100 * a.score / NULLIF(a.total, 0)), 1) FROM test_attempts a JOIN tests t2 ON t2.id = a.test_id WHERE a.student_id = p.id AND t2.course_id = c.id AND a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0) AS quiz
       FROM (${pop.sql}) p JOIN enrollments e ON e.student_id = p.id JOIN courses c ON c.id = e.course_id AND c.deleted_at IS NULL${f.courseId ? ' WHERE c.id = ?' : ''} ORDER BY p.reg_id, c.title LIMIT 20000`, [...pop.p, ...(f.courseId ? [f.courseId] : [])]);
  return { title: `Course progress (${label})`, columns: ['Roll', 'Name', 'Department', 'Year', 'Subject code', 'Subject', 'Topics done', 'Topics total', 'Progress %', 'Quiz average %'], rows: rows.map((r) => [r.roll, r.name, r.dept, r.year ?? '', r.code, r.title, num(r.done), num(r.total), pct(num(r.done), num(r.total)), r.quiz ?? '']) };
}

module.exports = { overview, report, KINDS, VIEW };
