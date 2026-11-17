const db = require('../config/db');
const User = require('../models/User');
const Course = require('../models/Course');
const { plain } = require('../utils/text');
const { bad, forbidden, notFound } = require('../utils/errors');

// Topic feedback loop: after (or while) studying a topic a student gives 1-5 stars and may say what confused them. Faculty see it per topic for
// their own courses; HODs and leadership see the lowest-rated topics of their departments. Answers are anonymous to everyone but the student.
const ph = (n) => Array(n).fill('?').join(',');
const round1 = (v) => Math.round(Number(v) * 10) / 10;

async function submit(user, topicId, raw) {
  const t = await db.one('SELECT t.id, t.course_id AS courseId FROM topics t WHERE t.id = ?', [topicId]);
  if (!t) throw notFound('Topic not found');
  if (!(await Course.isEnrolled(user.id, t.courseId))) throw forbidden('Not enrolled in this course', 'not_enrolled');
  const rating = Number(raw.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('Choose 1 to 5 stars', 'validation');
  const confused = plain(raw.confused || '').slice(0, 400);
  await db.query(
    `INSERT INTO topic_feedback (student_id, topic_id, course_id, rating, confused) VALUES (?,?,?,?,?)
     ON DUPLICATE KEY UPDATE rating = VALUES(rating), confused = VALUES(confused)`, [user.id, t.id, t.courseId, rating, confused]);
  return { rating, confused };
}

// The student's own answers for one course, keyed by topic id (merged into the course page).
const mineFor = async (studentId, courseId) => new Map((await db.query('SELECT topic_id AS id, rating, confused FROM topic_feedback WHERE student_id = ? AND course_id = ?', [studentId, courseId])).map((r) => [r.id, { rating: r.rating, confused: r.confused }]));

// Faculty (own courses) and Admin: every topic with its responses, average, spread and the "what confused you" comments.
async function forCourse(user, courseId) {
  if (user.role !== 'faculty' && user.role !== 'admin') throw forbidden('Your current role cannot open this screen', 'role_not_allowed');
  const c = await db.one('SELECT id, tenant_id AS tenantId, owner_id AS ownerId, code, title FROM courses WHERE id = ? AND deleted_at IS NULL', [courseId]);
  if (!c || c.tenantId !== user.tenantId) throw notFound('Course not found');
  if (user.role !== 'admin' && c.ownerId !== user.id) throw forbidden('This subject is not assigned to you', 'not_owner');
  const topics = await db.query('SELECT t.id, t.title, u.position AS unit, t.position FROM topics t JOIN units u ON u.id = t.unit_id WHERE t.course_id = ? ORDER BY u.position, t.position', [courseId]);
  const rows = await db.query('SELECT topic_id AS id, rating, confused, UNIX_TIMESTAMP(updated_at) * 1000 AS at FROM topic_feedback WHERE course_id = ? ORDER BY updated_at DESC', [courseId]);
  const out = topics.map((t) => {
    const mine = rows.filter((r) => r.id === t.id), n = mine.length;
    const dist = [1, 2, 3, 4, 5].map((s) => mine.filter((r) => r.rating === s).length);
    const avg = n ? round1(mine.reduce((a, r) => a + r.rating, 0) / n) : null;
    return { id: t.id, title: t.title, unit: Number(t.unit) + 1, responses: n, avg, dist, low: n ? Math.round(((dist[0] + dist[1]) / n) * 100) : 0,
      comments: mine.filter((r) => r.confused).slice(0, 12).map((r) => ({ text: r.confused, rating: r.rating, at: Number(r.at) })) };
  });
  const answered = out.filter((t) => t.responses);
  const total = answered.reduce((a, t) => a + t.responses, 0);
  return {
    course: { id: c.id, code: c.code, title: c.title }, topics: out,
    summary: { responses: total, avg: total ? round1(answered.reduce((a, t) => a + t.avg * t.responses, 0) / total) : null, needsAttention: answered.filter((t) => t.responses >= 3 && t.avg < 3.5).length },
  };
}

// HOD / Principal / Management / Admin: the lowest-rated topics across the courses of the chosen departments, and each subject's average.
async function forScope(user, q) {
  if (!['hod', 'principal', 'management', 'admin'].includes(user.role)) throw forbidden('Your current role cannot view analytics', 'role_not_allowed');
  const scope = user.role === 'hod' ? await User.departmentIds(user.id) : null;
  let deptIds = scope;
  if (q.deptId) { const d = Number(q.deptId); if (scope && !scope.includes(d)) throw forbidden('That department is outside your scope', 'dept_out_of_scope'); deptIds = [d]; }
  if (deptIds && !deptIds.length) return { topics: [], subjects: [] };
  const where = ['c.tenant_id = ?'], p = [user.tenantId];
  if (deptIds) { where.push(`c.department_id IN (${ph(deptIds.length)})`); p.push(...deptIds); }
  if (q.courseId) { where.push('c.id = ?'); p.push(String(q.courseId)); }
  const W = where.join(' AND ');
  const [topics, subjects] = await Promise.all([
    db.query(`SELECT t.id, t.title, c.id AS courseId, c.code, c.title AS course, f2.name AS faculty, COUNT(*) AS n, ROUND(AVG(f.rating), 1) AS avg, ROUND(100 * AVG(f.rating <= 2)) AS low
                FROM topic_feedback f JOIN topics t ON t.id = f.topic_id JOIN courses c ON c.id = f.course_id AND c.deleted_at IS NULL LEFT JOIN students f2 ON f2.id = c.owner_id WHERE ${W}
               GROUP BY t.id, c.id, f2.name ORDER BY avg ASC, n DESC LIMIT 10`, p),
    db.query(`SELECT c.id, c.code, c.title, COUNT(*) AS n, ROUND(AVG(f.rating), 1) AS avg FROM topic_feedback f JOIN courses c ON c.id = f.course_id AND c.deleted_at IS NULL WHERE ${W} GROUP BY c.id ORDER BY avg ASC LIMIT 20`, p),
  ]);
  return {
    topics: topics.map((t) => ({ id: t.id, title: t.title, courseId: t.courseId, code: t.code, course: t.course, faculty: t.faculty, responses: Number(t.n), avg: Number(t.avg), low: Number(t.low) })),
    subjects: subjects.map((s) => ({ id: s.id, code: s.code, title: s.title, responses: Number(s.n), avg: Number(s.avg) })),
  };
}

// Rows for the downloadable "topic feedback" report of the analytics screen.
async function reportRows(user, q) {
  const d = await forScope(user, { ...q });
  return { title: 'Topic feedback (lowest rated first)', columns: ['Subject code', 'Subject', 'Topic', 'Faculty', 'Responses', 'Average rating', '% rated 1-2'], rows: d.topics.map((t) => [t.code, t.course, t.title, t.faculty || '', t.responses, t.avg, t.low]) };
}

module.exports = { submit, mineFor, forCourse, forScope, reportRows };
