const db = require('../config/db');

const cols = `id, test_id AS testId, student_id AS studentId, attempt_no AS attemptNo, UNIX_TIMESTAMP(started_at) * 1000 AS startedAt, paper, state, cur, violations, cam_ok AS camOk,
              UNIX_TIMESTAMP(submitted_at) * 1000 AS submittedAt, reason, score, total, UNIX_TIMESTAMP(NOW(3)) * 1000 AS serverNow`;
const parse = (r) => r && ({ ...r, startedAt: Number(r.startedAt), submittedAt: r.submittedAt == null ? null : Number(r.submittedAt), serverNow: Number(r.serverNow), camOk: !!r.camOk,
  paper: typeof r.paper === 'string' ? JSON.parse(r.paper) : r.paper, state: typeof r.state === 'string' ? JSON.parse(r.state) : r.state });

const Attempt = {
  // the student's latest attempt (the one they are in, or the one they just finished)
  find: async (testId, studentId) => parse(await db.one(`SELECT ${cols} FROM test_attempts WHERE test_id = ? AND student_id = ? ORDER BY attempt_no DESC LIMIT 1`, [testId, studentId])),
  // the submitted attempt whose score counts (the best one): what reports and the student's own report are built from
  findCounted: async (testId, studentId) => parse(await db.one(`SELECT ${cols} FROM test_attempts WHERE test_id = ? AND student_id = ? AND submitted_at IS NOT NULL ORDER BY counted DESC, attempt_no DESC LIMIT 1`, [testId, studentId])),
  // the best score of the attempts before this one (XP is only given for an improvement)
  bestBefore: async (testId, studentId, attemptNo) => Number((await db.one('SELECT COALESCE(MAX(score), 0) AS s FROM test_attempts WHERE test_id = ? AND student_id = ? AND attempt_no < ? AND submitted_at IS NOT NULL', [testId, studentId, attemptNo])).s),
  // marks the best submitted attempt (highest score, the later one on a tie) as the counted one
  recount: async (testId, studentId) => {
    const best = await db.one('SELECT id FROM test_attempts WHERE test_id = ? AND student_id = ? AND submitted_at IS NOT NULL ORDER BY score DESC, attempt_no DESC LIMIT 1', [testId, studentId]);
    if (!best) return;
    await db.query('UPDATE test_attempts SET counted = IF(id = ?, 1, 0) WHERE test_id = ? AND student_id = ?', [best.id, testId, studentId]);
  },
  byId: async (id) => parse(await db.one(`SELECT ${cols} FROM test_attempts WHERE id = ?`, [id])),

  // Starts the student's next attempt. One statement decides everything, so a double click or two devices cannot start two: nothing is inserted while an
  // attempt is still open or when the student has used all they are allowed (`allowed`: the quiz's limit plus any extra attempts staff gave them).
  // The first attempt starts out as the counted one; a later attempt only becomes it when it is submitted with a better score.
  // Two starts at the same moment (a double click) can deadlock inside the database: the one that lost simply tries again and then sees the attempt the other made.
  create: async (testId, studentId, paper, state, camOk, allowed) => { for (let tries = 0; ; tries++) { try { return await Attempt.insert(testId, studentId, paper, state, camOk, allowed); } catch (e) { if (e.code !== 'ER_LOCK_DEADLOCK' || tries >= 3) throw e; } } },
  insert: (testId, studentId, paper, state, camOk, allowed) => db.query(
    `INSERT IGNORE INTO test_attempts (test_id, student_id, attempt_no, counted, paper, state, cam_ok, last_seen_at)
     SELECT ?, ?, COALESCE(MAX(attempt_no), 0) + 1, IF(COUNT(*) = 0, 1, 0), ?, ?, ?, NOW(3)
       FROM test_attempts WHERE test_id = ? AND student_id = ?
     HAVING COUNT(*) < ? AND COALESCE(SUM(submitted_at IS NULL), 0) = 0`,
    [testId, studentId, JSON.stringify(paper), JSON.stringify(state), camOk ? 1 : 0, testId, studentId, allowed],
  ),

  save: (id, state, cur) => db.query('UPDATE test_attempts SET state = ?, cur = ? WHERE id = ? AND submitted_at IS NULL', [JSON.stringify(state), cur, id]),

  addViolation: async (id, why) => {
    // Violations within 1.5 s of the previous one are one physical event (blur + visibilitychange fire together).
    const r = await db.query(
      `UPDATE test_attempts SET violations = violations + 1
        WHERE id = ? AND submitted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM proctor_events e WHERE e.attempt_id = ? AND e.at > NOW(3) - INTERVAL 1500000 MICROSECOND)`, [id, id],
    );
    if (r.affectedRows) await db.query('INSERT INTO proctor_events (attempt_id, kind, detail) VALUES (?, "violation", ?)', [id, String(why).slice(0, 160)]);
    return r.affectedRows > 0;
  },

  // The open exam page says it is still there (every few seconds).
  touch: (id) => db.query('UPDATE test_attempts SET last_seen_at = NOW(3) WHERE id = ? AND submitted_at IS NULL', [id]),

  // Called when an open attempt is opened again. If the exam page has been gone for more than `awayMs`, that is leaving the exam: one violation, exactly like
  // switching tabs, unless the tab-switch check already recorded this same absence (it fires just before the page goes quiet). One statement decides and
  // refreshes the clock, so two requests at once cannot count it twice. Returns how long they were away when a violation was recorded, otherwise 0.
  returned: async (id, awayMs, why) => {
    const was = await db.one('SELECT TIMESTAMPDIFF(MICROSECOND, last_seen_at, NOW(3)) / 1000 AS gone FROM test_attempts WHERE id = ? AND submitted_at IS NULL AND last_seen_at IS NOT NULL', [id]);
    const r = await db.query(
      `UPDATE test_attempts SET violations = violations + 1, last_seen_at = NOW(3)
        WHERE id = ? AND submitted_at IS NULL AND last_seen_at IS NOT NULL AND last_seen_at < NOW(3) - INTERVAL ? MICROSECOND
          AND NOT EXISTS (SELECT 1 FROM proctor_events e WHERE e.attempt_id = ? AND e.kind = 'violation' AND e.at >= test_attempts.last_seen_at - INTERVAL 2 SECOND)`,
      [id, awayMs * 1000, id],
    );
    if (!r.affectedRows) { await db.query('UPDATE test_attempts SET last_seen_at = NOW(3) WHERE id = ? AND submitted_at IS NULL', [id]); return 0; } // back in time, or already counted as a tab switch
    const gone = Math.round(Number(was && was.gone) || awayMs);
    await db.query('INSERT INTO proctor_events (attempt_id, kind, detail) VALUES (?, "violation", ?)', [id, `${why} (${Math.round(gone / 1000)}s)`.slice(0, 160)]);
    return gone;
  },

  logEvent: (id, kind, detail = '') => db.query('INSERT INTO proctor_events (attempt_id, kind, detail) VALUES (?,?,?)', [id, kind, String(detail).slice(0, 160)]),

  finalize: (id, score, total, reason, state) => db.query(
    'UPDATE test_attempts SET submitted_at = NOW(3), score = ?, total = ?, reason = ?, state = ? WHERE id = ? AND submitted_at IS NULL', [score, total, reason, JSON.stringify(state), id],
  ),

  remove: (testId, studentId) => db.query('DELETE FROM test_attempts WHERE test_id = ? AND student_id = ?', [testId, studentId]),
};

module.exports = Attempt;
