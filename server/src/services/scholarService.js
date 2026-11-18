const db = require('../config/db');
const Course = require('../models/Course');
const Progress = require('../models/Progress');
const courseSvc = require('./courseService');
const { forbidden, notFound } = require('../utils/errors');

// What a faculty member sees about the people enrolled in one course:
//   scholars()      the whole class at once: every student with how much they have watched and finished, the class funnel, when they were last active,
//                   and for every topic how many students finished it, are part-way or have not started
//   studentCourse() one student, unit by unit and topic by topic: each video (how much was watched), note, assignment and quiz, and when it was last opened
// "Finished" is the student's own rule (a topic is finished when everything in it is done). "Watched" counts verified video seconds, so a student who is
// half-way through a video, or has done the video but not the note, shows real progress instead of zero.

const MAX_ROWS = 5000;
const pct = (n, d) => (d ? Math.round((Number(n) / Number(d)) * 100) : 0);
const split = (v) => (v ? String(v).split(',') : []);
const DEPTS = '(SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = s.id)';
// only the people enrolled in this course who still exist (a deleted student is not part of the class)
const CLASS = 'JOIN enrollments e ON e.student_id = ip.student_id AND e.course_id = ip.course_id JOIN students s ON s.id = e.student_id AND s.deleted_at IS NULL';
const CLASS_TP = CLASS.replace(/ip\./g, 'tp.');
const WATCHED = "LEAST(ip.watched_sec, COALESCE(ti.duration_sec, 0))"; // seconds of a video that count (never more than its length)
const iso = (d) => (d ? new Date(d).toISOString() : null);

async function ownedCourse(user, courseId) {
  const c = await db.one('SELECT id, tenant_id AS tenantId, owner_id AS ownerId, code, title, published FROM courses WHERE id = ? AND deleted_at IS NULL', [courseId]);
  if (!c || c.tenantId !== user.tenantId) throw notFound('Course not found');
  return c;
}

// The shape of the course as the class sees it: counted topics (those with something to do) in order, with the length of their videos.
function shape(cat) {
  const units = [];
  const topics = new Map();
  cat.units.forEach((u) => {
    const list = [];
    u.topics.filter((t) => t.items.length).forEach((t, i) => {
      const videoSec = t.items.filter((x) => x.kind === 'video').reduce((a, x) => a + (Number(x.duration) || 0), 0);
      const row = { id: t.id, title: t.title, n: i + 1, unitIndex: units.length, videoSec, note: t.items.some((x) => x.kind === 'note'), quiz: t.items.some((x) => x.kind === 'quiz'), items: t.items.length };
      list.push(row); topics.set(t.id, row);
    });
    units.push({ id: u.id, title: u.title, index: units.length, topics: list });
  });
  const counted = units.flatMap((u) => u.topics);
  return { units, topics, total: counted.length, videoSec: counted.reduce((a, t) => a + t.videoSec, 0) };
}

