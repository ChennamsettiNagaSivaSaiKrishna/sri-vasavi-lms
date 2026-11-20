// The faculty's and the admin's Home ("Today"): what needs them, live quizzes, their courses or the departments.
// Counts only; the whole answer is kept for 60 s per person, so opening Home again (or several tabs) does not query the database again.
const db = require('../config/db');
const cache = require('../config/cache');
const Setting = require('../models/Setting');
const quizService = require('./quizService');
const audience = require('./quizAudienceService');
const proctor = require('./proctorService');
const messages = require('./messageService');
const analytics = require('./analyticsService');
const { forbidden } = require('../utils/errors');

const DAY = 86400000;
const ph = (n) => Array(n).fill('?').join(',');
const isLive = (t, now) => t.status === 'live' && (!t.closesAt || Number(t.closesAt) > now);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const left = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 1440 ? plural(Math.round(m / 1440), 'day', 'days') : m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`; };

// Live quizzes with submitted / taking now (the exam page pinged in the last 2 minutes) / not started: the ones closing soonest (then the busiest), at most
// SHOW of them, plus every one closing within a day (for "Needs you").
const SHOW = 4;
async function liveQuizzes(tests, now) {
  const all = tests.filter((t) => isLive(t, now)).sort((a, b) => (Number(a.closesAt) || Infinity) - (Number(b.closesAt) || Infinity) || b.attempts - a.attempts);
  const live = all.filter((t, i) => i < SHOW || (t.closesAt && Number(t.closesAt) - now < DAY));
  if (!live.length) return [];
  const ids = live.map((t) => t.id);
  const taking = new Map((await db.query(
    `SELECT test_id AS id, COUNT(DISTINCT student_id) AS n FROM test_attempts WHERE test_id IN (${ph(ids.length)}) AND submitted_at IS NULL AND last_seen_at > NOW() - INTERVAL 2 MINUTE GROUP BY test_id`, ids,
  )).map((r) => [r.id, Number(r.n)]));
  const out = await Promise.all(live.map(async (t) => {
    const of = await audience.rosterCount({ id: t.id, tenantId: t.tenantId, courseId: t.courseId, visibility: t.visibility, deptId: t.targetDepartmentId, year: t.targetYear });
    const submitted = Number(t.submitted) || 0, now2 = taking.get(t.id) || 0;
    return { id: t.id, title: t.title, course: t.course, closesAt: t.closesAt ? Number(t.closesAt) : null, submitted, taking: now2, of: Math.max(of, submitted + now2), notStarted: Math.max(0, of - submitted - now2) };
  }));
  out.total = all.length;
  return out;
}

async function faculty(user) {
  const now = Date.now();
  const tests = (await quizService.list(user)).map((t) => ({ ...t, tenantId: user.tenantId }));
  const courses = await db.query(
    `SELECT c.id, c.code, c.title,
            (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id AND s.active = 1 AND s.deleted_at IS NULL WHERE e.course_id = c.id) AS students,
            (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id AND EXISTS (SELECT 1 FROM topic_items i WHERE i.topic_id = t.id)) AS topics
       FROM courses c WHERE c.tenant_id = ? AND c.owner_id = ? AND c.deleted_at IS NULL ORDER BY c.title`, [user.tenantId, user.id]);
  const cids = courses.map((c) => c.id), IN = cids.length ? ph(cids.length) : 'NULL';
  const [live, photos, quiet, done, missing, unread] = await Promise.all([
    liveQuizzes(tests, now),
    // attempts on their quizzes with proctoring photos from the last 7 days
    db.query(`SELECT a.id, t.title, pc.reason FROM proctor_captures pc JOIN test_attempts a ON a.id = pc.attempt_id JOIN tests t ON t.id = a.test_id JOIN courses c ON c.id = t.course_id AND c.deleted_at IS NULL
               WHERE t.tenant_id = ? AND c.owner_id = ? AND t.deleted_at IS NULL AND pc.at > NOW() - INTERVAL 7 DAY ORDER BY pc.at DESC LIMIT 500`, [user.tenantId, user.id]),
    // students who started a course and have done nothing in it for 4+ days (the "Quiet for 4+ days" filter of Course scholars)
    cids.length ? db.query(`SELECT x.course_id AS id, COUNT(*) AS n FROM (SELECT ip.student_id, ip.course_id, MAX(ip.updated_at) AS last FROM item_progress ip JOIN enrollments e ON e.student_id = ip.student_id AND e.course_id = ip.course_id
               JOIN students s ON s.id = ip.student_id AND s.active = 1 AND s.deleted_at IS NULL WHERE ip.course_id IN (${IN}) GROUP BY ip.student_id, ip.course_id) x WHERE DATEDIFF(CURDATE(), DATE(x.last)) > 3 GROUP BY x.course_id`, cids) : [],
    cids.length ? db.query(`SELECT tp.course_id AS id, COUNT(*) AS n FROM topic_progress tp JOIN enrollments e ON e.student_id = tp.student_id AND e.course_id = tp.course_id
               JOIN students s ON s.id = tp.student_id AND s.active = 1 AND s.deleted_at IS NULL WHERE tp.course_id IN (${IN}) AND tp.done = 1 GROUP BY tp.course_id`, cids) : [],
    // study PDFs added without their file
    cids.length ? db.query(`SELECT i.title, t.course_id AS courseId, c.title AS course FROM topic_items i JOIN topics t ON t.id = i.topic_id JOIN courses c ON c.id = t.course_id
               WHERE t.course_id IN (${IN}) AND i.kind = 'material' AND i.file_path IS NULL ORDER BY c.title, i.title`, cids) : [],
    messages.unread(user),
  ]);

  const needs = [];
  const atts = [...new Set(photos.map((p) => p.id))];
  if (atts.length) {
    const quizzes = [...new Set(photos.map((p) => p.title))], reasons = [...new Set(photos.map((p) => p.reason))].slice(0, 2);
    needs.push({ key: 'photos', tone: 'bad', icon: 'camera', title: `${plural(atts.length, 'quiz attempt has', 'quiz attempts have')} photos to review`, sub: `${quizzes.length === 1 ? quizzes[0] : plural(quizzes.length, 'quiz', 'quizzes')} · ${reasons.map((r) => `“${r}”`).join(' and ')} · last 7 days`, action: 'Review', to: '/proctoring' });
  }
  live.filter((q) => q.closesAt && q.closesAt - now < DAY).forEach((q) => needs.push({ key: `closing:${q.id}`, tone: 'warn', icon: 'clock', title: `${q.title} closes in ${left(q.closesAt - now)}`, sub: `${q.submitted} of ${q.of} submitted · ${q.notStarted} not started`, action: 'Open', to: `/quizzes?q=${encodeURIComponent(q.title)}` }));
  const quietBy = new Map(quiet.map((r) => [r.id, Number(r.n)]));
  courses.forEach((c) => { const n = quietBy.get(c.id); if (n) needs.push({ key: `quiet:${c.id}`, tone: '', icon: 'users', title: `${plural(n, 'student has', 'students have')} gone quiet in ${c.title}`, sub: 'Nothing watched or finished there for 4 days or more', action: 'See who', to: `/students?course=${encodeURIComponent(c.id)}&show=quiet` }); });
  if (missing.length) needs.push({ key: 'pdf', tone: '', icon: 'file', title: `${plural(missing.length, 'study PDF has', 'study PDFs have')} no file yet`, sub: `${missing[0].course} · ${missing[0].title}${missing.length > 1 ? ` and ${missing.length - 1} more` : ''}`, action: 'Upload', to: `/studio/${encodeURIComponent(missing[0].courseId)}` });
  if (unread.unread) needs.push({ key: 'messages', tone: '', icon: 'mail', title: `${plural(unread.unread, 'unread message', 'unread messages')}`, sub: 'In Messages & Documents', action: 'Read', to: '/messages' });

  const doneBy = new Map(done.map((r) => [r.id, Number(r.n)]));
  return {
    role: 'faculty', needs, live: live.slice(0, SHOW), liveTotal: live.total || 0,
    courses: courses.map((c) => { const s = Number(c.students), tp = Number(c.topics); return { id: c.id, code: c.code, title: c.title, students: s, progress: s && tp ? Math.round((100 * (doneBy.get(c.id) || 0)) / (s * tp)) : 0 }; })
      .sort((a, b) => b.students - a.students || a.title.localeCompare(b.title)).slice(0, 5),
    coursesTotal: courses.length,
  };
}

async function admin(user) {
  const now = Date.now();
  const [ov, settings, tests, photos, never, noHod, lastNotice, unread] = await Promise.all([
    analytics.overview(user),
    Setting.all(user.tenantId),
    quizService.list(user),
    proctor.notBackedUp(user.tenantId),
    db.one(`SELECT COUNT(*) AS n, COALESCE(SUM(EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'student')), 0) AS students FROM students s
             WHERE s.tenant_id = ? AND s.deleted_at IS NULL AND s.active = 1 AND s.last_login_at IS NULL`, [user.tenantId]),
    db.query(`SELECT d.code FROM departments d WHERE d.tenant_id = ? AND NOT EXISTS (SELECT 1 FROM user_departments ud JOIN user_roles r ON r.user_id = ud.user_id AND r.role = 'hod'
               JOIN students s ON s.id = ud.user_id AND s.deleted_at IS NULL WHERE ud.department_id = d.id) ORDER BY d.code`, [user.tenantId]),
    db.one('SELECT title, DATEDIFF(CURDATE(), DATE(created_at)) AS days FROM notices WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1', [user.tenantId]),
    messages.unread(user),
  ]);
  const limit = Number(settings.attendance_threshold_pct) || 75;
  const live = tests.filter((t) => isLive(t, now));
  const endOfDay = new Date(); endOfDay.setHours(23, 59, 59, 999);
  const depts = ov.departments || [];

  const needs = [];
  if (photos) needs.push({ key: 'backup', tone: 'bad', icon: 'download', title: 'Download the proctoring photo backup', sub: `${plural(photos, 'photo is', 'photos are')} not in a backup yet. Photos are files on the server, and a redeploy erases them unless a storage volume is attached.`, action: 'Download', to: '/settings#proctoring', download: '/admin/proctor/backup' });
  const low = depts.filter((d) => d.students && d.avgAttendance != null && d.avgAttendance < limit).sort((a, b) => a.avgAttendance - b.avgAttendance);
  if (low.length === 1) needs.push({ key: 'att', tone: 'warn', icon: 'alert', title: `${low[0].code} attendance is ${low[0].avgAttendance}%, under the ${limit}% limit`, sub: `Average of ${plural(low[0].students, 'student', 'students')}`, action: 'Open', to: '/analytics' });
  else if (low.length) needs.push({ key: 'att', tone: 'warn', icon: 'alert', title: `${low.length} departments are under the ${limit}% attendance limit`, sub: low.slice(0, 5).map((d) => `${d.code} ${d.avgAttendance}%`).join(' · ') + (low.length > 5 ? ` and ${low.length - 5} more` : ''), action: 'Open', to: '/analytics' });
  const nv = Number(never.n);
  if (nv) { const st = Number(never.students); needs.push({ key: 'never', tone: '', icon: 'user', title: `${plural(nv, 'person has', 'people have')} never signed in`, sub: [st && plural(st, 'student', 'students'), nv - st && `${nv - st} staff`].filter(Boolean).join(' · '), action: 'See list', to: '/users?signin=never' }); }
  if (noHod.length) needs.push({ key: 'hod', tone: '', icon: 'building', title: `${plural(noHod.length, 'department has', 'departments have')} no HOD`, sub: noHod.slice(0, 6).map((d) => d.code).join(', ') + (noHod.length > 6 ? ` and ${noHod.length - 6} more` : ''), action: 'Assign', to: '/users?tab=departments' });
  if (!lastNotice || Number(lastNotice.days) >= 14) needs.push({ key: 'notice', tone: '', icon: 'megaphone', title: lastNotice ? `Your last notice was ${plural(Number(lastNotice.days), 'day', 'days')} ago` : 'No notice has been posted yet', sub: lastNotice ? `“${lastNotice.title}”` : 'Students see notices on their Home and in the top bar', action: 'New notice', to: '/notices' });

  const k = ov.kpis || {};
  return {
    role: 'admin', needs,
    kpis: {
      signedIn: Number(k.loggedToday || 0), students: Number(k.students || 0),
      live: live.length, closingToday: live.filter((t) => t.closesAt && Number(t.closesAt) <= endOfDay.getTime()).length,
      attendance: k.avgAttendance == null ? null : Number(k.avgAttendance), unread: unread.unread,
    },
    attendanceLimit: limit,
    departments: depts.filter((d) => d.students || d.faculty).sort((a, b) => b.students - a.students).slice(0, 6)
      .map((d) => ({ id: d.id, code: d.code, name: d.name, students: d.students, attendance: d.avgAttendance, marks: d.avgMarks })),
  };
}

async function today(user) {
  if (user.role !== 'faculty' && user.role !== 'admin') throw forbidden('Home summary is for faculty and the admin');
  return cache.wrap(`home:${user.tenantId}:${user.id}:${user.role}`, 60, () => (user.role === 'faculty' ? faculty(user) : admin(user)));
}

module.exports = { today };
