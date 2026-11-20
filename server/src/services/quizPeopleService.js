// Who is in each group of a quiz, for the clay tiles on the staff quiz card and the side panel they open:
//  - taking now:  an unsubmitted attempt whose exam page checked in during the last 2 minutes (the same rule as Home)
//  - submitted:   the student's counted (best) submitted attempt, ranked: higher score first; the same score: less time taken
//                 (start to submit) first; the same time too: the earlier submission first. Every place has exactly one student.
//  - not started: students who can take the quiz, have not submitted and are not writing now (after the deadline: "missed").
//    Someone who opened the quiz and left without submitting is here too, marked "started, left".
// Faculty always see real names here: anonymous mode is only for what students see.
const db = require('../config/db');
const cache = require('../config/cache');
const search = require('../utils/search');
const audience = require('./quizAudienceService');
const { bad } = require('../utils/errors');

const quiz = () => require('./quizService');
const ph = (n) => Array(n).fill('?').join(',');
const TAKING = 'a.submitted_at IS NULL AND a.last_seen_at > NOW() - INTERVAL 2 MINUTE';
const DONE = 'a.counted = 1 AND a.submitted_at IS NOT NULL';
const LIVE_STUDENT = 's.tenant_id = ? AND s.deleted_at IS NULL';
const GROUPS = ['now', 'done', 'not'];
const PAGE_MAX = 50;

// roster students who have neither submitted nor are writing now (`t`: id, tenantId, courseId, visibility, deptId, year)
function notStartedWhere(t) {
  const { w, p } = audience.rosterWhere(t);
  w.push(`NOT EXISTS (SELECT 1 FROM test_attempts a WHERE a.test_id = ? AND a.student_id = s.id AND (${DONE} OR (${TAKING})))`);
  p.push(t.id);
  return { w, p };
}
const notStartedCount = async (t) => { const { w, p } = notStartedWhere(t); return Number((await db.one(`SELECT COUNT(*) AS n FROM students s WHERE ${w.join(' AND ')}`, p)).n); };

async function groupCounts(tenantId, ids) {
  if (!ids.length) return { now: new Map(), done: new Map() };
  const by = async (cond) => new Map((await db.query(
    `SELECT a.test_id AS id, COUNT(DISTINCT a.student_id) AS n FROM test_attempts a JOIN students s ON s.id = a.student_id AND ${LIVE_STUDENT}
      WHERE a.test_id IN (${ph(ids.length)}) AND ${cond} GROUP BY a.test_id`, [tenantId, ...ids])).map((r) => [r.id, Number(r.n)]));
  const [now, done] = await Promise.all([by(TAKING), by(DONE)]);
  return { now, done };
}

// The three numbers for every published quiz this person manages. Each quiz's numbers are kept 30 seconds (shared by everyone who manages it):
// the page asks again every 30 s while a live quiz is on screen. A closed quiz's numbers no longer change, so they are kept 10 minutes.
async function counts(user) {
  const now = Date.now();
  const tests = (await quiz().list(user)).filter((t) => t.status !== 'draft');
  const out = {};
  await Promise.all(tests.map(async (t) => {
    const closed = t.status === 'completed' || (t.closesAt && Number(t.closesAt) <= now);
    out[t.id] = await cache.wrap(`qcount:${user.tenantId}:${t.id}:${closed ? 'c' : 'l'}`, closed ? 600 : 30, async () => {
      const g = await groupCounts(user.tenantId, [t.id]);
      const not = await notStartedCount({ id: t.id, tenantId: user.tenantId, courseId: t.courseId, visibility: t.visibility, deptId: t.targetDepartmentId, year: t.targetYear });
      return { now: g.now.get(t.id) || 0, done: g.done.get(t.id) || 0, not };
    });
  }));
  return { counts: out };
}

const who = (r) => ({ id: Number(r.id), regId: r.regId, name: r.name, year: r.year == null ? null : Number(r.year) });
const ms = (v) => (v == null ? null : Number(v));