async function scholars(user, courseId) {
  const c = await ownedCourse(user, courseId);
  if (user.role !== 'admin' && c.ownerId !== user.id) throw forbidden('This subject is not assigned to you', 'not_owner');
  const cat = await Course.catalog(courseId);
  const sh = shape(cat || { units: [] });
  const [people, perStudent, doneByUnit, perTopicTouched, perTopicDone] = await Promise.all([
    db.query(
      `SELECT s.id, s.reg_id AS regId, s.name, s.year, ${DEPTS} AS depts,
              (SELECT ip2.topic_id FROM item_progress ip2 WHERE ip2.student_id = s.id AND ip2.course_id = ? ORDER BY ip2.updated_at DESC LIMIT 1) AS nowTopic,
              (SELECT ROUND(AVG(100 * a.score / NULLIF(a.total, 0)), 1) FROM test_attempts a JOIN tests t ON t.id = a.test_id WHERE a.student_id = s.id AND t.course_id = ? AND a.submitted_at IS NOT NULL AND a.counted = 1 AND a.total > 0) AS quizAvg
         FROM enrollments e JOIN students s ON s.id = e.student_id AND s.deleted_at IS NULL WHERE e.course_id = ? ORDER BY s.reg_id LIMIT ${MAX_ROWS}`, [courseId, courseId, courseId]),
    db.query(
      `SELECT ip.student_id AS sid, COALESCE(SUM(CASE WHEN ti.kind = 'video' THEN ${WATCHED} END), 0) AS wsec,
              COUNT(DISTINCT CASE WHEN ip.done = 1 OR ip.watched_sec > 0 THEN ip.topic_id END) AS touched,
              MAX(ip.updated_at) AS last, DATEDIFF(CURDATE(), DATE(MAX(ip.updated_at))) AS days
         FROM item_progress ip JOIN topic_items ti ON ti.id = ip.item_id ${CLASS} WHERE ip.course_id = ? GROUP BY ip.student_id`, [courseId]),
    db.query(
      `SELECT tp.student_id AS sid, t.unit_id AS uid, COUNT(*) AS n FROM topic_progress tp JOIN topics t ON t.id = tp.topic_id ${CLASS_TP} WHERE tp.course_id = ? AND tp.done = 1 GROUP BY tp.student_id, t.unit_id`, [courseId]),
    db.query(
      `SELECT ip.topic_id AS tid, COUNT(DISTINCT CASE WHEN ip.done = 1 OR ip.watched_sec > 0 THEN ip.student_id END) AS touched,
              COALESCE(SUM(CASE WHEN ti.kind = 'video' THEN ${WATCHED} END), 0) AS wsec
         FROM item_progress ip JOIN topic_items ti ON ti.id = ip.item_id ${CLASS} WHERE ip.course_id = ? GROUP BY ip.topic_id`, [courseId]),
    db.query(`SELECT tp.topic_id AS tid, COUNT(*) AS n FROM topic_progress tp ${CLASS_TP} WHERE tp.course_id = ? AND tp.done = 1 GROUP BY tp.topic_id`, [courseId]),
  ]);

  const prog = new Map(perStudent.map((r) => [r.sid, r]));
  const unitIndexById = new Map(sh.units.map((u) => [u.id, u.index]));
  const finByStudent = new Map(), unitFin = new Map(); // student -> topics finished; student -> Map(unit index -> finished)
  doneByUnit.forEach((r) => {
    finByStudent.set(r.sid, (finByStudent.get(r.sid) || 0) + Number(r.n));
    if (!unitFin.has(r.sid)) unitFin.set(r.sid, new Map());
    unitFin.get(r.sid).set(unitIndexById.get(r.uid), Number(r.n));
  });

  const list = people.map((p) => {
    const g = prog.get(p.id), fin = Math.min(finByStudent.get(p.id) || 0, sh.total), touched = g ? Number(g.touched) : 0, now = p.nowTopic ? sh.topics.get(p.nowTopic) : null;
    return {
      id: p.id, regId: p.regId, name: p.name, year: p.year, depts: split(p.depts),
      done: fin, progress: pct(fin, sh.total), watched: sh.videoSec ? Math.min(100, pct(g ? g.wsec : 0, sh.videoSec)) : 0, watchedSec: g ? Number(g.wsec) : 0,
      waiting: Math.max(0, touched - fin), // topics begun but not finished (for example the video is done and the note is not)
      now: now ? { unit: now.unitIndex + 1, topic: now.title } : null,
      quizAvg: p.quizAvg == null ? null : Number(p.quizAvg), last: g ? iso(g.last) : null, days: g && g.last ? Number(g.days) : null,
    };
  });

  const n = list.length, started = list.filter((s) => s.last), unit1 = sh.units.find((u) => u.topics.length);
  const unit1Done = (s) => unit1 && (unitFin.get(s.id)?.get(unit1.index) || 0) >= unit1.topics.length;
  const watchSec = list.reduce((a, s) => a + s.watchedSec, 0);
  const touchedBy = new Map(perTopicTouched.map((r) => [r.tid, r])), doneBy = new Map(perTopicDone.map((r) => [r.tid, Number(r.n)]));

  const units = sh.units.filter((u) => u.topics.length).map((u) => ({
    id: u.id, number: u.index + 1, title: u.title,
    topics: u.topics.map((t) => {
      const tt = touchedBy.get(t.id), f = Math.min(doneBy.get(t.id) || 0, n), reach = Math.min(n, Math.max(tt ? Number(tt.touched) : 0, f));
      return { id: t.id, n: t.n, title: t.title, videoSec: t.videoSec, note: t.note, quiz: t.quiz, finished: f, inProgress: reach - f, notStarted: n - reach, reach,
        classWatched: t.videoSec && n ? Math.min(100, pct(tt ? tt.wsec : 0, t.videoSec * n)) : null };
    }),
  }));
  // the topic where the class thins out most: the biggest fall in how many students reached it, compared with the topic before
  let drop = null; let prev = null;
  units.forEach((u) => u.topics.forEach((t) => { if (prev && prev.reach > 0 && prev.reach - t.reach > 0 && (!drop || prev.reach - t.reach > drop.fewer)) drop = { topicId: t.id, fewer: prev.reach - t.reach }; prev = t; }));

  return {
    course: { id: c.id, code: c.code, title: c.title, published: !!c.published, topics: sh.total, videoSec: sh.videoSec },
    summary: {
      enrolled: n, started: started.length, notStarted: n - started.length,
      avgProgress: n ? Math.round(list.reduce((a, s) => a + s.progress, 0) / n) : 0, avgWatched: n ? Math.round(list.reduce((a, s) => a + s.watched, 0) / n) : 0,
      avgTopics: n ? Math.round((list.reduce((a, s) => a + s.done, 0) / n) * 10) / 10 : 0,
      completed: sh.total ? list.filter((s) => s.done >= sh.total).length : 0, watchSec, minutesPerActive: started.length ? Math.round(watchSec / 60 / started.length) : 0,
    },
    funnel: [
      { key: 'enrolled', label: 'Enrolled', n },
      { key: 'opened', label: 'Opened a video or note', n: started.length },
      { key: 'one', label: 'Finished 1+ topic', n: list.filter((s) => s.done >= 1).length },
      { key: 'unit1', label: unit1 ? `Finished Unit ${unit1.index + 1}` : 'Finished the first unit', n: list.filter(unit1Done).length },
      { key: 'half', label: 'Halfway through', n: sh.total ? list.filter((s) => s.done >= Math.ceil(sh.total / 2)).length : 0 },
      { key: 'all', label: 'Completed', n: sh.total ? list.filter((s) => s.done >= sh.total).length : 0 },
    ],
    activity: { today: started.filter((s) => s.days === 0).length, week: started.filter((s) => s.days >= 1 && s.days <= 3).length, older: started.filter((s) => s.days > 3).length, never: n - started.length },
    units, drop,
    scholars: list,
  };
}

