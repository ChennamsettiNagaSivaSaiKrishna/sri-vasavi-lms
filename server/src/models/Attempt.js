const db = require('../config/db');

const cols = `id, test_id AS testId, student_id AS studentId, UNIX_TIMESTAMP(started_at) * 1000 AS startedAt, paper, state, cur, violations, cam_ok AS camOk,
              UNIX_TIMESTAMP(submitted_at) * 1000 AS submittedAt, reason, score, total, UNIX_TIMESTAMP(NOW(3)) * 1000 AS serverNow`;
const parse = (r) => r && ({ ...r, startedAt: Number(r.startedAt), submittedAt: r.submittedAt == null ? null : Number(r.submittedAt), serverNow: Number(r.serverNow), camOk: !!r.camOk,
  paper: typeof r.paper === 'string' ? JSON.parse(r.paper) : r.paper, state: typeof r.state === 'string' ? JSON.parse(r.state) : r.state });

const Attempt = {
  find: async (testId, studentId) => parse(await db.one(`SELECT ${cols} FROM test_attempts WHERE test_id = ? AND student_id = ?`, [testId, studentId])),
  byId: async (id) => parse(await db.one(`SELECT ${cols} FROM test_attempts WHERE id = ?`, [id])),

  // INSERT IGNORE + the (test_id, student_id) unique key makes concurrent double-starts safe.
  create: (testId, studentId, paper, state, camOk) => db.query(
    'INSERT IGNORE INTO test_attempts (test_id, student_id, paper, state, cam_ok) VALUES (?,?,?,?,?)', [testId, studentId, JSON.stringify(paper), JSON.stringify(state), camOk ? 1 : 0],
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

  logEvent: (id, kind, detail = '') => db.query('INSERT INTO proctor_events (attempt_id, kind, detail) VALUES (?,?,?)', [id, kind, String(detail).slice(0, 160)]),

  finalize: (id, score, total, reason, state) => db.query(
    'UPDATE test_attempts SET submitted_at = NOW(3), score = ?, total = ?, reason = ?, state = ? WHERE id = ? AND submitted_at IS NULL', [score, total, reason, JSON.stringify(state), id],
  ),

  remove: (testId, studentId) => db.query('DELETE FROM test_attempts WHERE test_id = ? AND student_id = ?', [testId, studentId]),
};

module.exports = Attempt;