// One group's students, 20 at a time (`more` asks for the next page), with the three counts so the tabs agree with the list.
async function people(user, testId, q) {
  await quiz().assertOwn(user, testId);
  const group = GROUPS.includes(q.group) ? q.group : 'done';
  const limit = Math.max(1, Math.min(PAGE_MAX, Number(q.limit) || 20)), offset = Math.max(0, Number(q.offset) || 0);
  if (q.q && String(q.q).length > 120) throw bad('Search is too long', 'validation');
  const t = await db.one(
    `SELECT id, tenant_id AS tenantId, course_id AS courseId, visibility, target_department_id AS deptId, target_year AS year, duration_sec AS durationSec,
            UNIX_TIMESTAMP(closes_at) * 1000 AS closesAt, IF(closes_at IS NOT NULL AND closes_at <= NOW(3), 'completed', status) AS status FROM tests WHERE id = ?`, [testId]);
  const g = await groupCounts(user.tenantId, [testId]);
  const tally = { now: g.now.get(testId) || 0, done: g.done.get(testId) || 0, not: await notStartedCount(t) };
  const w = [], p = [];
  search.add(w, p, q.q, search.person('s', { contact: false }));
  const and = w.length ? ` AND ${w.join(' AND ')}` : '';
  let rows, total;
  if (group === 'now') {
    const base = `FROM test_attempts a JOIN students s ON s.id = a.student_id AND ${LIVE_STUDENT} WHERE a.test_id = ? AND ${TAKING}${and}`;
    const bp = [user.tenantId, testId, ...p];
    total = Number((await db.one(`SELECT COUNT(DISTINCT a.student_id) AS n ${base}`, bp)).n);
    rows = (await db.query(
      `SELECT s.id, s.reg_id AS regId, s.name, s.year, a.id AS attemptId, a.attempt_no AS attemptNo, a.violations,
              UNIX_TIMESTAMP(a.started_at) * 1000 AS startedAt ${base} ORDER BY a.started_at, s.reg_id LIMIT ${limit} OFFSET ${offset}`, bp))
      .map((r) => {
        const started = ms(r.startedAt), ends = Math.min(started + Number(t.durationSec) * 1000, t.closesAt ? Number(t.closesAt) : Infinity);
        return { ...who(r), attemptId: Number(r.attemptId), attemptNo: Number(r.attemptNo), violations: Number(r.violations), startedAt: started, endsAt: ends };
      });
  } else if (group === 'done') {
    const base = `FROM test_attempts a JOIN students s ON s.id = a.student_id AND ${LIVE_STUDENT} WHERE a.test_id = ? AND ${DONE}${and}`;
    const bp = [user.tenantId, testId, ...p];
    total = Number((await db.one(`SELECT COUNT(*) AS n ${base}`, bp)).n);
    // the place counts every submitted student (not only the ones a search finds): 1 + how many are ranked ahead, by the same order as the list
    // (score, then time taken to the second, then the submission moment, then the attempt id so no two students ever share a place)
    const took = (x) => `TIMESTAMPDIFF(SECOND, ${x}.started_at, ${x}.submitted_at)`;
    rows = (await db.query(
      `SELECT s.id, s.reg_id AS regId, s.name, s.year, a.id AS attemptId, a.score, a.total, a.reason,
              UNIX_TIMESTAMP(a.submitted_at) * 1000 AS submittedAt, ${took('a')} AS secs,
              1 + (SELECT COUNT(*) FROM test_attempts y JOIN students ys ON ys.id = y.student_id AND ys.deleted_at IS NULL
                    WHERE y.test_id = a.test_id AND y.counted = 1 AND y.submitted_at IS NOT NULL
                      AND (y.score > a.score OR (y.score = a.score AND (${took('y')} < ${took('a')} OR (${took('y')} = ${took('a')}
                        AND (y.submitted_at < a.submitted_at OR (y.submitted_at = a.submitted_at AND y.id < a.id))))))) AS place
         ${base} ORDER BY a.score DESC, secs ASC, a.submitted_at ASC, a.id ASC LIMIT ${limit} OFFSET ${offset}`, bp))
      .map((r) => ({ ...who(r), attemptId: Number(r.attemptId), score: Number(r.score) || 0, total: Number(r.total) || 0, reason: r.reason || 'manual', submittedAt: ms(r.submittedAt), secs: Math.max(0, Number(r.secs) || 0), place: Number(r.place) }));
  } else {
    const { w: nw, p: np } = notStartedWhere(t);
    const all = [...nw, ...w], ap = [...np, ...p];
    total = Number((await db.one(`SELECT COUNT(*) AS n FROM students s WHERE ${all.join(' AND ')}`, ap)).n);
    rows = (await db.query(
      `SELECT s.id, s.reg_id AS regId, s.name, s.year,
              (SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = s.id) AS depts,
              (SELECT UNIX_TIMESTAMP(MAX(COALESCE(x.last_seen_at, x.started_at))) * 1000 FROM test_attempts x WHERE x.test_id = ? AND x.student_id = s.id AND x.submitted_at IS NULL) AS leftAt
         FROM students s WHERE ${all.join(' AND ')} ORDER BY s.reg_id LIMIT ${limit} OFFSET ${offset}`, [testId, ...ap]))
      .map((r) => ({ ...who(r), depts: r.depts ? r.depts.split(',') : [], leftAt: ms(r.leftAt) }));
  }
  return { group, total, rows, counts: tally, live: t.status === 'live', now: Date.now() };
}

module.exports = { counts, people };