// One student in one course. Allowed for the course owner, an admin, and a faculty member the student is assigned to (as the existing student screen allows).
async function studentCourse(user, courseId, studentId) {
  if (user.role !== 'faculty' && user.role !== 'admin') throw forbidden('Your current role cannot open this screen', 'role_not_allowed');
  const c = await ownedCourse(user, courseId);
  const s = await db.one(`SELECT s.id, s.reg_id AS regId, s.name, s.year, ${DEPTS} AS depts FROM students s WHERE s.id = ? AND s.tenant_id = ? AND s.deleted_at IS NULL`, [studentId, user.tenantId]);
  if (!s) throw notFound('Student not found');
  if (user.role !== 'admin' && c.ownerId !== user.id && !(await db.one('SELECT 1 AS x FROM faculty_students WHERE faculty_id = ? AND student_id = ?', [user.id, studentId]))) throw forbidden('That student is neither assigned to you nor enrolled in one of your courses', 'not_yours');
  if (!(await db.one('SELECT 1 AS x FROM enrollments WHERE student_id = ? AND course_id = ?', [studentId, courseId]))) throw notFound('This student is not enrolled in that course');

  const [cat, th, p, opened] = await Promise.all([Course.catalog(courseId), courseSvc.thresholds(user.tenantId), Progress.forCourse(studentId, courseId), Course.unlockedUnits(studentId, courseId)]);
  if (!cat) throw notFound('Course not found');
  const out = courseSvc.compose(cat, p, { includeSrc: false, unlockAt: th.unlockAt, opened });
  const testIds = [...new Set(out.units.flatMap((u) => u.topics.flatMap((t) => t.items.filter((i) => i.kind === 'quiz' && i.testId).map((i) => i.testId))))];
  const marks = new Map();
  if (testIds.length) {
    (await db.query(`SELECT test_id AS testId, score, total FROM test_attempts WHERE student_id = ? AND test_id IN (${testIds.map(() => '?').join(',')}) AND submitted_at IS NOT NULL AND counted = 1 AND total > 0 ORDER BY submitted_at`, [studentId, ...testIds]))
      .forEach((r) => marks.set(r.testId, { score: Number(r.score), total: Number(r.total) }));
  }

  let watchedSec = 0, videoSec = 0, finished = 0, counted = 0, waiting = 0, last = 0, now = null, nowAt = 0;
  const qs = [];
  const units = out.units.map((u, ui) => {
    let uf = 0, uc = 0, uw = 0, uv = 0;
    const topics = u.topics.filter((t) => t.items.length).map((t, ti) => {
      const items = t.items.map((i) => {
        const pr = p.items.get(i.id), w = i.kind === 'video' ? Math.min(pr ? pr.watched : 0, i.duration || 0) : 0, mark = i.kind === 'quiz' ? marks.get(i.testId) || null : null;
        if (i.kind === 'video') { uw += w; uv += i.duration || 0; }
        if (mark) qs.push(100 * mark.score / mark.total);
        return { id: i.id, kind: i.kind, title: i.title, duration: i.kind === 'video' ? i.duration || 0 : null, watched: w, needSec: i.kind === 'video' && i.duration ? Math.ceil(i.duration * th.mandatory) : null, done: i.done, at: pr && pr.at ? pr.at : null, mark };
      });
      const at = Math.max(0, ...items.map((i) => i.at || 0)), begun = items.some((i) => i.done || i.watched > 0);
      const state = t.done ? 'finished' : begun ? 'progress' : 'none';
      uc++; if (t.done) uf++; if (state === 'progress') waiting++;
      if (at > nowAt) { nowAt = at; now = { unit: ui + 1, topic: t.title }; }
      last = Math.max(last, at);
      return { id: t.id, n: ti + 1, title: t.title, state, at: at || null, items };
    });
    watchedSec += uw; videoSec += uv; finished += uf; counted += uc;
    return { id: u.id, number: ui + 1, title: u.title, unlocked: u.unlocked, finished: uf, counted: uc, pct: pct(uf, uc), watched: uv ? Math.min(100, pct(uw, uv)) : 0, topics };
  }).filter((u) => u.topics.length);

  return {
    student: { id: s.id, regId: s.regId, name: s.name, year: s.year, depts: split(s.depts) },
    course: { id: c.id, code: c.code, title: c.title },
    unlockAt: th.unlockAt, mandatoryPct: Math.round(th.mandatory * 100),
    summary: { watched: videoSec ? Math.min(100, pct(watchedSec, videoSec)) : 0, watchedSec, videoSec, finished, total: counted, waiting, unitsOpen: units.filter((u) => u.unlocked).length, units: units.length,
      now, quizAvg: qs.length ? Math.round(qs.reduce((a, b) => a + b, 0) / qs.length) : null, last: last ? iso(last) : null },
    units,
  };
}

module.exports = { scholars, studentCourse };
